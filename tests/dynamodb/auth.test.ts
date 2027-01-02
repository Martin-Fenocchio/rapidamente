import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { assignSlots, deriveIndexMap, dynamoAdapter, ensureSchema } from '@datar-platform/better-auth-dynamodb';
import { betterAuth } from 'better-auth';
import { getAuthTables } from 'better-auth/db';
import { anonymous } from 'better-auth/plugins';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let auth: { handler: (request: Request) => Promise<Response> };
const onLinkAccount = vi.fn();
let googleSubject = 'google-test-player';
let googleEmail = 'player@example.test';
const base = 'http://localhost:3000';
function request(path: string, method = 'GET', cookie = '', body?: unknown, origin = base) {
  return new Request(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
}
async function guest() {
  const result = await auth.handler(request('/api/auth/sign-in/anonymous', 'POST', '', {}));
  expect(result.status).toBe(200);
  const cookies = result.headers.getSetCookie();
  expect(cookies.some(value => /session_token=.*HttpOnly/i.test(value))).toBe(true);
  return cookies.map(value => value.split(';')[0]).join('; ');
}
beforeAll(async () => {
  server = await startDynamoLocal();
  const options = {
    secret: randomBytes(32).toString('hex'), baseURL: base, basePath: '/api/auth',
    database: dynamoAdapter({ tableName: 'rapidamente-auth-test', documentClient: DynamoDBDocumentClient.from(server.client), ttl: { defaultField: 'expiresAt' } }),
    emailAndPassword: { enabled: false }, verification: { disableCleanup: true },
    socialProviders: { google: { clientId: 'test.apps.googleusercontent.com', clientSecret: 'test', getUserInfo: async () => ({ user: { name: 'Test Player', email: googleEmail, emailVerified: true }, data: { sub: googleSubject, aud: 'test', azp: 'test', email: googleEmail, email_verified: true, exp: 2000000000, family_name: 'Player', given_name: 'Test', iat: 1000000000, iss: 'https://accounts.google.com', name: 'Test Player', picture: '' } }) } },
    session: { expiresIn: 60 * 60 * 24 * 7, cookieCache: { enabled: false } },
    // Better Auth disables origin validation automatically under NODE_ENV=test.
    advanced: { disableOriginCheck: false },
    plugins: [anonymous({ disableDeleteAnonymousUser: true, onLinkAccount })],
  };
  const indexMap = deriveIndexMap(getAuthTables(options));
  indexMap.account = [{ index: 'byProviderAccount', pk: ['providerId', 'accountId'] }, ...(indexMap.account ?? [])];
  options.database = dynamoAdapter({ tableName: 'rapidamente-auth-test', documentClient: DynamoDBDocumentClient.from(server.client), ttl: { defaultField: 'expiresAt' }, indexMap });
  await ensureSchema({ client: server.client, tableName: 'rapidamente-auth-test', lookupSlots: assignSlots(indexMap).maxSlots, ttlAttribute: '__ba_ttl' });
  auth = betterAuth(options);
});
afterAll(() => { vi.useRealTimers(); server?.close(); });

describe('Better Auth on isolated DynamoDB Local', () => {
  it('creates a signed HttpOnly guest session, restores it, and invalidates it on logout', async () => {
    const cookie = await guest();
    const response = await auth.handler(request('/api/auth/get-session', 'GET', cookie));
    const data = await response.json();
    expect(data.user.isAnonymous).toBe(true);
    expect((await auth.handler(request('/api/auth/sign-out', 'POST', cookie, {}))).status).toBe(200);
    expect(await (await auth.handler(request('/api/auth/get-session', 'GET', cookie))).json()).toBeNull();
  });
  it('rejects a forged session cookie', async () => {
    const cookie = await guest();
    const forged = cookie.replace(/session_token=[^;]+/, 'session_token=forged');
    expect(await (await auth.handler(request('/api/auth/get-session', 'GET', forged))).json()).toBeNull();
  });
  it('expires a session even if its cookie is still presented', async () => {
    const cookie = await guest();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    try { expect(await (await auth.handler(request('/api/auth/get-session', 'GET', cookie))).json()).toBeNull(); }
    finally { vi.useRealTimers(); }
  });
  it('starts Google OAuth with the registered callback without contacting Google', async () => {
    const response = await auth.handler(request('/api/auth/sign-in/social', 'POST', '', { provider: 'google', callbackURL: '/' }));
    const data = await response.json();
    expect(response.status).toBe(200);
    const url = new URL(data.url);
    expect(url.hostname).toBe('accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe(`${base}/api/auth/callback/google`);
  });
  it('links a guest when Google returns a verified identity', async () => {
    const guestCookie = await guest();
    const start = await auth.handler(request('/api/auth/sign-in/social', 'POST', guestCookie, { provider: 'google', callbackURL: '/' }));
    const { url } = await start.json();
    const state = new URL(url).searchParams.get('state');
    const stateCookies = start.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'test-token', token_type: 'Bearer', expires_in: 3600 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return originalFetch(input, init);
    });
    try {
      const callback = await auth.handler(request(`/api/auth/callback/google?code=test-code&state=${encodeURIComponent(state ?? '')}`, 'GET', `${guestCookie}; ${stateCookies}`));
      expect(new URL(callback.headers.get('location') ?? '', base).href).toBe(`${base}/`);
      expect(onLinkAccount).toHaveBeenCalledOnce();
      expect(onLinkAccount.mock.calls[0][0].newUser.user.email).toBe('player@example.test');
      const newCookie = callback.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      const signedIn = await (await auth.handler(request('/api/auth/get-session', 'GET', newCookie))).json();
      expect(signedIn.user.email).toBe('player@example.test');
      expect(signedIn.user.isAnonymous).toBe(false);
      const nextStart = await auth.handler(request('/api/auth/sign-in/social', 'POST', '', { provider: 'google', callbackURL: '/' }));
      const nextState = new URL((await nextStart.json()).url).searchParams.get('state');
      const nextCookies = nextStart.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      const nextCallback = await auth.handler(request(`/api/auth/callback/google?code=test-code&state=${encodeURIComponent(nextState ?? '')}`, 'GET', nextCookies));
      expect(new URL(nextCallback.headers.get('location') ?? '', base).href).toBe(`${base}/`);
      const nextCookie = nextCallback.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      const returning = await (await auth.handler(request('/api/auth/get-session', 'GET', nextCookie))).json();
      expect(returning.user.id).toBe(signedIn.user.id);
    } finally { vi.unstubAllGlobals(); }
  });
  it('rejects a cross-origin sign-out request', async () => {
    const cookie = await guest();
    const response = await auth.handler(request('/api/auth/sign-out', 'POST', cookie, {}, 'https://untrusted.example'));
    expect(response.status).toBe(403);
  });
  it('does not create separate identities for concurrent Google callbacks', async () => {
    googleSubject = 'concurrent-google-player';
    googleEmail = 'concurrent@example.test';
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'test-token', token_type: 'Bearer', expires_in: 3600 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return originalFetch(input, init);
    });
    try {
      const starts = await Promise.all(Array.from({ length: 2 }, () => auth.handler(request('/api/auth/sign-in/social', 'POST', '', { provider: 'google', callbackURL: '/' }))));
      const callbacks = await Promise.all(starts.map(async start => {
        const state = new URL((await start.json()).url).searchParams.get('state');
        const cookies = start.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
        return auth.handler(request(`/api/auth/callback/google?code=test-code&state=${encodeURIComponent(state ?? '')}`, 'GET', cookies));
      }));
      const users = await Promise.all(callbacks.filter(response => response.headers.get('location') === '/').map(async response => {
        const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
        return (await (await auth.handler(request('/api/auth/get-session', 'GET', cookie))).json()).user.id as string;
      }));
      expect(users.length).toBeGreaterThan(0);
      expect(new Set(users).size).toBe(1);
      const retryStart = await auth.handler(request('/api/auth/sign-in/social', 'POST', '', { provider: 'google', callbackURL: '/' }));
      const retryState = new URL((await retryStart.json()).url).searchParams.get('state');
      const retryCookies = retryStart.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      const retry = await auth.handler(request(`/api/auth/callback/google?code=test-code&state=${encodeURIComponent(retryState ?? '')}`, 'GET', retryCookies));
      expect(retry.headers.get('location')).toBe('/');
      const cookie = retry.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      const retryUser = await (await auth.handler(request('/api/auth/get-session', 'GET', cookie))).json();
      expect(retryUser.user.id).toBe(users[0]);
    } finally { vi.unstubAllGlobals(); }
  });
  it('recovers if account persistence fails after user creation', async () => {
    googleSubject = 'fault-google-player';
    googleEmail = 'fault@example.test';
    let injected = false;
    server.client.middlewareStack.add((next, context) => async (args) => {
      if (!injected && /^(PutItem|TransactWriteItems)Command$/.test(context.commandName ?? '') && JSON.stringify(args.input).includes('fault-google-player')) {
        injected = true;
        throw new Error('injected account write failure');
      }
      return next(args);
    }, { name: 'injectAccountFailure', step: 'initialize' });
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'test-token', token_type: 'Bearer', expires_in: 3600 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return originalFetch(input, init);
    });
    const signIn = async () => {
      const start = await auth.handler(request('/api/auth/sign-in/social', 'POST', '', { provider: 'google', callbackURL: '/' }));
      const state = new URL((await start.json()).url).searchParams.get('state');
      const cookies = start.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      return auth.handler(request(`/api/auth/callback/google?code=test-code&state=${encodeURIComponent(state ?? '')}`, 'GET', cookies));
    };
    try {
      await signIn();
      expect(injected).toBe(true);
      server.client.middlewareStack.remove('injectAccountFailure');
      const retry = await signIn();
      expect(retry.headers.get('location')).toBe('/');
      const cookie = retry.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      expect((await (await auth.handler(request('/api/auth/get-session', 'GET', cookie))).json()).user.email).toBe(googleEmail);
    } finally { server.client.middlewareStack.remove('injectAccountFailure'); vi.unstubAllGlobals(); }
  });
});
