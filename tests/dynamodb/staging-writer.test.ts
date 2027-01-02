import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ObjectId } from 'mongodb';
import { buildImportPlan, originalDigest, type SourceRecord } from '../../src/server/players/migration/import-plan';
import { writeProductionPlan, writeStagingPlan } from '../../src/server/players/migration/staging-writer';
import { dynamoPlayerService } from '../../src/server/players/dynamodb/service';
import { startDynamoLocal } from './local';

let server: Awaited<ReturnType<typeof startDynamoLocal>>;
let db: DynamoDBDocumentClient;
const names = ['rapidamente-staging-auth', 'rapidamente-staging-players', 'rapidamente-staging-archive'];
beforeAll(async () => {
  server = await startDynamoLocal();
  for (const TableName of [...names, ...names.map(name => name.replace('-staging-', '-production-'))]) await server.client.send(new CreateTableCommand({ TableName, BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }] }));
  db = DynamoDBDocumentClient.from(server.client);
});
afterAll(() => server?.close());
describe('protected staging importer', () => {
  it('dry-runs, resumes a partial import, verifies exact data and recovers the retained player', async () => {
    const first: SourceRecord = { _id: new ObjectId('000000000000000000000001'), name: 'Player', email: 'A@example.test', points: 10, history: JSON.stringify([{ date: '1/1/2020', pointsOfDay: 5 }]) };
    const second: SourceRecord = { _id: new ObjectId('000000000000000000000002'), name: 'Player 2', email: 'a@example.test', points: 7, history: JSON.stringify([{ date: '1/2/2020', pointsOfDay: 2 }]) };
    const guest: SourceRecord = { _id: new ObjectId('000000000000000000000003'), name: 'Guest', points: 99 };
    const plan = buildImportPlan([first, second, guest], [{ ids: [first._id.toHexString(), second._id.toHexString()], originalHashes: [originalDigest(first), originalDigest(second)] }]);
    expect(await writeStagingPlan(db, plan)).toMatchObject({ written: false });
    expect((await db.send(new ScanCommand({ TableName: names[1] }))).Items).toHaveLength(0);
    let writes = 0;
    server.client.middlewareStack.add((next, context) => async args => {
      if (context.commandName === 'PutItemCommand' && ++writes === 3) throw new Error('injected import interruption');
      return next(args);
    }, { name: 'interruptImport', step: 'initialize' });
    try { await expect(writeStagingPlan(db, plan, false)).rejects.toThrow('injected import interruption'); }
    finally { server.client.middlewareStack.remove('interruptImport'); }
    expect(await writeStagingPlan(db, plan, false)).toMatchObject({ written: true });
    expect(await writeStagingPlan(db, plan, false)).toMatchObject({ written: true });
    const player = await dynamoPlayerService(db, names[1]).resolve({ id: 'synthetic-google', name: 'Other', email: 'a@example.test', emailVerified: true, isAnonymous: false });
    expect(player).toMatchObject({ _id: first._id.toHexString(), name: 'Player', points: 10 });
    expect(JSON.parse(player.history)).toHaveLength(2);
    expect((await db.send(new ScanCommand({ TableName: names[2] }))).Items?.some(item => String(item.pk).includes(guest._id.toHexString()))).toBe(false);
    await expect(writeStagingPlan(db, plan, false)).rejects.toThrow('STAGING_CONTENT_CONFLICT');
  });
  it('refuses to import once staging authentication has been used', async () => {
    await db.send(new PutCommand({ TableName: names[0], Item: { pk: 'synthetic-session', sk: 'record' } }));
    await expect(writeStagingPlan(db, { players: [], archive: [] }, false)).rejects.toThrow('STAGING_AUTH_NOT_EMPTY');
  });
});

describe('production destination isolation', () => {
  it('writes only the fixed production tables and refuses changed contents or used auth', async () => {
    const player: SourceRecord = { _id: new ObjectId('000000000000000000000004'), name: 'Production fixture', email: 'production@example.test', points: 4, history: '[]' };
    const plan = buildImportPlan([player], []);
    const prodPlayers = 'rapidamente-production-players';
    const prodArchive = 'rapidamente-production-archive';
    expect(await writeProductionPlan(db, plan)).toMatchObject({ written: false });
    expect((await db.send(new ScanCommand({ TableName: prodPlayers }))).Count).toBe(0);
    expect(await writeProductionPlan(db, plan, false)).toMatchObject({ written: true });
    expect((await db.send(new ScanCommand({ TableName: prodArchive }))).Count).toBe(plan.archive.length);
    expect(await writeProductionPlan(db, plan, false)).toMatchObject({ written: true });
    await db.send(new PutCommand({ TableName: prodPlayers, Item: { pk: 'unexpected', sk: 'PROFILE' } }));
    await expect(writeProductionPlan(db, plan, false)).rejects.toThrow('STAGING_CONTENT_CONFLICT');
    await db.send(new PutCommand({ TableName: 'rapidamente-production-auth', Item: { pk: 'session', sk: 'record' } }));
    await expect(writeProductionPlan(db, plan, false)).rejects.toThrow('STAGING_AUTH_NOT_EMPTY');
  });
});
