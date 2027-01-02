import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { closeSync, fsyncSync, openSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { BSON, MongoClient } from 'mongodb';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { z } from 'zod';
import { buildImportPlan, canonicalOriginal, type SourceRecord } from '../src/server/players/migration/import-plan';
import { writeProductionPlan } from '../src/server/players/migration/staging-writer';

const args = process.argv.slice(2);
if (args.some(arg => arg !== '--apply') || args.length > 1) throw new Error('USAGE: import-dynamodb-production [--apply]');
const apply = args.includes('--apply');
const region = 'sa-east-1';
const profile = 'rapidamente';
const account = '654654439327';
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.string().regex(/^[0-9a-f]{24}$/);
const schema = z.object({ sourceFile: z.string(), sourceSha256: hash, approvals: z.array(z.object({ ids: z.tuple([id, id]), originalHashes: z.tuple([hash, hash]) }).strict()) }).strict();
const privateDir = realpathSync('.migration-private');
if ((statSync(privateDir).mode & 0o077) !== 0) throw new Error('UNPROTECTED_PRIVATE_DIRECTORY');
const manifestPath = realpathSync(path.join(privateDir, 'dynamodb-approved-manifest.json'));
if (!manifestPath.startsWith(privateDir + path.sep) || (statSync(manifestPath).mode & 0o077) !== 0) throw new Error('UNPROTECTED_MANIFEST');
const manifest = schema.parse(JSON.parse(readFileSync(manifestPath, 'utf8')));
const uri = parseEnv(readFileSync('/Users/mar/code/personal/rapidamente-backend/.env', 'utf8')).DATA_BASE;
if (!uri) throw new Error('SOURCE_CONFIG_MISSING');
const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 20000 });
const sts = new STSClient({ region, profile });
const ddb = new DynamoDBClient({ region, profile });
let phase = 'verify account';
function awsJson(command: string[]) {
  const output = execFileSync('aws', [...command, '--profile', profile, '--region', region, '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return output.trim() ? JSON.parse(output) : {};
}
function checkFrozen() {
  const concurrency = awsJson(['lambda', 'get-function-concurrency', '--function-name', 'rapidamente']);
  const configuration = awsJson(['lambda', 'get-function-configuration', '--function-name', 'rapidamente']);
  if (concurrency.ReservedConcurrentExecutions !== 0 || configuration.FunctionArn !== `arn:aws:lambda:${region}:${account}:function:rapidamente` || !Number.isInteger(configuration.Timeout) || configuration.Timeout > 55) throw new Error('SOURCE_NOT_FROZEN');
  return configuration.Timeout as number;
}
function digest(records: SourceRecord[]) {
  const entries = records.map(record => canonicalOriginal(record)).sort();
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}
function linked(records: SourceRecord[]) {
  for (const record of records) if (record.email != null && typeof record.email !== 'string') throw new Error('INVALID_SOURCE_EMAIL');
  return records.filter(record => typeof record.email === 'string' && record.email.trim() !== '');
}
async function readSource() { return await mongo.db().collection('users').find({}).toArray() as SourceRecord[]; }
try {
  if ((await sts.send(new GetCallerIdentityCommand({}))).Account !== account) throw new Error('AWS_ACCOUNT_MISMATCH');
  if (apply) {
    phase = 'verify legacy backend is frozen';
    const timeout = checkFrozen();
    await delay((timeout + 2) * 1000);
    checkFrozen();
  }
  phase = 'read and review source';
  await mongo.connect();
  const source = await readSource();
  const emails = linked(source);
  const plan = buildImportPlan(emails, manifest.approvals);
  if (apply) {
    const second = linked(await readSource());
    if (digest(emails) !== digest(second)) throw new Error('SOURCE_CHANGED');
    checkFrozen();
    phase = 'write and verify protected backup';
    const backup = BSON.EJSON.stringify({ format: 'rapidamente-email-users-backup-v1', sourceDatabase: mongo.db().databaseName, createdAt: new Date(), records: emails }, { relaxed: false });
    const file = path.join(privateDir, `production-email-backup-${Date.now()}-${randomBytes(4).toString('hex')}.json`);
    const fd = openSync(file, 'wx', 0o600);
    try { writeFileSync(fd, backup); fsyncSync(fd); } finally { closeSync(fd); }
    const restored = BSON.EJSON.parse(readFileSync(file, 'utf8')).records as SourceRecord[];
    if (!Array.isArray(restored) || digest(restored) !== digest(emails)) throw new Error('BACKUP_VERIFICATION_FAILED');
  }
  phase = apply ? 'write and verify production tables' : 'check production dry run';
  const result = await writeProductionPlan(DynamoDBDocumentClient.from(ddb), plan, !apply);
  if (apply) {
    phase = 'verify source remained frozen';
    checkFrozen();
    if (digest(linked(await readSource())) !== digest(emails)) throw new Error('SOURCE_CHANGED_AFTER_IMPORT');
  }
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', ...plan.summary, excluded: source.length - emails.length, ...result, sourceWritten: false, backupVerified: apply, sourceFreezeChecked: apply }));
} catch (error) {
  const code = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : error instanceof Error ? error.name : 'UNKNOWN_ERROR';
  console.error(JSON.stringify({ error: 'PRODUCTION_IMPORT_FAILED', phase, code }));
  process.exitCode = 1;
} finally { await mongo.close(); sts.destroy(); ddb.destroy(); }
