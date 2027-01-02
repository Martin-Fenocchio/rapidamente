import { describe, expect, it } from 'vitest';
import { BSON, ObjectId } from 'mongodb';
import { buildImportPlan, canonicalOriginal, originalDigest, type SourceRecord } from './import-plan';
import { restoreArchive } from './archive';

describe('staging import plan', () => {
  const one: SourceRecord = { _id: new ObjectId('000000000000000000000001'), name: 'One', email: 'PLAYER@example.test', points: 10, history: JSON.stringify([{ date: '1/1/2020', pointsOfDay: 6, extra: 'raw' }]) };
  const two: SourceRecord = { _id: new ObjectId('000000000000000000000002'), name: 'Two', email: 'player@example.test', points: 7, history: JSON.stringify([{ date: '1/2/2020', pointsOfDay: 2 }]) };
  const guest: SourceRecord = { _id: new ObjectId('000000000000000000000003'), name: 'Guest', points: 100 };
  const approvals = [{ ids: [one._id.toHexString(), two._id.toHexString()] as const, originalHashes: [originalDigest(one), originalDigest(two)] as const }];
  it('plans approved email-linked players and exact archives while excluding guests', () => {
    const plan = buildImportPlan([one, guest, two], approvals);
    expect(plan.summary).toMatchObject({ sourceRecords: 3, excluded: 1, emailRecords: 2, accounts: 1, duplicatePairs: 1 });
    expect(plan.players.find(item => item.sk === 'PROFILE')).toMatchObject({ name: 'One', points: 10, email: 'player@example.test', revision: 0 });
    expect(plan.players.filter(item => item.sk.startsWith('HISTORY#'))).toHaveLength(2);
    expect(plan.players.some(item => item.sk === 'LEGACYDATE#1/2/2020')).toBe(true);
    expect(plan.players.some(item => item.pk.includes(guest._id.toHexString()))).toBe(false);
    expect(plan.archive.some(item => item.pk.includes(guest._id.toHexString()))).toBe(false);
    for (const record of [one, two]) {
      const entries = plan.archive.filter(item => item.pk === `ORIGINAL#${record._id.toHexString()}`);
      const meta = entries.find(item => item.sk === 'META')!;
      const chunks = entries.filter(item => item.sk.startsWith('CHUNK#')).map(item => item.data as Buffer);
      const serialized = restoreArchive({ sha256: meta.sha256 as string, byteLength: meta.byteLength as number, chunks });
      expect(serialized).toBe(canonicalOriginal(record));
      expect(BSON.EJSON.parse(serialized)._id.toHexString()).toBe(record._id.toHexString());
    }
  });
  it('refuses changed originals, unreviewed duplicate groups, and malformed records', () => {
    expect(() => buildImportPlan([{ ...one, points: 11 }, two], approvals)).toThrow('APPROVED_SOURCE_CHANGED');
    expect(() => buildImportPlan([one, two], [])).toThrow('UNREVIEWED_DUPLICATE_GROUP');
    expect(() => buildImportPlan([{ ...guest, email: 42 }], [])).toThrow('INVALID_SOURCE_EMAIL');
  });
});
