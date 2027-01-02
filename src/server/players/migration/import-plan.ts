import { createHash } from 'node:crypto';
import { BSON, ObjectId } from 'mongodb';
import { splitArchive } from './archive';
import { legacyHistoryMarkers } from './history-markers';
import { prepareLegacyPlayers, type LegacyPlayerSnapshot } from './prepare';

export type SourceRecord = Record<string, unknown> & { _id: ObjectId };
export type ApprovedPair = { ids: readonly [string, string]; originalHashes: readonly [string, string] };
export type ImportItem = Record<string, unknown> & { pk: string; sk: string };

export function canonicalOriginal(record: SourceRecord) { return BSON.EJSON.stringify(record, { relaxed: false }); }
export function originalDigest(record: SourceRecord) { return createHash('sha256').update(canonicalOriginal(record)).digest('hex'); }

/** Build an in-memory plan only. The caller must not log the returned data. */
export function buildImportPlan(records: SourceRecord[], approvals: ApprovedPair[]) {
  for (const record of records) if (record.email != null && typeof record.email !== 'string') throw new Error('INVALID_SOURCE_EMAIL');
  const linked = records.filter(record => typeof record.email === 'string' && record.email.trim() !== '');
  const rawById = new Map<string, SourceRecord>();
  const snapshots: LegacyPlayerSnapshot[] = linked.map(record => {
    if (!(record._id instanceof ObjectId) || typeof record.name !== 'string' || !record.name || typeof record.points !== 'number' || (record.history != null && typeof record.history !== 'string')) throw new Error('INVALID_SOURCE_RECORD');
    const id = record._id.toHexString();
    if (rawById.has(id)) throw new Error('DUPLICATE_SOURCE_ID');
    rawById.set(id, record);
    return { ...record, id, name: record.name, points: record.points, email: record.email as string, history: (record.history as string | null | undefined) ?? undefined };
  });
  for (const approval of approvals) {
    if (approval.ids[0] === approval.ids[1]) throw new Error('INVALID_APPROVAL');
    for (let i = 0; i < 2; i++) {
      const original = rawById.get(approval.ids[i]);
      if (!original || originalDigest(original) !== approval.originalHashes[i]) throw new Error('APPROVED_SOURCE_CHANGED');
    }
  }
  const prepared = prepareLegacyPlayers(snapshots, approvals.map(value => value.ids));
  const usedPairs = prepared.players.filter(player => player.originals.length === 2);
  if (usedPairs.length !== approvals.length || usedPairs.some(player => !approvals.some(pair => pair.ids.every(id => player.originals.some(original => original.id === id))))) throw new Error('APPROVAL_GROUP_MISMATCH');
  const players: ImportItem[] = [];
  const archive: ImportItem[] = [];
  for (const player of prepared.players) {
    const original = rawById.get(player.id)!;
    const pk = `PLAYER#${player.id}`;
    const emailPk = `EMAIL#${player.email}`;
    if (Buffer.byteLength(emailPk, 'utf8') > 2048) throw new Error('EMAIL_KEY_TOO_LONG');
    players.push({ pk, sk: 'PROFILE', name: original.name, points: player.points, email: player.email, revision: 0 });
    players.push({ pk: emailPk, sk: 'MAP', playerId: player.id });
    const history: unknown[] = JSON.parse(player.history);
    for (const [index, entry] of history.entries()) {
      const entryJson = JSON.stringify(entry);
      if (Buffer.byteLength(entryJson, 'utf8') > 300 * 1024) throw new Error('HISTORY_ENTRY_TOO_LARGE');
      players.push({ pk, sk: `HISTORY#${String(index).padStart(10, '0')}`, entryJson });
    }
    for (const sk of legacyHistoryMarkers(player.history)) players.push({ pk, sk });
    for (const source of player.originals) {
      const serialized = canonicalOriginal(rawById.get(source.id)!);
      const chunks = splitArchive(serialized);
      const archivePk = `ORIGINAL#${source.id}`;
      archive.push({ pk: archivePk, sk: 'META', sha256: chunks.sha256, byteLength: chunks.byteLength, chunkCount: chunks.chunks.length });
      chunks.chunks.forEach((data, index) => archive.push({ pk: archivePk, sk: `CHUNK#${String(index).padStart(10, '0')}`, data }));
    }
  }
  return { players, archive, summary: { sourceRecords: records.length, excluded: records.length - linked.length, emailRecords: linked.length, accounts: prepared.players.length, duplicatePairs: usedPairs.length, playerItems: players.length, archiveItems: archive.length } };
}
