import { GetCommand, TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { AppError } from '../../http/errors';

/** Bind a server-verified identity to its migrated player without overwriting another binding. */
export async function claimMigratedPlayer(client: DynamoDBDocumentClient, tableName: string, identity: { id: string; email?: string; emailVerified: boolean; isAnonymous: boolean }) {
  const authKey = { pk: `AUTH#${identity.id}`, sk: 'MAP' };
  const existingBinding = async () => (await client.send(new GetCommand({ TableName: tableName, Key: authKey, ConsistentRead: true }))).Item?.playerId as string | undefined;
  const bound = await existingBinding();
  if (bound) {
    const profile = await client.send(new GetCommand({ TableName: tableName, Key: { pk: `PLAYER#${bound}`, sk: 'PROFILE' }, ConsistentRead: true }));
    if (!profile.Item || profile.Item.retiredInto) throw new AppError('ACCOUNT_ALREADY_LINKED', 409);
    return bound;
  }
  if (identity.isAnonymous || !identity.emailVerified || !identity.email?.trim()) return null;
  const email = identity.email.trim().toLowerCase();
  const mapping = await client.send(new GetCommand({ TableName: tableName, Key: { pk: `EMAIL#${email}`, sk: 'MAP' }, ConsistentRead: true }));
  const playerId = mapping.Item?.playerId as string | undefined;
  if (!playerId) return null;
  try {
    await client.send(new TransactWriteCommand({ TransactItems: [
      { ConditionCheck: { TableName: tableName, Key: { pk: `EMAIL#${email}`, sk: 'MAP' }, ConditionExpression: 'playerId = :player', ExpressionAttributeValues: { ':player': playerId } } },
      { Put: { TableName: tableName, Item: { ...authKey, playerId }, ConditionExpression: 'attribute_not_exists(pk)' } },
      { Update: { TableName: tableName, Key: { pk: `PLAYER#${playerId}`, sk: 'PROFILE' }, UpdateExpression: 'SET authUserId = :auth', ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(retiredInto) AND (attribute_not_exists(authUserId) OR authUserId = :auth)', ExpressionAttributeValues: { ':auth': identity.id } } },
    ] }));
    return playerId;
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') throw error;
    const after = await existingBinding();
    if (after === playerId) return after;
    throw new AppError('ACCOUNT_LINK_CONFLICT', 409);
  }
}
