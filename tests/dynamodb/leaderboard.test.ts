import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { dynamoLeaderboard } from '../../src/server/players/dynamodb/leaderboard';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const table = 'isolated-leaderboard-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());
describe('DynamoDB leaderboard', () => {
  it('paginates, orders ties by player ID, excludes retired users and limits to 500', async () => {
    const players = Array.from({ length: 505 }, (_, i) => ({ pk: `PLAYER#${String(i).padStart(3, '0')}`, sk: 'PROFILE', name: `Player ${i}`, points: i < 2 ? 1000 : i }));
    for (let i = 0; i < players.length; i += 25) {
      const response = await db.send(new BatchWriteCommand({ RequestItems: { [table]: players.slice(i, i + 25).map(Item => ({ PutRequest: { Item } })) } }));
      expect(response.UnprocessedItems?.[table] ?? []).toHaveLength(0);
    }
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#retired', sk: 'PROFILE', name: 'Retired', points: 99999, retiredInto: 'other' } }));
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#000', sk: 'DAY#2027-01-01', pointsOfDay: 10 } }));
    const result = await dynamoLeaderboard(db, table, 23);
    expect(result).toHaveLength(500);
    expect(result.slice(0, 3).map(player => player._id)).toEqual(['000', '001', '504']);
    expect(result.some(player => player._id === 'retired')).toBe(false);
    expect(result.at(-1)?._id).toBe('007');
  });
});
