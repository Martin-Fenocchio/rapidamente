import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { resolvePlayerId } from '../../src/server/players/dynamodb/resolve-player';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const table = 'isolated-resolve-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());
describe('DynamoDB player identity resolution', () => {
  it('creates exactly one player for concurrent requests by the same identity', async () => {
    const identity = { id: 'guest', name: 'Guest', emailVerified: false, isAnonymous: true };
    const results = await Promise.all(Array.from({ length: 5 }, () => resolvePlayerId(db, table, identity)));
    expect(new Set(results).size).toBe(1);
    expect(results[0]).toMatch(/^[0-9a-f]{24}$/);
    const profile = await db.send(new GetCommand({ TableName: table, Key: { pk: `PLAYER#${results[0]}`, sk: 'PROFILE' }, ConsistentRead: true }));
    expect(profile.Item?.points).toBe(0);
    expect(profile.Item?.authUserId).toBe('guest');
  });
  it('recovers an existing migrated player for a verified email', async () => {
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'PLAYER#legacy', sk: 'PROFILE', name: 'Old player', points: 12 } }));
    await db.send(new PutCommand({ TableName: table, Item: { pk: 'EMAIL#legacy@example.test', sk: 'MAP', playerId: 'legacy' } }));
    expect(await resolvePlayerId(db, table, { id: 'google', name: 'New name', email: 'LEGACY@example.test', emailVerified: true, isAnonymous: false })).toBe('legacy');
  });
  it('prevents different identities from creating players for the same verified email', async () => {
    const results = await Promise.allSettled(['a', 'b'].map(id => resolvePlayerId(db, table, { id, name: 'Player', email: 'race@example.test', emailVerified: true, isAnonymous: false })));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
  });
  it('rejects invalid identity input before writing', async () => {
    await expect(resolvePlayerId(db, table, { id: '', name: 'Player', emailVerified: false, isAnonymous: true })).rejects.toThrow('INVALID_PLAYER_IDENTITY');
    await expect(resolvePlayerId(db, table, { id: 'valid', name: ' ', emailVerified: false, isAnonymous: true })).rejects.toThrow('INVALID_PLAYER_IDENTITY');
  });
  it('recovers a committed creation when the response is lost', async () => {
    let injected = false;
    server.client.middlewareStack.add((next, context) => async args => {
      const result = await next(args);
      if (!injected && context.commandName === 'TransactWriteItemsCommand' && JSON.stringify(args.input).includes('AUTH#uncertain')) { injected = true; throw new Error('injected lost response'); }
      return result;
    }, { name: 'loseCreationResponse', step: 'initialize' });
    try {
      const identity = { id: 'uncertain', name: 'Player', emailVerified: false, isAnonymous: true };
      const id = await resolvePlayerId(db, table, identity);
      expect(injected).toBe(true);
      expect(await resolvePlayerId(db, table, identity)).toBe(id);
    } finally { server.client.middlewareStack.remove('loseCreationResponse'); }
  });
});
