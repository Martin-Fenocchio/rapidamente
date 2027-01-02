import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { transferGuestDay } from '../../src/server/players/dynamodb/transfer-guest-day';
import { recordDailyResult } from '../../src/server/players/dynamodb/daily-result';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const table = 'isolated-guest-transfer-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());
async function put(Item: Record<string, unknown>) { await db.send(new PutCommand({ TableName: table, Item })); }
async function read(pk: string, sk: string) { return (await db.send(new GetCommand({ TableName: table, Key: { pk, sk }, ConsistentRead: true }))).Item; }
async function seed(source: string, target: string) {
  await put({ pk: `PLAYER#${source}`, sk: 'PROFILE', points: 7, linkTarget: target });
  await put({ pk: `PLAYER#${target}`, sk: 'PROFILE', points: 10, linkSource: source });
  await put({ pk: `PLAYER#${source}`, sk: 'DAY#2027-01-01', date: '2027-01-01', pointsOfDay: 7, time: 20 });
}
describe('resumable guest-result transfer step', () => {
  it('transfers once under concurrent retries and blocks scores while locked', async () => {
    await seed('guest1', 'player1');
    await expect(recordDailyResult(db, table, 'guest1', { date: '2027-01-02', pointsOfDay: 3, time: 20 })).rejects.toThrow();
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => transferGuestDay(db, table, 'guest1', 'player1', '2027-01-01')));
    expect(results.some(result => result.status === 'fulfilled')).toBe(true);
    expect((await transferGuestDay(db, table, 'guest1', 'player1', '2027-01-01')).disposition).toBe('transferred');
    expect((await read('PLAYER#player1', 'PROFILE'))?.points).toBe(17);
    expect((await read('PLAYER#player1', 'DAY#2027-01-01'))?.pointsOfDay).toBe(7);
  });
  it('preserves the target score when its legacy history already contains the day', async () => {
    await seed('guest2', 'player2');
    await put({ pk: 'PLAYER#player2', sk: 'LEGACYDATE#1/1/2027' });
    expect((await transferGuestDay(db, table, 'guest2', 'player2', '2027-01-01')).disposition).toBe('duplicate');
    expect((await read('PLAYER#player2', 'PROFILE'))?.points).toBe(10);
    expect(await read('PLAYER#player2', 'DAY#2027-01-01')).toBeUndefined();
    expect((await read('PLAYER#guest2', 'DAY#2027-01-01'))?.linkDisposition).toBe('duplicate');
  });
  it('does not transfer without both matching locks', async () => {
    await seed('guest3', 'player3');
    await put({ pk: 'PLAYER#player3', sk: 'PROFILE', points: 10, linkSource: 'someone-else' });
    await expect(transferGuestDay(db, table, 'guest3', 'player3', '2027-01-01')).rejects.toThrow();
    expect((await read('PLAYER#player3', 'PROFILE'))?.points).toBe(10);
    expect((await read('PLAYER#guest3', 'DAY#2027-01-01'))?.linkedTo).toBeUndefined();
  });
  it('does not transfer a malformed source result', async () => {
    await seed('guest4', 'player4');
    await put({ pk: 'PLAYER#guest4', sk: 'DAY#2027-01-01', date: '2027-01-02', pointsOfDay: 7, time: 20 });
    await expect(transferGuestDay(db, table, 'guest4', 'player4', '2027-01-01')).rejects.toThrow('INVALID_GUEST_RESULT');
    expect((await read('PLAYER#player4', 'PROFILE'))?.points).toBe(10);
  });
});
