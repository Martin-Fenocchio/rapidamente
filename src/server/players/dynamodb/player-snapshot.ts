import { GetCommand, QueryCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { AppError } from '../../http/errors';

/** Retry if the player revision changes while reading profile and history items. */
export async function playerSnapshot(client: DynamoDBDocumentClient, tableName: string, playerId: string) {
  const pk = `PLAYER#${playerId}`;
  const getProfile = async () => (await client.send(new GetCommand({ TableName: tableName, Key: { pk, sk: 'PROFILE' }, ConsistentRead: true }))).Item;
  const query = async (prefix: string) => {
    const items: Record<string, unknown>[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await client.send(new QueryCommand({ TableName: tableName, ConsistentRead: true, ExclusiveStartKey: cursor, KeyConditionExpression: 'pk = :pk AND begins_with(#sk, :prefix)', ExpressionAttributeNames: { '#sk': 'sk' }, ExpressionAttributeValues: { ':pk': pk, ':prefix': prefix } }));
      items.push(...(page.Items ?? []));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return items;
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await getProfile();
    if (!before || before.retiredInto) throw new AppError('PLAYER_NOT_FOUND', 404);
    if (before.linkSource || before.linkTarget) throw new AppError('ACCOUNT_LINK_IN_PROGRESS', 409);
    const legacy = await query('HISTORY#');
    const days = await query('DAY#');
    const after = await getProfile();
    if (!after || after.retiredInto) throw new AppError('PLAYER_NOT_FOUND', 404);
    if (after.linkSource || after.linkTarget) throw new AppError('ACCOUNT_LINK_IN_PROGRESS', 409);
    if ((before.revision ?? 0) !== (after.revision ?? 0)) continue;
    if (typeof after.name !== 'string' || typeof after.points !== 'number' || !Number.isFinite(after.points)) throw new Error('INVALID_PLAYER_PROFILE');
    const history: unknown[] = legacy.map(item => {
      if (typeof item.entryJson !== 'string') throw new Error('INVALID_STORED_HISTORY');
      const entry: unknown = JSON.parse(item.entryJson);
      if (!entry || typeof entry !== 'object' || !('date' in entry) || typeof entry.date !== 'string') throw new Error('INVALID_STORED_HISTORY');
      return entry;
    });
    for (const day of days) if (!Number.isSafeInteger(day.historyOrder) || (day.historyOrder as number) < 1) throw new Error('INVALID_STORED_HISTORY');
    days.sort((a, b) => (a.historyOrder as number) - (b.historyOrder as number));
    if (new Set(days.map(day => day.historyOrder)).size !== days.length) throw new Error('INVALID_STORED_HISTORY');
    for (const day of days) {
      if (typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date) || typeof day.pointsOfDay !== 'number' || typeof day.time !== 'number') throw new Error('INVALID_STORED_HISTORY');
      const date = new Date(`${day.date}T12:00:00-03:00`).toLocaleDateString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' });
      history.push({ date, isoDate: day.date, pointsOfDay: day.pointsOfDay, time: day.time });
    }
    return { _id: playerId, name: after.name, points: after.points, history: JSON.stringify(history) };
  }
  throw new AppError('PLAYER_STATE_BUSY', 503);
}
