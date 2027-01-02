import 'server-only';
import { AppError } from '../http/errors';
import { playerService } from '../players/service';
import { dynamoPlayerService } from '../players/dynamodb/service';
import { getDatabase } from './index';
import { getDynamo } from './dynamodb';

export function databaseProvider() {
  const provider = process.env.RAPIDAMENTE_DATABASE_PROVIDER || 'mongodb';
  if (provider !== 'mongodb' && provider !== 'dynamodb') throw new AppError('DATABASE_CONFIGURATION_INVALID', 503);
  return provider;
}

export async function getPlayerService() {
  if (databaseProvider() === 'dynamodb') {
    const dynamo = getDynamo();
    return dynamoPlayerService(dynamo.documentClient, dynamo.playerTable);
  }
  const { db, client } = await getDatabase();
  return playerService(db, client);
}
