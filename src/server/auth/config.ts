import "server-only";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { anonymous } from "better-auth/plugins";
import { MongoClient, Db } from "mongodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { deriveIndexMap, dynamoAdapter } from "@datar-platform/better-auth-dynamodb";
import { getAuthTables } from "better-auth/db";
import { playerService } from "../players/service";
import { dynamoPlayerService } from "../players/dynamodb/service";
import { AppError } from "../http/errors";
import { getDatabase } from "../db";
import { databaseProvider } from "../db/provider";
import { getDynamo } from "../db/dynamodb";

export interface AuthConfig { secret: string; url: string; googleClientId?: string; googleClientSecret?: string; trustedOrigins?: string[] }
export function authConfig(): AuthConfig {
  const secret = process.env.BETTER_AUTH_SECRET;
  const host = process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL;
  const url = process.env.BETTER_AUTH_URL || (host ? `https://${host}` : undefined);
  if (!secret || secret.length < 32 || !url) throw new AppError("AUTH_NOT_CONFIGURED", 503);
  const trustedOrigins = [...new Set([new URL(url).origin, ...[process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL].filter((value): value is string => Boolean(value)).map(host => `https://${host}`)])];
  return { secret, url, trustedOrigins, googleClientId: process.env.GOOGLE_CLIENT_ID, googleClientSecret: process.env.GOOGLE_CLIENT_SECRET };
}

export function createAuth(db: Db, client: MongoClient, config: AuthConfig) {
  const players = playerService(db, client);
  return betterAuth({
    appName: "RápidaMente",
    secret: config.secret,
    baseURL: config.url,
    basePath: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/auth`,
    database: mongodbAdapter(db, { client }),
    user: { modelName: "authUsers" },
    account: { modelName: "authAccounts" },
    session: { modelName: "authSessions", expiresIn: 60 * 60 * 24 * 7, cookieCache: { enabled: false } },
    verification: { modelName: "authVerifications" },
    emailAndPassword: { enabled: false },
    trustedOrigins: config.trustedOrigins ?? [new URL(config.url).origin],
    socialProviders: config.googleClientId && config.googleClientSecret ? {
      google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret },
    } : {},
    plugins: [anonymous({
      disableDeleteAnonymousUser: true,
      onLinkAccount: async ({ anonymousUser, newUser }) => {
        const identity = { id: newUser.user.id, name: newUser.user.name, email: newUser.user.email, emailVerified: newUser.user.emailVerified, isAnonymous: Boolean(newUser.user.isAnonymous) };
        if (identity.isAnonymous || !identity.emailVerified) throw new AppError("VERIFIED_IDENTITY_REQUIRED", 403);
        await players.resolve(identity);
        await players.linkGuest(anonymousUser.user.id, identity.id);
      },
    })],
  });
}

export function dynamoAuthOptions(documentClient: DynamoDBDocumentClient, authTable: string, playerTable: string, config: AuthConfig) {
  const players = dynamoPlayerService(documentClient, playerTable);
  const options = {
    appName: "RápidaMente", secret: config.secret, baseURL: config.url,
    basePath: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/auth`,
    database: dynamoAdapter({ tableName: authTable, documentClient, ttl: { defaultField: 'expiresAt' } }),
    verification: { disableCleanup: true },
    session: { expiresIn: 60 * 60 * 24 * 7, cookieCache: { enabled: false } },
    emailAndPassword: { enabled: false }, advanced: { disableOriginCheck: false },
    trustedOrigins: config.trustedOrigins ?? [new URL(config.url).origin],
    socialProviders: config.googleClientId && config.googleClientSecret ? { google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret } } : {},
    plugins: [anonymous({ disableDeleteAnonymousUser: true, onLinkAccount: async ({ anonymousUser, newUser }) => {
      const identity = { id: newUser.user.id, name: newUser.user.name, email: newUser.user.email, emailVerified: newUser.user.emailVerified, isAnonymous: Boolean(newUser.user.isAnonymous) };
      if (identity.isAnonymous || !identity.emailVerified) throw new AppError('VERIFIED_IDENTITY_REQUIRED', 403);
      await players.resolve(identity);
      await players.linkGuest(anonymousUser.user.id, identity.id);
    } })],
  };
  const indexMap = deriveIndexMap(getAuthTables(options));
  indexMap.account = [{ index: 'byProviderAccount', pk: ['providerId', 'accountId'] }, ...(indexMap.account ?? [])];
  options.database = dynamoAdapter({ tableName: authTable, documentClient, ttl: { defaultField: 'expiresAt' }, indexMap });
  return { options, indexMap };
}
export function createDynamoAuth(documentClient: DynamoDBDocumentClient, authTable: string, playerTable: string, config: AuthConfig) {
  return betterAuth(dynamoAuthOptions(documentClient, authTable, playerTable, config).options);
}

let cached: ReturnType<typeof createAuth> | ReturnType<typeof createDynamoAuth> | undefined;
let configurationKey: string | undefined;
export async function getAuth() {
  const config = authConfig();
  if (databaseProvider() === 'dynamodb') {
    const dynamo = getDynamo();
    const key = JSON.stringify({ provider: 'dynamodb', region: dynamo.region, environment: dynamo.environment, endpoint: dynamo.endpoint, roleArn: dynamo.roleArn, ...config });
    if (!cached || key !== configurationKey) {
      cached = createDynamoAuth(dynamo.documentClient, dynamo.authTable, dynamo.playerTable, config);
      configurationKey = key;
    }
    return cached;
  }
  const { db, client } = await getDatabase();
  const key = JSON.stringify({ provider: 'mongodb', database: db.databaseName, ...config });
  if (!cached || key !== configurationKey) {
    await playerService(db, client).prepareIndexes();
    cached = createAuth(db, client, config);
    configurationKey = key;
  }
  return cached;
}
