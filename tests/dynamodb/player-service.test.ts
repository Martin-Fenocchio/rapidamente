import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { dynamoPlayerService } from '../../src/server/players/dynamodb/service';
import { challengeDate } from '../../src/server/players/history';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
let players: ReturnType<typeof dynamoPlayerService>;
const table = 'isolated-player-service-test';
beforeAll(async () => {
  server = await startDynamoLocal();
  await server.client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
  players = dynamoPlayerService(db, table);
});
afterAll(() => server?.close());
describe('DynamoDB player-service prototype', () => {
  it('creates a guest, saves one result, and returns the same API-shaped history on retry', async () => {
    const identity = { id: 'guest', name: 'Player', emailVerified: false, isAnonymous: true };
    const initial = await players.resolve(identity);
    expect(initial).toMatchObject({ name: 'Player', points: 0, history: '[]' });
    const date = challengeDate(new Date());
    const first = await players.saveResult(identity.id, { date, pointsOfDay: 7, time: 20 });
    const repeat = await players.saveResult(identity.id, { date, pointsOfDay: 10, time: 10 });
    expect(first).toMatchObject({ _id: initial._id, points: 7, alreadySaved: false });
    expect(repeat).toMatchObject({ points: 7, alreadySaved: true });
    expect(JSON.parse(repeat.history)).toHaveLength(1);
    expect(await players.current(identity.id)).toEqual({ _id: initial._id, name: 'Player', points: 7, history: first.history });
  });
  it('preserves the duplicate-name behavior and rejects invalid or expired results', async () => {
    const other = await players.resolve({ id: 'other', name: 'Player', emailVerified: false, isAnonymous: true });
    expect(other.name).toMatch(/^Player-\d{4}$/);
    await expect(players.saveResult('other', { date: '2000-01-01', pointsOfDay: 4, time: 1 })).rejects.toThrow();
    await expect(players.saveResult('other', { date: challengeDate(new Date()), pointsOfDay: 11, time: 1 })).rejects.toThrow();
    await expect(players.current('missing')).rejects.toThrow();
  });
  it('recovers a legacy profile and does not score an imported day twice', async () => {
    const date = challengeDate(new Date());
    const day = new Date(`${date}T12:00:00-03:00`).toLocaleDateString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' });
    const pk = 'PLAYER#legacy';
    const history = { date: day, pointsOfDay: 4, extra: 'preserved' };
    for (const Item of [{ pk, sk: 'PROFILE', name: 'Original', points: 14, revision: 0 }, { pk: 'EMAIL#legacy@example.test', sk: 'MAP', playerId: 'legacy' }, { pk, sk: 'HISTORY#00000000', entryJson: JSON.stringify(history) }, { pk, sk: `LEGACYDATE#${day}` }]) await db.send(new PutCommand({ TableName: table, Item }));
    const player = await players.resolve({ id: 'google', name: 'Other name', email: 'LEGACY@example.test', emailVerified: true, isAnonymous: false });
    const saved = await players.saveResult('google', { date, pointsOfDay: 9, time: 2 });
    expect(player).toMatchObject({ _id: 'legacy', name: 'Original', points: 14 });
    expect(saved).toMatchObject({ points: 14, alreadySaved: true });
    expect(JSON.parse(saved.history)).toEqual([history]);
  });
  it('merges a guest result into a verified player and retires the guest', async () => {
    const guest = await players.resolve({ id: 'mergeGuest', name: 'Guest2', emailVerified: false, isAnonymous: true });
    const date = challengeDate(new Date());
    await players.saveResult('mergeGuest', { date, pointsOfDay: 5, time: 12 });
    const target = await players.resolve({ id: 'mergeGoogle', name: 'Google', email: 'target@example.test', emailVerified: true, isAnonymous: false });
    await players.linkGuest('mergeGuest', 'mergeGoogle');
    const merged = await players.current('mergeGoogle');
    expect(merged).toMatchObject({ _id: target._id, points: 5 });
    expect(JSON.parse(merged.history)).toHaveLength(1);
    await expect(players.current('mergeGuest')).rejects.toThrow();
    expect(guest._id).not.toBe(target._id);
  });
});
