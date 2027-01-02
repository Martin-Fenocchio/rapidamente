import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { BSON } from 'mongodb';
import { z } from 'zod';
import { buildImportPlan, type SourceRecord } from '../src/server/players/migration/import-plan';
import { writeStagingPlan } from '../src/server/players/migration/staging-writer';

const id = z.string().regex(/^[0-9a-f]{24}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const manifestSchema = z.object({ sourceFile: z.string(), sourceSha256: hash, approvals: z.array(z.object({ ids: z.tuple([id, id]), originalHashes: z.tuple([hash, hash]) }).strict()) }).strict();
const args = process.argv.slice(2);
const accountArgs = args.filter(arg => arg.startsWith('--account='));
if (accountArgs.length !== 1 || args.some(arg => arg !== '--apply' && !arg.startsWith('--account=')) || args.filter(arg => arg === '--apply').length > 1) throw new Error('USAGE: import-dynamodb-staging --account=AWS_ACCOUNT_ID [--apply]');
const account = accountArgs[0].slice('--account='.length);
if (!/^\d{12}$/.test(account)) throw new Error('INVALID_AWS_ACCOUNT');
const apply = args.includes('--apply');
const privateDir = realpathSync('.migration-private');
function privateFile(file: string) {
  const resolved = realpathSync(file);
  if (!resolved.startsWith(privateDir + path.sep) || (statSync(resolved).mode & 0o077) !== 0) throw new Error('UNPROTECTED_PRIVATE_FILE');
  return resolved;
}
let phase = 'load reviewed snapshot';
let sts: STSClient | undefined;
let ddb: DynamoDBClient | undefined;
try {
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(privateFile('.migration-private/dynamodb-approved-manifest.json'), 'utf8')));
  const bytes = readFileSync(privateFile(manifest.sourceFile));
  if (createHash('sha256').update(bytes).digest('hex') !== manifest.sourceSha256) throw new Error('REVIEWED_SNAPSHOT_CHANGED');
  const records: unknown = BSON.EJSON.parse(bytes.toString('utf8')).records;
  if (!Array.isArray(records)) throw new Error('INVALID_SOURCE_SNAPSHOT');
  const plan = buildImportPlan(records as SourceRecord[], manifest.approvals);
  phase = 'verify AWS account';
  const region = 'sa-east-1';
  const initialSts = new STSClient({ region, profile: 'rapidamente' });
  const credentials = await initialSts.config.credentials();
  initialSts.destroy();
  sts = new STSClient({ region, credentials });
  if ((await sts.send(new GetCallerIdentityCommand({}))).Account !== account) throw new Error('AWS_ACCOUNT_MISMATCH');
  ddb = new DynamoDBClient({ region, credentials });
  phase = apply ? 'write and verify staging' : 'check staging dry run';
  const result = await writeStagingPlan(DynamoDBDocumentClient.from(ddb), plan, !apply);
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', ...plan.summary, ...result, region, productionWritten: false }));
} catch (error) {
  const code = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : error instanceof Error ? error.name : 'UNKNOWN_ERROR';
  console.error(JSON.stringify({ error: 'STAGING_IMPORT_FAILED', phase, code }));
  process.exitCode = 1;
} finally { sts?.destroy(); ddb?.destroy(); }
