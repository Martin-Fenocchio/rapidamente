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
  try {
    await client.send(new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: tableName, Item: { ...resultKey, ...result }, ConditionExpression: 'attribute_not_exists(pk)' } },
        { Update: {
          TableName: tableName,
          Key: { pk: playerKey, sk: 'PROFILE' },
          UpdateExpression: 'ADD points :points',
          ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(retiredInto)',
          ExpressionAttributeValues: { ':points': result.pointsOfDay },
        } },
      ],
    }));
    return { alreadySaved: false };
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') throw error;
    const profile = await client.send(new GetCommand({ TableName: tableName, Key: { pk: playerKey, sk: 'PROFILE' }, ConsistentRead: true }));
    if (!profile.Item || profile.Item.retiredInto) throw error;
    const existing = await client.send(new GetCommand({ TableName: tableName, Key: resultKey, ConsistentRead: true }));
    if (existing.Item) return { alreadySaved: true };
    throw error;
  }
}
