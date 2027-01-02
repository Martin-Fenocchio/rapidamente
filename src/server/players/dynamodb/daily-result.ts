import { GetCommand, TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/** Experimental storage primitive. The production player service does not yet use this. */
export async function recordDailyResult(
  client: DynamoDBDocumentClient,
  tableName: string,
  playerId: string,
  result: { date: string; pointsOfDay: number; time: number },
) {
  const playerKey = `PLAYER#${playerId}`;
  const resultKey = { pk: playerKey, sk: `DAY#${result.date}` };
  const legacyDate = new Date(`${result.date}T12:00:00-03:00`).toLocaleDateString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' });
  const legacyKeys = [{ pk: playerKey, sk: `LEGACYDATE#${legacyDate}` }, { pk: playerKey, sk: `LEGACYISO#${result.date}` }];
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await client.send(new GetCommand({ TableName: tableName, Key: { pk: playerKey, sk: 'PROFILE' }, ConsistentRead: true }));
    const revision = current.Item?.revision ?? 0;
    if (!current.Item || current.Item.retiredInto || current.Item.linkTarget || current.Item.linkSource) throw new Error('PLAYER_UNAVAILABLE');
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('INVALID_PLAYER_REVISION');
    try {
    await client.send(new TransactWriteCommand({
      TransactItems: [
        ...legacyKeys.map(Key => ({ ConditionCheck: { TableName: tableName, Key, ConditionExpression: 'attribute_not_exists(pk)' } })),
        { Put: { TableName: tableName, Item: { ...resultKey, ...result, historyOrder: revision + 1 }, ConditionExpression: 'attribute_not_exists(pk)' } },
        { Update: {
          TableName: tableName,
          Key: { pk: playerKey, sk: 'PROFILE' },
          UpdateExpression: 'ADD points :points, revision :one',
          ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(retiredInto) AND attribute_not_exists(linkTarget) AND attribute_not_exists(linkSource) AND (attribute_not_exists(revision) OR revision = :revision)',
          ExpressionAttributeValues: { ':points': result.pointsOfDay, ':one': 1, ':revision': revision },
        } },
      ],
    }));
    return { alreadySaved: false };
    } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') throw error;
    const profile = await client.send(new GetCommand({ TableName: tableName, Key: { pk: playerKey, sk: 'PROFILE' }, ConsistentRead: true }));
    if (!profile.Item || profile.Item.retiredInto || profile.Item.linkTarget || profile.Item.linkSource) throw error;
    const existing = await Promise.all([resultKey, ...legacyKeys].map(Key => client.send(new GetCommand({ TableName: tableName, Key, ConsistentRead: true }))));
    if (existing.some(item => item.Item)) return { alreadySaved: true };
      if (attempt === 4) throw error;
    }
  }
  throw new Error('PLAYER_UPDATE_RETRY_EXHAUSTED');
}
