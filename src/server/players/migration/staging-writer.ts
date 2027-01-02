import { GetCommand, PutCommand, ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ImportItem } from './import-plan';

const tables = { players: 'rapidamente-staging-players', archive: 'rapidamente-staging-archive', auth: 'rapidamente-staging-auth' } as const;
function key(item: Pick<ImportItem, 'pk' | 'sk'>) { return JSON.stringify([item.pk, item.sk]); }
function canonical(value: unknown): unknown {
  if (value instanceof Uint8Array) return { binary: Buffer.from(value).toString('base64') };
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, item]) => [name, canonical(item)]));
  return value;
}
function equal(a: unknown, b: unknown) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
async function scan(client: DynamoDBDocumentClient, tableName: string) {
  const items: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await client.send(new ScanCommand({ TableName: tableName, ConsistentRead: true, ExclusiveStartKey: cursor }));
    items.push(...(page.Items ?? [])); cursor = page.LastEvaluatedKey;
  } while (cursor);
  return items;
}
function expectedMap(items: ImportItem[]) {
  const expected = new Map<string, ImportItem>();
  for (const item of items) {
    if (!item.pk || !item.sk || expected.has(key(item))) throw new Error('DUPLICATE_PLANNED_ITEM');
    expected.set(key(item), item);
  }
  return expected;
}
async function verifyExisting(client: DynamoDBDocumentClient, tableName: string, expected: Map<string, ImportItem>, complete: boolean) {
  const actual = await scan(client, tableName);
  for (const item of actual) {
    if (typeof item.pk !== 'string' || typeof item.sk !== 'string') throw new Error('UNEXPECTED_STAGING_ITEM');
    const planned = expected.get(key({ pk: item.pk, sk: item.sk }));
    if (!planned || !equal(planned, item)) throw new Error('STAGING_CONTENT_CONFLICT');
  }
  if (complete && actual.length !== expected.size) throw new Error('STAGING_VERIFICATION_FAILED');
}

/** Staging-only, resumable writer. Never use while staging serves traffic. */
export async function writeStagingPlan(client: DynamoDBDocumentClient, plan: { players: ImportItem[]; archive: ImportItem[] }, dryRun = true) {
  const expectedPlayers = expectedMap(plan.players);
  const expectedArchive = expectedMap(plan.archive);
  if ((await scan(client, tables.auth)).length) throw new Error('STAGING_AUTH_NOT_EMPTY');
  await verifyExisting(client, tables.players, expectedPlayers, false);
  await verifyExisting(client, tables.archive, expectedArchive, false);
  if (dryRun) return { playerItems: expectedPlayers.size, archiveItems: expectedArchive.size, written: false };
  for (const [tableName, items] of [[tables.archive, plan.archive], [tables.players, plan.players]] as const) {
    for (const item of items) {
      try { await client.send(new PutCommand({ TableName: tableName, Item: item, ConditionExpression: 'attribute_not_exists(pk)' })); }
      catch (error) {
        if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error;
        const existing = await client.send(new GetCommand({ TableName: tableName, Key: { pk: item.pk, sk: item.sk }, ConsistentRead: true }));
        if (!equal(existing.Item, item)) throw new Error('STAGING_CONTENT_CONFLICT');
      }
    }
  }
  await verifyExisting(client, tables.players, expectedPlayers, true);
  await verifyExisting(client, tables.archive, expectedArchive, true);
  return { playerItems: expectedPlayers.size, archiveItems: expectedArchive.size, written: true };
}
