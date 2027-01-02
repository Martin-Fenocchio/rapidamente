import 'server-only';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';
import { AppError } from '../http/errors';

export function dynamoConfig() {
  const environment = process.env.RAPIDAMENTE_DYNAMODB_ENVIRONMENT;
  const region = process.env.RAPIDAMENTE_DYNAMODB_REGION;
  const roleArn = process.env.AWS_ROLE_ARN;
  const endpoint = process.env.RAPIDAMENTE_DYNAMODB_LOCAL_ENDPOINT;
  if (!environment || !['local', 'staging', 'production'].includes(environment) || !region || !/^[a-z0-9-]+$/.test(region)) throw new AppError('DATABASE_NOT_CONFIGURED', 503);
  if (process.env.VERCEL && (environment === 'local' || endpoint || !roleArn)) throw new AppError('DATABASE_CONFIGURATION_INVALID', 503);
  if (process.env.VERCEL && ((process.env.VERCEL_ENV === 'production' && environment !== 'production') || (process.env.VERCEL_ENV === 'preview' && environment !== 'staging') || !['production', 'preview'].includes(process.env.VERCEL_ENV || ''))) throw new AppError('DATABASE_CONFIGURATION_INVALID', 503);
  if (!process.env.VERCEL && environment === 'production' && process.env.RAPIDAMENTE_ALLOW_PRODUCTION_DATABASE !== '1') throw new AppError('DATABASE_CONFIGURATION_INVALID', 503);
  if (endpoint) {
    let url: URL;
    try { url = new URL(endpoint); } catch { throw new AppError('DATABASE_CONFIGURATION_INVALID', 503); }
    if (environment !== 'local' || url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new AppError('DATABASE_CONFIGURATION_INVALID', 503);
  } else if (environment === 'local') throw new AppError('DATABASE_NOT_CONFIGURED', 503);
  return { environment, region, endpoint, roleArn, playerTable: `rapidamente-${environment}-players`, authTable: `rapidamente-${environment}-auth` };
}

let cached: { key: string; client: DynamoDBClient; documentClient: DynamoDBDocumentClient } | undefined;
export function getDynamo() {
  const config = dynamoConfig();
  const key = JSON.stringify(config);
  if (!cached || cached.key !== key) {
    cached?.client.destroy();
    const credentials = config.endpoint ? { accessKeyId: 'localtest', secretAccessKey: 'localtest' } : process.env.VERCEL ? awsCredentialsProvider({ roleArn: config.roleArn! }) : undefined;
    const client = new DynamoDBClient({ region: config.region, ...(config.endpoint ? { endpoint: config.endpoint } : {}), ...(credentials ? { credentials } : {}) });
    cached = { key, client, documentClient: DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } }) };
  }
  return { ...cached, ...config };
}
