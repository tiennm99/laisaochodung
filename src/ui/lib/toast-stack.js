/**
 * Breach-toast stack as a pure reducer with injected time. HUD states may resend the same
 * breaches on every update, so each (episode, tier, clause) is shown once; an escalation of an open
 * episode, or a change of the clause it cites at the same tier, updates its toast in place and
 * restarts its timer. Toasts age on a play clock that stands still while the run is paused, so a
 * paused player can read them in peace.
 */

/** @typedef {import('../../contracts/score.js').Breach} Breach */

/** Most toasts on screen at once. */
export const MAX_TOASTS = 3;
/** How long a toast stays, in milliseconds. */
export const TOAST_MS = 6000;

/**
 * @typedef {object} Toast
 * @property {string} episodeId Episode id; the toast key.
 * @property {Breach} breach Latest (worst) breach of the episode.
 * @property {number} shownAt Play time the toast was opened or last escalated, in ms.
 */

/**
 * @typedef {object} ToastStack
 * @property {Toast[]} items Visible toasts, oldest first.
 * @property {Record<string, true>} seen `episodeId#tierIndex#clauseId` keys already shown
 *   (`score-only` in place of the clause id when there is none).
 */

/**
 * An empty stack.
 * @returns {ToastStack} Stack.
 */
export function emptyToastStack() {
  return { items: [], seen: {} };
}

/**
 * Adds breaches not shown before.
 * @param {ToastStack} stack Current stack.
 * @param {Breach[]} breaches Breaches from the HUD state, newest last.
 * @param {number} now Play time in ms (`playTime`).
 * @returns {ToastStack} Next stack (the input is not modified).
 */
export function ingestBreaches(stack, breaches, now) {
  let items = stack.items;
  let seen = stack.seen;
  for (const breach of breaches) {
    const key = `${breach.episodeId}#${breach.tierIndex}#${breach.clause?.id ?? 'score-only'}`;
    if (seen[key]) continue;
    seen = { ...seen, [key]: true };
    const open = items.findIndex((toast) => toast.episodeId === breach.episodeId);
    const toast = { episodeId: breach.episodeId, breach, shownAt: now };
    if (open >= 0) {
      items = items.map((item, i) => (i === open ? toast : item));
    } else {
      items = [...items, toast].slice(-MAX_TOASTS);
    }
  }
  return items === stack.items && seen === stack.seen ? stack : { items, seen };
}

/**
 * Drops toasts older than `TOAST_MS`.
 * @param {ToastStack} stack Current stack.
 * @param {number} now Play time in ms (`playTime`).
 * @returns {ToastStack} Next stack; the same object when nothing expired.
 */
export function pruneToasts(stack, now) {
  const items = stack.items.filter((toast) => now - toast.shownAt < TOAST_MS);
  return items.length === stack.items.length ? stack : { items, seen: stack.seen };
}

/**
 * Removes one toast early (the player closed it).
 * @param {ToastStack} stack Current stack.
 * @param {string} episodeId Episode to close.
 * @returns {ToastStack} Next stack.
 */
export function dismissToast(stack, episodeId) {
  return { items: stack.items.filter((t) => t.episodeId !== episodeId), seen: stack.seen };
}

/**
 * A clock that stops while the run is paused.
 * @typedef {object} PlayClock
 * @property {number} pausedMs Time spent in finished pauses, in ms.
 * @property {number | null} pausedAt Start of the current pause, or null while the run is not paused.
 */

/**
 * A play clock that is not paused.
 * @returns {PlayClock} Clock.
 */
export function newPlayClock() {
  return { pausedMs: 0, pausedAt: null };
}

/**
 * Stops the clock at the start of a pause and starts it again at the end.
 * @param {PlayClock} clock Current clock.
 * @param {boolean} paused The run is paused.
 * @param {number} now Wall time in ms.
 * @returns {PlayClock} Next clock; the same object when the pause state did not change.
 */
export function followPause(clock, paused, now) {
  if (paused === (clock.pausedAt !== null)) return clock;
  if (clock.pausedAt === null) return { pausedMs: clock.pausedMs, pausedAt: now };
  return { pausedMs: clock.pausedMs + now - clock.pausedAt, pausedAt: null };
}

/**
 * Play time: wall time less every pause so far.
 * @param {PlayClock} clock Clock.
 * @param {number} now Wall time in ms.
 * @returns {number} Play time in ms.
 */
export function playTime(clock, now) {
  return (clock.pausedAt ?? now) - clock.pausedMs;
}
