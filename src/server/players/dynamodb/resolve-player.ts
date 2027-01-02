import { randomBytes } from 'node:crypto';
import { GetCommand, TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { claimMigratedPlayer } from './claim-player';

/** Experimental identity resolution; input must originate from a verified server session. */
export async function resolvePlayerId(client: DynamoDBDocumentClient, tableName: string, identity: { id: string; name: string; email?: string; emailVerified: boolean; isAnonymous: boolean }) {
  if (!identity.id) throw new Error('INVALID_PLAYER_IDENTITY');
  const email = !identity.isAnonymous && identity.emailVerified && identity.email?.trim() ? identity.email.trim().toLowerCase() : undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const claimed = await claimMigratedPlayer(client, tableName, identity);
    if (claimed) return claimed;
    if (!identity.name.trim() || identity.name.trim().length > 60) throw new Error('INVALID_PLAYER_IDENTITY');
    const playerId = randomBytes(12).toString('hex');
    try {
      await client.send(new TransactWriteCommand({ TransactItems: [
        { Put: { TableName: tableName, Item: { pk: `PLAYER#${playerId}`, sk: 'PROFILE', name: identity.name.trim(), points: 0, revision: 0, authUserId: identity.id, ...(email ? { email } : {}) }, ConditionExpression: 'attribute_not_exists(pk)' } },
        { Put: { TableName: tableName, Item: { pk: `AUTH#${identity.id}`, sk: 'MAP', playerId }, ConditionExpression: 'attribute_not_exists(pk)' } },
        ...(email ? [{ Put: { TableName: tableName, Item: { pk: `EMAIL#${email}`, sk: 'MAP', playerId }, ConditionExpression: 'attribute_not_exists(pk)' } }] : []),
      ] }));
      return playerId;
    } catch (error) {
      // A timeout can happen after commit. A strong read makes a retry safe.
      const bound = await client.send(new GetCommand({ TableName: tableName, Key: { pk: `AUTH#${identity.id}`, sk: 'MAP' }, ConsistentRead: true }));
      if (typeof bound.Item?.playerId === 'string') {
        const resolved = await claimMigratedPlayer(client, tableName, identity);
        if (resolved) return resolved;
      }
      if (!(error instanceof Error) || error.name !== 'TransactionCanceledException' || attempt === 2) throw error;
    }
  }
  throw new Error('PLAYER_RESOLUTION_FAILED');
}
