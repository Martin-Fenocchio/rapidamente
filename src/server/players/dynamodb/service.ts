import 'server-only';
import { GetCommand, ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../http/errors';
import { challengeDate } from '../history';
import { claimMigratedPlayer } from './claim-player';
import { recordDailyResult } from './daily-result';
import { dynamoLeaderboard } from './leaderboard';
import { linkGuestProfiles } from './link-guest';
import { playerSnapshot } from './player-snapshot';
import { resolvePlayerId } from './resolve-player';

const nameInput = z.string().trim().min(1).max(60);
const resultInput = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), pointsOfDay: z.number().int().min(0).max(10), time: z.number().finite().min(0).max(300) }).strict();
type Identity = { id: string; name: string; email?: string; emailVerified: boolean; isAnonymous: boolean };

/** Player operations for the DynamoDB provider; identity must come from a verified server session. */
export function dynamoPlayerService(client: DynamoDBDocumentClient, tableName: string) {
  const binding = async (id: string) => (await client.send(new GetCommand({ TableName: tableName, Key: { pk: `AUTH#${id}`, sk: 'MAP' }, ConsistentRead: true }))).Item?.playerId as string | undefined;
  const resume = async (playerId: string) => {
    const profile = (await client.send(new GetCommand({ TableName: tableName, Key: { pk: `PLAYER#${playerId}`, sk: 'PROFILE' }, ConsistentRead: true }))).Item;
    if (!profile || profile.retiredInto) throw new AppError('PLAYER_NOT_FOUND', 404);
    if (typeof profile.linkSource === 'string') await linkGuestProfiles(client, tableName, profile.linkSource, playerId);
    if (profile.linkTarget) throw new AppError('ACCOUNT_LINK_IN_PROGRESS', 409);
  };
  const read = async (playerId: string) => { await resume(playerId); return playerSnapshot(client, tableName, playerId); };
  const nameExists = async (name: string) => {
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await client.send(new ScanCommand({ TableName: tableName, ConsistentRead: true, Limit: 100, ExclusiveStartKey: cursor, FilterExpression: '#sk = :profile AND begins_with(pk, :player) AND #name = :name', ExpressionAttributeNames: { '#sk': 'sk', '#name': 'name' }, ExpressionAttributeValues: { ':profile': 'PROFILE', ':player': 'PLAYER#', ':name': name }, ProjectionExpression: 'pk' }));
      if (page.Items?.length) return true;
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return false;
  };
  return {
    async leaderboard() { return dynamoLeaderboard(client, tableName); },
    async resolve(identity: Identity, requestedName?: string) {
      const existing = await claimMigratedPlayer(client, tableName, identity);
      if (existing) return read(existing);
      const name = nameInput.parse(requestedName ?? identity.name);
      const displayName = await nameExists(name) ? `${name}-${randomInt(1000, 10000)}` : name;
      return read(await resolvePlayerId(client, tableName, { ...identity, name: displayName }));
    },
    async current(authUserId: string) {
      const playerId = await binding(authUserId);
      if (!playerId) throw new AppError('PLAYER_NOT_FOUND', 404);
      return read(playerId);
    },
    async saveResult(authUserId: string, raw: unknown, now = new Date()) {
      const input = resultInput.parse(raw);
      if (input.date !== challengeDate(now)) throw new AppError('CHALLENGE_EXPIRED', 409);
      const playerId = await binding(authUserId);
      if (!playerId) throw new AppError('PLAYER_NOT_FOUND', 404);
      await resume(playerId);
      const result = await recordDailyResult(client, tableName, playerId, input);
      return { ...await read(playerId), ...result };
    },
    async linkGuest(guestAuthId: string, targetAuthId: string) {
      if (guestAuthId === targetAuthId) return;
      const [source, target] = await Promise.all([binding(guestAuthId), binding(targetAuthId)]);
      if (!source || !target || source === target) return;
      await linkGuestProfiles(client, tableName, source, target);
    },
  };
}
