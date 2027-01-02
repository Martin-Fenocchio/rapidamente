import { ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/** Scan and sort public player profiles; cost grows with the entire table, not just profiles. */
export async function dynamoLeaderboard(client: DynamoDBDocumentClient, tableName: string, pageSize = 100) {
  const players: { _id: string; name: string; points: number }[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await client.send(new ScanCommand({
      TableName: tableName,
      ConsistentRead: true,
      Limit: pageSize,
      ExclusiveStartKey: cursor,
      FilterExpression: '#sk = :profile AND begins_with(pk, :player) AND attribute_not_exists(retiredInto)',
      ProjectionExpression: 'pk, #name, points',
      ExpressionAttributeNames: { '#sk': 'sk', '#name': 'name' },
      ExpressionAttributeValues: { ':profile': 'PROFILE', ':player': 'PLAYER#' },
    }));
    for (const item of page.Items ?? []) {
      if (typeof item.pk !== 'string' || typeof item.name !== 'string' || typeof item.points !== 'number' || !Number.isFinite(item.points)) throw new Error('INVALID_PLAYER_PROFILE');
      players.push({ _id: item.pk.slice('PLAYER#'.length), name: item.name, points: item.points });
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  players.sort((a, b) => b.points - a.points || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  return players.slice(0, 500);
}
