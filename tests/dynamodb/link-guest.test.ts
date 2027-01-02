import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { linkGuestProfiles } from '../../src/server/players/dynamodb/link-guest';
import { recordDailyResult } from '../../src/server/players/dynamodb/daily-result';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const table = 'isolated-guest-link-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());
async function read(pk: string, sk: string) { return (await db.send(new GetCommand({ TableName: table, Key: { pk, sk }, ConsistentRead: true }))).Item; }
describe('resumable guest linking', () => {
  it('resumes an interrupted merge of more than 100 days without counting a duplicate twice', async () => {
    const items: Record<string, unknown>[] = [
      { pk: 'PLAYER#guest', sk: 'PROFILE', points: 105 },
      { pk: 'PLAYER#target', sk: 'PROFILE', points: 10 },
      { pk: 'PLAYER#target', sk: 'LEGACYDATE#1/1/2026' },
    ];
    for (let i = 0; i < 105; i++) {
      const date = new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10);
      items.push({ pk: 'PLAYER#guest', sk: `DAY#${date}`, date, pointsOfDay: 1, time: 5, historyOrder: i + 1 });
    }
    for (let i = 0; i < items.length; i += 25) {
      const response = await db.send(new BatchWriteCommand({ RequestItems: { [table]: items.slice(i, i + 25).map(Item => ({ PutRequest: { Item } })) } }));
      expect(response.UnprocessedItems?.[table] ?? []).toHaveLength(0);
    }
    let failed = false;
    server.client.middlewareStack.add((next, context) => async args => {
      if (!failed && context.commandName === 'TransactWriteItemsCommand' && JSON.stringify(args.input).includes('DAY#2026-02-01')) { failed = true; throw new Error('injected interrupted merge'); }
      return next(args);
    }, { name: 'interruptMerge', step: 'initialize' });
    try { await expect(linkGuestProfiles(db, table, 'guest', 'target')).rejects.toThrow('injected interrupted merge'); }
    finally { server.client.middlewareStack.remove('interruptMerge'); }
    expect(failed).toBe(true);
    expect((await read('PLAYER#guest', 'PROFILE'))?.linkTarget).toBe('target');
    expect((await read('PLAYER#guest', 'DAY#2026-01-02'))?.linkedTo).toBe('target');
    await expect(recordDailyResult(db, table, 'target', { date: '2026-08-01', pointsOfDay: 1, time: 5 })).rejects.toThrow();
    server.client.middlewareStack.add((next, context) => async args => {
      if (context.commandName === 'GetItemCommand' && JSON.stringify(args.input).includes('DAY#2026-01-02')) throw new Error('completed result was read again');
      return next(args);
    }, { name: 'rejectRepeatedRead', step: 'initialize' });
    try { await linkGuestProfiles(db, table, 'guest', 'target'); }
    finally { server.client.middlewareStack.remove('rejectRepeatedRead'); }
    await linkGuestProfiles(db, table, 'guest', 'target');
    expect((await read('PLAYER#target', 'PROFILE'))?.points).toBe(114);
    expect((await read('PLAYER#target', 'PROFILE'))?.linkSource).toBeUndefined();
    expect((await read('PLAYER#guest', 'PROFILE'))?.retiredInto).toBe('target');
    expect((await read('PLAYER#guest', 'DAY#2026-01-01'))?.linkDisposition).toBe('duplicate');
    expect((await read('PLAYER#guest', 'DAY#2026-04-15'))?.linkedTo).toBe('target');
  }, 60000);
  it('leaves a guest unchanged if the target does not exist', async () => {
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#orphan', sk: 'PROFILE', points: 0 } }));
    await expect(linkGuestProfiles(db, table, 'orphan', 'missing')).rejects.toThrow();
    expect((await read('PLAYER#orphan', 'PROFILE'))?.linkTarget).toBeUndefined();
  });
  it('does not double count if the same merge runs concurrently', async () => {
    const put = async (Item: Record<string, unknown>) => { await db.send(new PutCommand({ TableName: table, Item })); };
    await put({ pk: 'PLAYER#g2', sk: 'PROFILE', points: 3 });
    await put({ pk: 'PLAYER#t2', sk: 'PROFILE', points: 4 });
    await put({ pk: 'PLAYER#g2', sk: 'DAY#2026-01-02', date: '2026-01-02', pointsOfDay: 3, time: 5, historyOrder: 1 });
    await Promise.allSettled([linkGuestProfiles(db, table, 'g2', 't2'), linkGuestProfiles(db, table, 'g2', 't2')]);
    await linkGuestProfiles(db, table, 'g2', 't2');
    expect((await read('PLAYER#t2', 'PROFILE'))?.points).toBe(7);
    expect((await read('PLAYER#g2', 'PROFILE'))?.retiredInto).toBe('t2');
  });
});
