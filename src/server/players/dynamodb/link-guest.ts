import { GetCommand, QueryCommand, TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { transferGuestDay } from './transfer-guest-day';

/** Experimental resumable guest merge; not wired into Better Auth or the production app. */
export async function linkGuestProfiles(client: DynamoDBDocumentClient, tableName: string, sourceId: string, targetId: string) {
  if (sourceId === targetId) return;
  const sourceKey = { pk: `PLAYER#${sourceId}`, sk: 'PROFILE' };
  const targetKey = { pk: `PLAYER#${targetId}`, sk: 'PROFILE' };
  const getSource = async () => (await client.send(new GetCommand({ TableName: tableName, Key: sourceKey, ConsistentRead: true }))).Item;
  const source = await getSource();
  if (!source) throw new Error('GUEST_PROFILE_NOT_FOUND');
  if (source.retiredInto === targetId) return;
  await client.send(new TransactWriteCommand({ TransactItems: [
    { Update: { TableName: tableName, Key: sourceKey, UpdateExpression: 'SET linkTarget = :target', ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(retiredInto) AND attribute_not_exists(linkSource) AND (attribute_not_exists(linkTarget) OR linkTarget = :target)', ExpressionAttributeValues: { ':target': targetId } } },
    { Update: { TableName: tableName, Key: targetKey, UpdateExpression: 'SET linkSource = :source', ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(retiredInto) AND attribute_not_exists(linkTarget) AND (attribute_not_exists(linkSource) OR linkSource = :source)', ExpressionAttributeValues: { ':source': sourceId } } },
  ] }));
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await client.send(new QueryCommand({ TableName: tableName, ConsistentRead: true, Limit: 50, ExclusiveStartKey: cursor, KeyConditionExpression: 'pk = :pk AND begins_with(#sk, :day)', ExpressionAttributeNames: { '#sk': 'sk' }, ExpressionAttributeValues: { ':pk': sourceKey.pk, ':day': 'DAY#' } }));
    for (const item of page.Items ?? []) {
      if (typeof item.sk !== 'string' || !item.sk.startsWith('DAY#')) throw new Error('INVALID_GUEST_RESULT');
      await transferGuestDay(client, tableName, sourceId, targetId, item.sk.slice(4));
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  try {
    await client.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: tableName, Key: sourceKey, UpdateExpression: 'SET retiredInto = :target REMOVE linkTarget', ConditionExpression: 'linkTarget = :target AND attribute_not_exists(retiredInto)', ExpressionAttributeValues: { ':target': targetId } } },
      { Update: { TableName: tableName, Key: targetKey, UpdateExpression: 'REMOVE linkSource', ConditionExpression: 'linkSource = :source AND attribute_not_exists(retiredInto)', ExpressionAttributeValues: { ':source': sourceId } } },
    ] }));
  } catch (error) {
    if ((await getSource())?.retiredInto === targetId) return;
    throw error;
  }
}
