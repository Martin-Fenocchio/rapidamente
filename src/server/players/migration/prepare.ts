import { readLegacyHistory } from '../history';

export interface LegacyPlayerSnapshot {
  id: string;
  email?: string | null;
  points: number;
  history?: string;
  [field: string]: unknown;
}

/** Pure preparation only; it neither reads nor writes a database. */
export function prepareLegacyPlayers(source: LegacyPlayerSnapshot[], approvedPairs: ReadonlyArray<readonly [string, string]> = []) {
  const groups = new Map<string, LegacyPlayerSnapshot[]>();
  const seen = new Set<string>();
  let excluded = 0;
  for (const record of source) {
    if (!record.id || seen.has(record.id)) throw new Error('INVALID_OR_DUPLICATE_SOURCE_ID');
    seen.add(record.id);
    if (record.email != null && typeof record.email !== 'string') throw new Error('INVALID_SOURCE_EMAIL');
    const email = record.email?.trim().toLowerCase();
    if (!email) { excluded++; continue; }
    if (!Number.isSafeInteger(record.points) || record.points < 0) throw new Error('INVALID_SOURCE_POINTS');
    readLegacyHistory(record.history);
    const group = groups.get(email) ?? [];
    group.push(record);
    groups.set(email, group);
  }
  const players = [...groups.entries()].map(([email, group]) => {
    // The approved policy covers duplicate pairs only. New conflicts need review.
    if (group.length > 1 && (group.length !== 2 || !approvedPairs.some(pair => pair.includes(group[0].id) && pair.includes(group[1].id)))) throw new Error('UNREVIEWED_DUPLICATE_GROUP');
    const ordered = [...group].sort((a, b) => b.points - a.points || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const primary = ordered[0];
    const history = [...readLegacyHistory(primary.history)];
    // Match the previously reviewed rehearsal: ISO date when present, otherwise raw date.
    const dates = new Set(history.map(item => item.isoDate || item.date));
    for (const secondary of ordered.slice(1)) {
      for (const entry of readLegacyHistory(secondary.history)) {
        const key = entry.isoDate || entry.date;
        if (!dates.has(key)) { history.push(entry); dates.add(key); }
      }
    }
    return { id: primary.id, email, points: primary.points, history: JSON.stringify(history), originals: ordered };
  });
  return { players, excluded };
}
