import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { claimMigratedPlayer } from '../../src/server/players/dynamodb/claim-player';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const table = 'isolated-claim-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());
async function seed(email: string, playerId: string, retired = false) {
  await db.send(new PutCommand({ TableName: table, Item: { pk: `EMAIL#${email}`, sk: 'MAP', playerId } }));
  await db.send(new PutCommand({ TableName: table, Item: { pk: `PLAYER#${playerId}`, sk: 'PROFILE', points: 4, ...(retired ? { retiredInto: 'other' } : {}) } }));
}
describe('claiming a migrated player', () => {
  it('requires a verified non-guest email and matches case-insensitively', async () => {
    await seed('player@example.test', 'one');
    expect(await claimMigratedPlayer(db, table, { id: 'unverified', email: 'player@example.test', emailVerified: false, isAnonymous: false })).toBeNull();
    expect(await claimMigratedPlayer(db, table, { id: 'guest', email: 'player@example.test', emailVerified: true, isAnonymous: true })).toBeNull();
    expect(await claimMigratedPlayer(db, table, { id: 'user', email: ' Player@Example.test ', emailVerified: true, isAnonymous: false })).toBe('one');
    expect(await claimMigratedPlayer(db, table, { id: 'user', emailVerified: false, isAnonymous: true })).toBe('one');
  });
  it('binds at most one identity when different users race for the same email', async () => {
    await seed('race@example.test', 'two');
    const results = await Promise.allSettled(['one', 'two'].map(id => claimMigratedPlayer(db, table, { id, email: 'race@example.test', emailVerified: true, isAnonymous: false })));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
    const profile = await db.send(new GetCommand({ TableName: table, Key: { pk: 'PLAYER#two', sk: 'PROFILE' }, ConsistentRead: true }));
    const authMappings = await Promise.all(['one', 'two'].map(id => db.send(new GetCommand({ TableName: table, Key: { pk: `AUTH#${id}`, sk: 'MAP' }, ConsistentRead: true }))));
    expect(authMappings.filter(item => item.Item)).toHaveLength(1);
    expect(authMappings[['one', 'two'].indexOf(profile.Item?.authUserId)].Item?.playerId).toBe('two');
  });
  it('does not bind retired profiles', async () => {
    await seed('retired@example.test', 'retired', true);
    await expect(claimMigratedPlayer(db, table, { id: 'third', email: 'retired@example.test', emailVerified: true, isAnonymous: false })).rejects.toThrow();
    expect((await db.send(new GetCommand({ TableName: table, Key: { pk: 'AUTH#third', sk: 'MAP' }, ConsistentRead: true }))).Item).toBeUndefined();
  });
});
