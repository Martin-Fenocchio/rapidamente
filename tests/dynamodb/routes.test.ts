import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { assignSlots, ensureSchema } from '@datar-platform/better-auth-dynamodb';
import { betterAuth } from 'better-auth';
import { dynamoAuthOptions, getAuth } from '../../src/server/auth/config';
import { POST as register } from '../../src/app/api/players/route';
import { GET as current } from '../../src/app/api/me/route';
import { POST as save } from '../../src/app/api/results/route';
import { challengeDate } from '../../src/shared/game-date';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let testSecret: string;
const base = 'http://localhost:3000';
function request(path: string, method = 'GET', cookie = '', body?: unknown, origin = base) {
  return new Request(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
}
beforeAll(async () => {
  server = await startDynamoLocal();
  vi.stubEnv('VERCEL', ''); vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('RAPIDAMENTE_DATABASE_PROVIDER', 'dynamodb');
  vi.stubEnv('RAPIDAMENTE_DYNAMODB_ENVIRONMENT', 'local');
  vi.stubEnv('RAPIDAMENTE_DYNAMODB_REGION', 'us-east-1');
  vi.stubEnv('RAPIDAMENTE_DYNAMODB_LOCAL_ENDPOINT', server.endpoint);
  testSecret = randomBytes(32).toString('hex');
  vi.stubEnv('BETTER_AUTH_URL', base); vi.stubEnv('BETTER_AUTH_SECRET', testSecret);
  vi.stubEnv('GOOGLE_CLIENT_ID', ''); vi.stubEnv('GOOGLE_CLIENT_SECRET', '');
  const authTable = 'rapidamente-local-auth';
  const playerTable = 'rapidamente-local-players';
  const { indexMap } = dynamoAuthOptions(DynamoDBDocumentClient.from(server.client), authTable, playerTable, { url: base, secret: randomBytes(32).toString('hex') });
  await ensureSchema({ client: server.client, tableName: authTable, lookupSlots: assignSlots(indexMap).maxSlots, ttlAttribute: '__ba_ttl' });
  await server.client.send(new CreateTableCommand({ TableName: playerTable, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
});
afterAll(() => { vi.unstubAllEnvs(); server?.close(); });
describe('Next.js routes using isolated DynamoDB', () => {
  it('registers a real guest session, saves once, restores the score, and signs out', async () => {
    const auth = await getAuth();
    const login = await auth.handler(request('/api/auth/sign-in/anonymous', 'POST', '', {}));
    expect(login.status).toBe(200);
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const registration = await register(request('/api/players', 'POST', cookie, { name: 'Ana' }));
    expect(registration.status).toBe(200);
    const initial = await registration.json();
    const date = challengeDate();
    const first = await save(request('/api/results', 'POST', cookie, { date, pointsOfDay: 8, time: 30 }));
    expect(await first.json()).toMatchObject({ _id: initial._id, points: 8, alreadySaved: false });
    const retry = await save(request('/api/results', 'POST', cookie, { date, pointsOfDay: 10, time: 10 }));
    expect(await retry.json()).toMatchObject({ _id: initial._id, points: 8, alreadySaved: true });
    expect(await (await current(request('/api/me', 'GET', cookie))).json()).toMatchObject({ _id: initial._id, points: 8, isAnonymous: true });
    expect((await auth.handler(request('/api/auth/sign-out', 'POST', cookie, {}))).status).toBe(200);
    expect((await current(request('/api/me', 'GET', cookie))).status).toBe(401);
  });
  it('rejects unauthenticated and cross-origin mutations', async () => {
    expect((await register(request('/api/players', 'POST', '', { name: 'Ana' }))).status).toBe(401);
    expect((await register(request('/api/players', 'POST', '', { name: 'Ana' }, 'https://untrusted.example'))).status).toBe(403);
  });
  it('recovers a legacy player and merges a guest through a simulated Google callback', async () => {
    const doc = DynamoDBDocumentClient.from(server.client);
    const legacy = { date: '1/1/2000', pointsOfDay: 2, original: true };
    for (const Item of [
      { pk: 'PLAYER#legacy', sk: 'PROFILE', name: 'Legacy', points: 42, revision: 0 },
      { pk: 'EMAIL#legacy@example.test', sk: 'MAP', playerId: 'legacy' },
      { pk: 'PLAYER#legacy', sk: 'HISTORY#00000000', entryJson: JSON.stringify(legacy) },
      { pk: 'PLAYER#legacy', sk: 'LEGACYDATE#1/1/2000' },
    ]) await doc.send(new PutCommand({ TableName: 'rapidamente-local-players', Item }));
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test.apps.googleusercontent.com');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-secret');
    const { options } = dynamoAuthOptions(doc, 'rapidamente-local-auth', 'rapidamente-local-players', { url: base, secret: testSecret, googleClientId: 'test.apps.googleusercontent.com', googleClientSecret: 'test-secret' });
    Object.assign(options.socialProviders.google!, { getUserInfo: async () => ({ user: { name: 'Test Player', email: 'legacy@example.test', emailVerified: true }, data: { sub: 'google-legacy-id' } }) });
    const auth = betterAuth(options);
    const login = await auth.handler(request('/api/auth/sign-in/anonymous', 'POST', '', {}));
    const guestCookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    expect((await register(request('/api/players', 'POST', guestCookie, { name: 'Temporary guest' }))).status).toBe(200);
    expect((await save(request('/api/results', 'POST', guestCookie, { date: challengeDate(), pointsOfDay: 3, time: 15 }))).status).toBe(200);
    const start = await auth.handler(request('/api/auth/sign-in/social', 'POST', guestCookie, { provider: 'google', callbackURL: '/' }));
    const state = new URL((await start.json()).url).searchParams.get('state');
    const stateCookies = start.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'test-token', token_type: 'Bearer', expires_in: 3600 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return originalFetch(input, init);
    });
    try {
      const callback = await auth.handler(request(`/api/auth/callback/google?code=test-code&state=${encodeURIComponent(state ?? '')}`, 'GET', `${guestCookie}; ${stateCookies}`));
      expect(callback.headers.get('location')).toBe('/');
      const cookie = callback.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      const response = await current(request('/api/me', 'GET', cookie));
      expect(response.status).toBe(200);
      const player = await response.json();
      expect(player).toMatchObject({ _id: 'legacy', name: 'Legacy', points: 45, isAnonymous: false });
      expect(JSON.parse(player.history)).toHaveLength(2);
      expect(JSON.parse(player.history)[0]).toEqual(legacy);
    } finally { vi.unstubAllGlobals(); }
  });
});
