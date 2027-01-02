import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { playerSnapshot } from '../../src/server/players/dynamodb/player-snapshot';
import { recordDailyResult } from '../../src/server/players/dynamodb/daily-result';
import { linkGuestProfiles } from '../../src/server/players/dynamodb/link-guest';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const table = 'isolated-player-snapshot-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());
describe('player snapshot', () => {
  it('combines ordered legacy entries and new daily results', async () => {
    const pk = 'PLAYER#one';
    await db.send(new PutCommand({ TableName: table, Item: { pk, sk: 'PROFILE', name: 'One', points: 15, revision: 0 } }));
    await db.send(new PutCommand({ TableName: table, Item: { pk, sk: 'HISTORY#00000000', entryJson: JSON.stringify({ date: '1/1/2020', extra: 'unchanged' }) } }));
    await recordDailyResult(db, table, 'one', { date: '2027-01-01', pointsOfDay: 4, time: 5 });
    const snapshot = await playerSnapshot(db, table, 'one');
    expect(snapshot.points).toBe(19);
    expect(JSON.parse(snapshot.history)).toEqual([{ date: '1/1/2020', extra: 'unchanged' }, { date: '1/1/2027', isoDate: '2027-01-01', pointsOfDay: 4, time: 5 }]);
  });
  it('retries when a result is saved during the read', async () => {
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#race', sk: 'PROFILE', name: 'Race', points: 0, revision: 0 } }));
    let injected = false;
    server.client.middlewareStack.add((next, context) => async args => {
      const result = await next(args);
      if (!injected && context.commandName === 'QueryCommand' && JSON.stringify(args.input).includes('HISTORY#')) {
        injected = true;
        await recordDailyResult(db, table, 'race', { date: '2027-01-02', pointsOfDay: 3, time: 10 });
      }
      return result;
    }, { name: 'saveDuringRead', step: 'initialize' });
    try {
      const snapshot = await playerSnapshot(db, table, 'race');
      expect(injected).toBe(true);
      expect(snapshot.points).toBe(3);
      expect(JSON.parse(snapshot.history)).toHaveLength(1);
    } finally { server.client.middlewareStack.remove('saveDuringRead'); }
  });
  it('rejects locked or retired profiles', async () => {
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#locked', sk: 'PROFILE', name: 'Locked', points: 0, linkSource: 'guest' } }));
    await expect(playerSnapshot(db, table, 'locked')).rejects.toThrow();
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#retired', sk: 'PROFILE', name: 'Retired', points: 0, retiredInto: 'other' } }));
    await expect(playerSnapshot(db, table, 'retired')).rejects.toThrow();
  });
  it('appends transferred guest days after the target history even when their dates are older', async () => {
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#orderTarget', sk: 'PROFILE', name: 'Target', points: 0, revision: 0 } }));
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#orderGuest', sk: 'PROFILE', name: 'Guest', points: 2, revision: 2 } }));
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#orderGuest', sk: 'DAY#2027-01-01', date: '2027-01-01', pointsOfDay: 2, time: 5, historyOrder: 1 } }));
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#orderGuest', sk: 'DAY#2026-12-31', date: '2026-12-31', pointsOfDay: 1, time: 5, historyOrder: 2 } }));
    await recordDailyResult(db, table, 'orderTarget', { date: '2027-01-02', pointsOfDay: 3, time: 5 });
    await linkGuestProfiles(db, table, 'orderGuest', 'orderTarget');
    const history = JSON.parse((await playerSnapshot(db, table, 'orderTarget')).history);
    expect(history.map((entry: { isoDate: string }) => entry.isoDate)).toEqual(['2027-01-02', '2027-01-01', '2026-12-31']);
  });
});
