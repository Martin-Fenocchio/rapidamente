import { describe, expect, it } from 'vitest';
import { legacyHistoryMarkers } from './history-markers';

describe('legacy history markers', () => {
  it('preserves raw date matching and indexes applicable ISO dates without duplicates', () => {
    const history = JSON.stringify([
      { date: '1/2/2020', isoDate: '2020-01-02', extra: 'preserved elsewhere' },
      { date: '1/2/2020', isoDate: '2020-01-02' },
      { date: '02/01/2020', isoDate: 'ambiguous' },
    ]);
    expect(legacyHistoryMarkers(history)).toEqual(['LEGACYDATE#02/01/2020', 'LEGACYDATE#1/2/2020', 'LEGACYISO#2020-01-02']);
  });
  it('rejects malformed histories and oversized DynamoDB keys', () => {
    expect(() => legacyHistoryMarkers('invalid')).toThrow();
    expect(() => legacyHistoryMarkers(JSON.stringify([{ date: 'x'.repeat(1024) }]))).toThrow('LEGACY_HISTORY_DATE_TOO_LONG');
  });
});
