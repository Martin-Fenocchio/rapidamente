import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { recordDailyResult } from '../../src/server/players/dynamodb/daily-result';
import { legacyHistoryMarkers } from '../../src/server/players/migration/history-markers';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const table = 'isolated-player-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());

describe('atomic daily result primitive', () => {
  it('records only the first result during concurrent retries', async () => {
    const profile = { pk: 'PLAYER#race', sk: 'PROFILE', points: 12 };
    await db.send(new PutCommand({ TableName: table, Item: profile }));
    const results = await Promise.all(Array.from({ length: 8 }, () => recordDailyResult(db, table, 'race', { date: '2027-01-01', pointsOfDay: 7, time: 20 })));
    expect(results.filter(item => !item.alreadySaved)).toHaveLength(1);
    const saved = await db.send(new GetCommand({ TableName: table, Key: { pk: profile.pk, sk: profile.sk }, ConsistentRead: true }));
    expect(saved.Item?.points).toBe(19);
  });
  it('does not create results for missing or retired players', async () => {
    const result = { date: '2027-01-01', pointsOfDay: 7, time: 20 };
    await expect(recordDailyResult(db, table, 'missing', result)).rejects.toThrow();
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#retired', sk: 'PROFILE', points: 1, retiredInto: 'other' } }));
    await expect(recordDailyResult(db, table, 'retired', result)).rejects.toThrow();
    const saved = await db.send(new GetCommand({ TableName: table, Key: { pk: 'PLAYER#retired', sk: `DAY#${result.date}` }, ConsistentRead: true }));
    expect(saved.Item).toBeUndefined();
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#retired', sk: `DAY#${result.date}`, ...result } }));
    await expect(recordDailyResult(db, table, 'retired', result)).rejects.toThrow();
  });
  it.each(['LEGACYDATE#1/1/2027', 'LEGACYISO#2027-01-01'])('does not count a day already present in imported history: %s', async marker => {
    const id = marker.startsWith('LEGACYISO') ? 'iso' : 'legacy';
    await db.send(new PutCommand({ TableName: table, Item: { pk: `PLAYER#${id}`, sk: 'PROFILE', points: 12 } }));
    await db.send(new PutCommand({ TableName: table, Item: { pk: `PLAYER#${id}`, sk: marker } }));
    const result = await recordDailyResult(db, table, id, { date: '2027-01-01', pointsOfDay: 7, time: 20 });
    expect(result.alreadySaved).toBe(true);
    const profile = await db.send(new GetCommand({ TableName: table, Key: { pk: `PLAYER#${id}`, sk: 'PROFILE' }, ConsistentRead: true }));
    const day = await db.send(new GetCommand({ TableName: table, Key: { pk: `PLAYER#${id}`, sk: 'DAY#2027-01-01' }, ConsistentRead: true }));
    expect(profile.Item?.points).toBe(12);
    expect(day.Item).toBeUndefined();
  });
  it('uses generated markers to protect a migrated history', async () => {
    const pk = 'PLAYER#migrated';
    await db.send(new PutCommand({ TableName: table, Item: { pk, sk: 'PROFILE', points: 20 } }));
    const markers = legacyHistoryMarkers(JSON.stringify([{ date: '1/1/2027', isoDate: '2027-01-01', pointsOfDay: 4 }]));
    await Promise.all(markers.map(sk => db.send(new PutCommand({ TableName: table, Item: { pk, sk } }))));
    expect((await recordDailyResult(db, table, 'migrated', { date: '2027-01-01', pointsOfDay: 9, time: 10 })).alreadySaved).toBe(true);
    expect((await db.send(new GetCommand({ TableName: table, Key: { pk, sk: 'PROFILE' }, ConsistentRead: true }))).Item?.points).toBe(20);
  });
});
