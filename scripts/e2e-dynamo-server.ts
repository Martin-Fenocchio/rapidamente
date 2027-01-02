import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { assignSlots, deriveIndexMap, ensureSchema } from '@datar-platform/better-auth-dynamodb';
import { getAuthTables } from 'better-auth/db';
import { anonymous } from 'better-auth/plugins';
import { startDynamoLocal } from '../tests/dynamodb/local';

const local = await startDynamoLocal();
let child: ReturnType<typeof spawn> | undefined;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  child?.kill('SIGTERM');
  local.close();
  process.exit(code);
}
process.on('SIGINT', () => { void stop(); });
process.on('SIGTERM', () => { void stop(); });
try {
  const indexMap = deriveIndexMap(getAuthTables({ plugins: [anonymous({ disableDeleteAnonymousUser: true })], verification: { disableCleanup: true } }));
  indexMap.account = [{ index: 'byProviderAccount', pk: ['providerId', 'accountId'] }, ...(indexMap.account ?? [])];
  await ensureSchema({ client: local.client, tableName: 'rapidamente-local-auth', lookupSlots: assignSlots(indexMap).maxSlots, ttlAttribute: '__ba_ttl' });
  await local.client.send(new CreateTableCommand({ TableName: 'rapidamente-local-players', BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '4183'], {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production', VERCEL: '', VERCEL_ENV: '', RAPIDAMENTE_DATABASE_PROVIDER: 'dynamodb', RAPIDAMENTE_DYNAMODB_ENVIRONMENT: 'local', RAPIDAMENTE_DYNAMODB_REGION: 'us-east-1', RAPIDAMENTE_DYNAMODB_LOCAL_ENDPOINT: local.endpoint, BETTER_AUTH_URL: 'http://127.0.0.1:4183', BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', NEXT_PUBLIC_GA_ID: '', NEXT_PUBLIC_SENTRY_DSN: '' },
  });
  child.on('exit', code => { void stop(code ?? 1); });
} catch (error) { console.error(error); await stop(1); }
