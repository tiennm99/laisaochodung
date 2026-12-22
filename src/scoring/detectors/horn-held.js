/**
 * `horn-held`: the horn has sounded without a break for `holdS`. For the decree groups in
 * `builtUpDecreeGroups` it counts only while the ego is in a built-up zone.
 *
 * Once a `horn-in-window` rule has covered some instant of a hold, the hold is not reported a second
 * time, not even after it leaves the window or the built-up zone: that rule fired on the first such
 * instant, and an emitted breach cannot be taken back. A hold reported before the window opens goes on as the one breach.
 */

import { DECREE_GROUPS } from '../../contracts/vehicle.js';
import { heldFor, holdSince, inClockWindow, NUMBER } from './common.js';

/**
 * @typedef {object} State
 * @property {number | null} since Start of the hold.
 * @property {boolean} reported This hold is already a breach.
 * @property {boolean} covered A clock-window horn rule has reported this hold.
 */
/** @typedef {{holdS: number, builtUpDecreeGroups: ('D6' | 'D7')[]}} Params */

/** @type {import('./common.js').ParamSpecs} Parameters the rule's `detection.params` must give. */
export const paramSpec = Object.freeze({ holdS: NUMBER, builtUpDecreeGroups: { type: 'enum-list', values: DECREE_GROUPS } });

/** @type {import('./common.js').DetailSpec} */
export const detailSpec = Object.freeze({ held: ['holdS'] });

/** @returns {State} Fresh state. */
export function init() {
  return { since: null, reported: false, covered: false };
}

/**
 * Whether a clock-window horn rule of the bundle reports a horn sounded now.
 * @param {import('../../contracts/index.js').Frame} frame Frame.
 * @param {import('../context.js').StepContext} ctx Context.
 * @returns {boolean} Covered.
 */
function coveredByWindowRule(frame, ctx) {
  const { bundle, vehicle } = ctx.env;
  if (!ctx.builtUp) return false;
  return bundle.rules.some((r) => {
    if (r.detection.type !== 'horn-in-window' || !(/** @type {string[]} */ (r.vehicleClasses).includes(vehicle.legalClass))) return false;
    const { fromMin, toMin } = r.detection.params;
    return inClockWindow(frame.env.clockMin, Number(fromMin), Number(toMin));
  });
}

/**
 * @param {State} state State.
 * @param {import('../../contracts/index.js').Frame} frame Frame.
 * @param {import('../context.js').StepContext} ctx Context.
 * @param {Params} params Params.
 * @returns {import('./common.js').DetectorResult} Result.
 */
export function detect(state, frame, ctx, params) {
  const since = holdSince(state.since, frame.ego.horn, ctx.t);
  const inPlace = ctx.builtUp || !params.builtUpDecreeGroups.includes(ctx.env.group);
  const covered = since !== null && (state.covered || coveredByWindowRule(frame, ctx));
  const active = heldFor(since, ctx.t, params.holdS) && inPlace && (state.reported || !covered);
  return {
    detectorState: { since, reported: active, covered },
    active,
    tierInput: {},
    detail: { key: 'held', values: { holdS: params.holdS } },
  };
}
