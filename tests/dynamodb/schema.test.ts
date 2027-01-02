import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { assignSlots, buildTableDefinition } from '@datar-platform/better-auth-dynamodb';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { dynamoAuthOptions } from '../../src/server/auth/config';

describe('versioned DynamoDB infrastructure', () => {
  it('matches the indexes required by the actual authentication configuration', () => {
    const template = JSON.parse(readFileSync('infrastructure/dynamodb.json', 'utf8'));
    const client = new DynamoDBClient({ region: 'us-east-1', credentials: { accessKeyId: 'test', secretAccessKey: 'test' } });
    try {
      const { indexMap } = dynamoAuthOptions(DynamoDBDocumentClient.from(client), 'unused-auth', 'unused-players', { url: 'http://localhost:3000', secret: 'x'.repeat(32) });
      const schema = buildTableDefinition('unused-auth', assignSlots(indexMap).maxSlots);
      const auth = template.Resources.Auth.Properties;
      expect(auth.AttributeDefinitions).toEqual(schema.AttributeDefinitions);
      expect(auth.KeySchema).toEqual(schema.KeySchema);
      expect(auth.GlobalSecondaryIndexes).toEqual(schema.GlobalSecondaryIndexes);
      expect(auth.TimeToLiveSpecification).toEqual({ AttributeName: '__ba_ttl', Enabled: true });
      for (const name of ['Players', 'Auth', 'Archive']) {
        expect(template.Resources[name].DeletionPolicy).toBe('Retain');
        expect(template.Resources[name].Properties.BillingMode).toBe('PAY_PER_REQUEST');
      }
    } finally { client.destroy(); }
  });
});
