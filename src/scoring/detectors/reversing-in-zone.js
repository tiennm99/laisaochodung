/**
 * `reversing-in-zone`: the ego has travelled backwards for `minReverseM` without a break while its
 * body centre is where reversing is banned, by precedence: in a junction, on a crosswalk, on a
 * one-way road, or in a `no-stopping` zone bound to its lane. Stopping, driving forward or leaving
 * the banned places starts the distance over, so a short correction is clean.
 *
 * Backing after a contact is never judged until the ego has driven off (`ctx.postContact`): the
 * vehicles may have to be separated.
 */

import { crosswalksAt, roadById } from '../../map-query/index.js';
import { NUMBER } from './common.js';

/**
 * @typedef {object} State
 * @property {number | null} fromOdo Odometer where the current stretch of backing began.
 */
/** @typedef {{minReverseM: number}} Params */
/** @typedef {'junction' | 'crosswalk' | 'oneway' | 'no-stopping'} Place */

/** @type {import('./common.js').ParamSpecs} Parameters the rule's `detection.params` must give. */
export const paramSpec = Object.freeze({ minReverseM: NUMBER });

/** @type {import('./common.js').DetailSpec} One key per place. */
export const detailSpec = Object.freeze({
  junction: ['minReverseM'],
  crosswalk: ['minReverseM'],
  oneway: ['minReverseM'],
  'no-stopping': ['minReverseM'],
});

/** @returns {State} Fresh state. */
export function init() {
  return { fromOdo: null };
}

/**
 * Place under the body centre where reversing is banned, or null.
 * @param {import('../context.js').StepContext} ctx Context.
 * @returns {Place | null} Place.
 */
function placeOf(ctx) {
  const { map } = ctx.env;
  if (ctx.loc.junctionId) return 'junction';
  if (crosswalksAt(map, ctx.pos).length > 0) return 'crosswalk';
  if (ctx.loc.roadId && roadById(map, ctx.loc.roadId)?.oneway) return 'oneway';
  if (ctx.loc.laneId && ctx.zones.some((z) => z.type === 'no-stopping')) return 'no-stopping';
  return null;
}

/**
 * @param {State} state State.
 * @param {import('../../contracts/index.js').Frame} frame Frame.
 * @param {import('../context.js').StepContext} ctx Context.
 * @param {Params} params Params.
 * @returns {import('./common.js').DetectorResult} Result.
 */
export function detect(state, frame, ctx, params) {
  const place = frame.ego.speed < 0 && !ctx.postContact ? placeOf(ctx) : null;
  if (place === null) return { detectorState: { fromOdo: null }, active: false, tierInput: {} };
  const fromOdo = state.fromOdo ?? ctx.odo;
  return {
    detectorState: { fromOdo },
    active: ctx.odo - fromOdo >= params.minReverseM - 1e-9,
    tierInput: { place },
    detail: { key: place, values: { minReverseM: params.minReverseM } },
  };
}
