import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dynamoConfig } from '../../src/server/db/dynamodb';
import { databaseProvider } from '../../src/server/db/provider';

beforeEach(() => {
  for (const key of ['VERCEL', 'VERCEL_ENV', 'AWS_ROLE_ARN', 'RAPIDAMENTE_DATABASE_PROVIDER', 'RAPIDAMENTE_DYNAMODB_ENVIRONMENT', 'RAPIDAMENTE_DYNAMODB_REGION', 'RAPIDAMENTE_DYNAMODB_LOCAL_ENDPOINT', 'RAPIDAMENTE_ALLOW_PRODUCTION_DATABASE']) vi.stubEnv(key, '');
});
afterEach(() => vi.unstubAllEnvs());
describe('DynamoDB configuration isolation', () => {
  it('defaults to MongoDB and rejects unknown providers', () => {
    expect(databaseProvider()).toBe('mongodb');
    vi.stubEnv('RAPIDAMENTE_DATABASE_PROVIDER', 'typo');
    expect(() => databaseProvider()).toThrow('DATABASE_CONFIGURATION_INVALID');
  });
  it('requires an explicit local endpoint and rejects remote or credential-bearing endpoints', () => {
    vi.stubEnv('RAPIDAMENTE_DYNAMODB_ENVIRONMENT', 'local');
    vi.stubEnv('RAPIDAMENTE_DYNAMODB_REGION', 'us-east-1');
    expect(() => dynamoConfig()).toThrow();
    for (const endpoint of ['https://example.com', 'http://user:pass@localhost:8000', 'http://example.com:8000']) {
      vi.stubEnv('RAPIDAMENTE_DYNAMODB_LOCAL_ENDPOINT', endpoint);
      expect(() => dynamoConfig()).toThrow();
    }
    vi.stubEnv('RAPIDAMENTE_DYNAMODB_LOCAL_ENDPOINT', 'http://127.0.0.1:8000');
    expect(dynamoConfig()).toMatchObject({ playerTable: 'rapidamente-local-players', authTable: 'rapidamente-local-auth' });
  });
  it('requires production opt-in locally and a matching environment plus role on Vercel', () => {
    vi.stubEnv('RAPIDAMENTE_DYNAMODB_ENVIRONMENT', 'production');
    vi.stubEnv('RAPIDAMENTE_DYNAMODB_REGION', 'sa-east-1');
    expect(() => dynamoConfig()).toThrow();
    vi.stubEnv('RAPIDAMENTE_ALLOW_PRODUCTION_DATABASE', '1');
    expect(dynamoConfig().environment).toBe('production');
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('AWS_ROLE_ARN', 'arn:aws:iam::123456789012:role/test');
    expect(() => dynamoConfig()).toThrow();
    vi.stubEnv('RAPIDAMENTE_DYNAMODB_ENVIRONMENT', 'staging');
    expect(dynamoConfig().environment).toBe('staging');
    vi.stubEnv('AWS_ROLE_ARN', '');
    expect(() => dynamoConfig()).toThrow();
  });
});
