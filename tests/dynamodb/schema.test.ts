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
  it('restricts Vercel trust and table access without exposing the migration archive', () => {
    const template = JSON.parse(readFileSync('infrastructure/vercel-role.json', 'utf8'));
    const role = template.Resources.ApplicationRole.Properties;
    const trust = role.AssumeRolePolicyDocument['Fn::Sub'][0] as string;
    const statements = role.Policies[0].PolicyDocument.Statement;
    expect(trust).toContain('StringEquals');
    expect(trust).toContain('owner:${VercelTeamSlug}:project:${VercelProjectName}:environment:${TargetEnvironment}');
    expect(trust).toContain('https://vercel.com/${VercelTeamSlug}');
    expect(trust).not.toContain('StringLike');
    expect(JSON.stringify(statements)).not.toContain('archive');
    expect(statements.flatMap((statement: { Action: string[] }) => statement.Action)).toContain('dynamodb:ConditionCheckItem');
    expect(statements.flatMap((statement: { Action: string[] }) => statement.Action)).not.toContain('dynamodb:*');
    expect(statements[1].Resource['Fn::Sub']).toContain('rapidamente-${Environment}-players');
  });
  it('keeps the team-scoped OIDC provider when its stack is deleted', () => {
    const template = JSON.parse(readFileSync('infrastructure/vercel-oidc.json', 'utf8'));
    const provider = template.Resources.VercelProvider;
    expect(provider.DeletionPolicy).toBe('Retain');
    expect(provider.Properties.Url['Fn::Sub']).toBe('https://oidc.vercel.com/${VercelTeamSlug}');
    expect(provider.Properties.ClientIdList[0]['Fn::Sub']).toBe('https://vercel.com/${VercelTeamSlug}');
  });
});
