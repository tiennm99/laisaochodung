/**
 * The breaches of the current run, kept on the UI side for the pause panel. A HUD state resends
 * only the last few breaches, and a toast leaves after some seconds, so this log collects them as
 * they arrive: one entry per episode, at its worst tier, as the final report counts them.
 */

/** @typedef {import('../../contracts/score.js').Breach} Breach */

/** @typedef {readonly Breach[]} BreachLog One breach per episode, in the order the episodes opened. */

/** @type {BreachLog} */
const EMPTY = Object.freeze([]);

/**
 * An empty log.
 * @returns {BreachLog} Log.
 */
export function emptyBreachLog() {
  return EMPTY;
}

/**
 * Whether a breach replaces the kept one of its episode: a worse tier, or a later breach of the
 * same tier (a crash can move to another clause without changing tier).
 * @param {Breach} next Breach.
 * @param {Breach} kept Kept breach.
 * @returns {boolean} Replaces it.
 */
const supersedes = (next, kept) => next.tierIndex > kept.tierIndex || (next.tierIndex === kept.tierIndex && next.tick > kept.tick);

/**
 * Adds the breaches of a HUD state; resent ones change nothing.
 * @param {BreachLog} log Current log.
 * @param {readonly Breach[]} breaches Breaches, newest last.
 * @returns {BreachLog} Next log; the same object when nothing changed.
 */
export function logBreaches(log, breaches) {
  let next = log;
  for (const breach of breaches) {
    const at = next.findIndex((b) => b.episodeId === breach.episodeId);
    if (at < 0) next = [...next, breach];
    else if (supersedes(breach, next[at])) next = next.map((b, i) => (i === at ? breach : b));
  }
  return next;
}
