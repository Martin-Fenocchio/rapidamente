import { GetCommand, TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/** Transfer or deduplicate one guest day; both profiles must already be locked to each other. */
export async function transferGuestDay(client: DynamoDBDocumentClient, tableName: string, sourceId: string, targetId: string, date: string) {
  const parsedDate = new Date(`${date}T00:00:00Z`);
  if (sourceId === targetId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) throw new Error('INVALID_GUEST_TRANSFER');
  const sourcePk = `PLAYER#${sourceId}`;
  const targetPk = `PLAYER#${targetId}`;
  const sourceKey = { pk: sourcePk, sk: `DAY#${date}` };
  const sourceDay = async () => (await client.send(new GetCommand({ TableName: tableName, Key: sourceKey, ConsistentRead: true }))).Item;
  const source = await sourceDay();
  if (!source) throw new Error('GUEST_RESULT_NOT_FOUND');
  if (source.linkedTo === targetId) return { disposition: source.linkDisposition as string };
  if (source.linkedTo || source.date !== date || !Number.isInteger(source.pointsOfDay) || source.pointsOfDay < 0 || source.pointsOfDay > 10 || typeof source.time !== 'number' || !Number.isFinite(source.time) || source.time < 0 || source.time > 300) throw new Error('INVALID_GUEST_RESULT');
  const legacyDate = new Date(`${date}T12:00:00-03:00`).toLocaleDateString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' });
  const duplicateKeys = [`DAY#${date}`, `LEGACYDATE#${legacyDate}`, `LEGACYISO#${date}`].map(sk => ({ pk: targetPk, sk }));
  const existing = await Promise.all(duplicateKeys.map(Key => client.send(new GetCommand({ TableName: tableName, Key, ConsistentRead: true }))));
  const duplicateIndex = existing.findIndex(value => value.Item);
  const disposition = duplicateIndex < 0 ? 'transferred' : 'duplicate';
  const lockCheck = { ConditionCheck: { TableName: tableName, Key: { pk: sourcePk, sk: 'PROFILE' }, ConditionExpression: 'linkTarget = :target AND attribute_not_exists(retiredInto)', ExpressionAttributeValues: { ':target': targetId } } };
  const markSource = { Update: { TableName: tableName, Key: sourceKey, UpdateExpression: 'SET linkedTo = :target, linkDisposition = :disposition', ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(linkedTo)', ExpressionAttributeValues: { ':target': targetId, ':disposition': disposition } } };
  const targetLock = { ConditionCheck: { TableName: tableName, Key: { pk: targetPk, sk: 'PROFILE' }, ConditionExpression: 'linkSource = :source AND attribute_not_exists(retiredInto)', ExpressionAttributeValues: { ':source': sourceId } } };
  try {
    if (duplicateIndex >= 0) {
      await client.send(new TransactWriteCommand({ TransactItems: [lockCheck, targetLock, markSource, { ConditionCheck: { TableName: tableName, Key: duplicateKeys[duplicateIndex], ConditionExpression: 'attribute_exists(pk)' } }] }));
    } else {
      const targetProfile = (await client.send(new GetCommand({ TableName: tableName, Key: { pk: targetPk, sk: 'PROFILE' }, ConsistentRead: true }))).Item;
      const revision = targetProfile?.revision ?? 0;
      if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('INVALID_PLAYER_REVISION');
      await client.send(new TransactWriteCommand({ TransactItems: [
        lockCheck, markSource,
        ...duplicateKeys.slice(1).map(Key => ({ ConditionCheck: { TableName: tableName, Key, ConditionExpression: 'attribute_not_exists(pk)' } })),
        { Put: { TableName: tableName, Item: { ...duplicateKeys[0], date, pointsOfDay: source.pointsOfDay, time: source.time, historyOrder: revision + 1 }, ConditionExpression: 'attribute_not_exists(pk)' } },
        { Update: { TableName: tableName, Key: { pk: targetPk, sk: 'PROFILE' }, UpdateExpression: 'ADD points :points, revision :one', ConditionExpression: 'linkSource = :source AND attribute_not_exists(retiredInto) AND (attribute_not_exists(revision) OR revision = :revision)', ExpressionAttributeValues: { ':source': sourceId, ':points': source.pointsOfDay, ':one': 1, ':revision': revision } } },
      ] }));
    }
    return { disposition };
  } catch (error) {
    const after = await sourceDay();
    if (after?.linkedTo === targetId) return { disposition: after.linkDisposition as string };
    throw error;
  }
}
