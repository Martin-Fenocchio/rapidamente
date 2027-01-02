import { describe, expect, it } from 'vitest';
import { prepareLegacyPlayers } from './prepare';

describe('legacy player migration preparation', () => {
  it('merges a duplicate pair conservatively, retains originals, and excludes email-less players', () => {
    const first = { id: 'b', email: ' PLAYER@Example.test ', points: 11, history: JSON.stringify([{ date: '1/2/2020', pointsOfDay: 7, extra: 'preserve' }]) };
    const second = { id: 'a', email: 'player@example.test', points: 8, history: JSON.stringify([{ date: '1/2/2020', pointsOfDay: 5 }, { date: '1/3/2020', pointsOfDay: 2 }]) };
    const result = prepareLegacyPlayers([second, { id: 'guest', points: 99 }, first], [['a', 'b']]);
    expect(result.excluded).toBe(1);
    expect(result.players).toHaveLength(1);
    const player = result.players[0];
    expect({ id: player.id, email: player.email, points: player.points }).toEqual({ id: 'b', email: 'player@example.test', points: 11 });
    expect(JSON.parse(player.history)).toEqual([{ date: '1/2/2020', pointsOfDay: 7, extra: 'preserve' }, { date: '1/3/2020', pointsOfDay: 2 }]);
    expect(player.originals).toEqual([first, second]);
  });
  it('uses a deterministic ID tie-breaker', () => {
    const result = prepareLegacyPlayers([{ id: 'b', email: 'a@example.test', points: 1 }, { id: 'a', email: 'A@example.test', points: 1 }], [['a', 'b']]);
    expect(result.players[0].id).toBe('a');
  });
  it('stops on malformed histories, duplicate IDs, and unreviewed groups', () => {
    expect(() => prepareLegacyPlayers([{ id: 'a', email: 'a@example.test', points: 1, history: 'invalid' }])).toThrow();
    expect(() => prepareLegacyPlayers([{ id: 'a', points: 1 }, { id: 'a', points: 1 }])).toThrow('INVALID_OR_DUPLICATE_SOURCE_ID');
    expect(() => prepareLegacyPlayers([{ id: 'a', email: 'a@example.test', points: 1 }, { id: 'b', email: 'a@example.test', points: 1 }])).toThrow('UNREVIEWED_DUPLICATE_GROUP');
    expect(() => prepareLegacyPlayers(['a', 'b', 'c'].map(id => ({ id, email: 'a@example.test', points: 1 })))).toThrow('UNREVIEWED_DUPLICATE_GROUP');
  });
});
