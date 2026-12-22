import { describe, expect, it } from 'vitest';
import hudStates from '../../../tests/fixtures/hud-states.json';
import { emptyBreachLog, logBreaches } from './breach-log.js';

/** @typedef {import('../../contracts/score.js').Breach} Breach */
/** @type {Breach[]} */
const fixture = /** @type {Breach[]} */ (/** @type {unknown} */ (hudStates.withToasts.toasts));

/**
 * @param {Partial<Breach>} over Overrides.
 * @returns {Breach} Breach.
 */
const breach = (over) => ({ ...fixture[0], ...over });

describe('breach log', () => {
  it('replaces an episode by its escalation, in place', () => {
    const first = breach({ episodeId: 'e-1', tierIndex: 0, tick: 10 });
    const other = breach({ episodeId: 'e-2', tierIndex: 0, tick: 20 });
    const worse = breach({ episodeId: 'e-1', tierIndex: 1, tick: 30, kind: 'escalated' });
    const log = logBreaches(logBreaches(emptyBreachLog(), [first, other]), [first, other, worse]);
    expect(log).toEqual([worse, other]);
  });

  it('never goes back to a milder breach that is resent after the escalation', () => {
    const first = breach({ episodeId: 'e-1', tierIndex: 0, tick: 10 });
    const worse = breach({ episodeId: 'e-1', tierIndex: 1, tick: 30, kind: 'escalated' });
    const log = logBreaches(emptyBreachLog(), [first, worse]);
    expect(logBreaches(log, [first, worse])).toBe(log);
    expect(logBreaches(log, [first])).toBe(log);
  });

  it('follows an episode to another clause at the same tier', () => {
    const scoreOnly = breach({ episodeId: 'crash-0', tierIndex: 0, tick: 10, clause: null, scoreOnly: true });
    const cited = breach({ episodeId: 'crash-0', tierIndex: 0, tick: 11, kind: 'escalated' });
    expect(logBreaches(emptyBreachLog(), [scoreOnly, cited])).toEqual([cited]);
  });

  it('keeps episodes that have left the resent window', () => {
    const all = Array.from({ length: 12 }, (_, i) => breach({ episodeId: `e-${i}`, tick: i }));
    let log = emptyBreachLog();
    for (let end = 1; end <= all.length; end += 1) log = logBreaches(log, all.slice(Math.max(0, end - 8), end));
    expect(log.map((b) => b.episodeId)).toEqual(all.map((b) => b.episodeId));
  });
});
