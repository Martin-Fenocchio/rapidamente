import { readLegacyHistory } from '../history';

/** Build the exact-match keys used by the existing first-result rules. */
export function legacyHistoryMarkers(history?: string) {
  const keys = new Set<string>();
  for (const entry of readLegacyHistory(history)) {
    keys.add(`LEGACYDATE#${entry.date}`);
    if (typeof entry.isoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.isoDate)) keys.add(`LEGACYISO#${entry.isoDate}`);
  }
  for (const key of keys) if (Buffer.byteLength(key, 'utf8') > 1024) throw new Error('LEGACY_HISTORY_DATE_TOO_LONG');
  return [...keys].sort();
}
