/**
 * `lane-arrow-turn`: the manoeuvre of a junction pass is not among the turns painted on the
 * approach lane (QCVN 41 marking 9.3). Judged when the ego leaves the junction, straight on
 * included, against the arrow nearest the junction on the lane it entered from. An arrow showing
 * `left` also permits a U-turn.
 *
 * Never judged:
 * - a lane without an arrow, or whose arrow belongs to its other end (the ego came into the
 *   junction at the lane's start, or against its travel direction);
 * - an exit the turn-signal rule does not count as a manoeuvre: backing out slowly. The manoeuvre,
 *   with its kept entry, comes from `junction-turn`, so both rules see the same one;
 * - backing out by the road the ego entered on at any speed, and an exit off every lane (cutting a
 *   corner), where the heading does not tell the manoeuvre;
 * - a manoeuvre a restriction sign bans from that lane: `banned-turn` reports that act.
 */

import { angleDiff } from '../../geometry/index.js';
import { distanceToPolygon, junctionById, laneById } from '../../map-query/index.js';
import { NUMBER } from './common.js';
import * as junctionTurn from './junction-turn.js';

/** @typedef {import('./junction-turn.js').State} State */
/** @typedef {import('../context.js').JunctionPass} JunctionPass */
/** @typedef {import('../../contracts/index.js').GameMap} GameMap */
/** @typedef {import('../../contracts/index.js').LaneArrow} LaneArrow */
/** @typedef {{turnMinDeg: number, uturnMinDeg: number, backExemptMaxMps: number}} Params */

/** @type {import('./common.js').ParamSpecs} Parameters the rule's `detection.params` must give. */
export const paramSpec = Object.freeze({ turnMinDeg: NUMBER, uturnMinDeg: NUMBER, backExemptMaxMps: NUMBER });

/** @type {import('./common.js').DetailSpec} One key per manoeuvre driven against the arrow. */
export const detailSpec = Object.freeze({ straight: [], left: [], right: [], uturn: [] });

/** @returns {State} Fresh state. */
export function init() {
  return junctionTurn.init();
}

/**
 * The arrow that governs a pass: the one nearest the junction on the entry lane, when that lane
 * leads into the junction and the ego drove along it.
 * @param {GameMap} map Map.
 * @param {string} junctionId Junction.
 * @param {string} laneId Entry lane.
 * @param {number} entryHeading Travel heading on entry.
 * @returns {LaneArrow | null} Arrow.
 */
function arrowFor(map, junctionId, laneId, entryHeading) {
  const junction = junctionById(map, junctionId);
  const line = laneById(map, laneId)?.lane.centerline;
  if (!junction || !line) return null;
  const toJunction = (/** @type {[number, number]} */ p) => distanceToPolygon(p, junction.polygon);
  if (toJunction(line[line.length - 1]) >= toJunction(line[0])) return null;
  /** @type {LaneArrow | null} */
  let best = null;
  let bestD = Infinity;
  for (const a of map.laneArrows ?? []) {
    if (a.laneId !== laneId || Math.abs(angleDiff(a.heading, entryHeading)) > Math.PI / 2) continue;
    const d = toJunction([a.pos.x, a.pos.z]);
    if (d < bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

/**
 * @param {State} state State.
 * @param {import('../../contracts/index.js').Frame} frame Frame.
 * @param {import('../context.js').StepContext} ctx Context.
 * @param {Params} params Params.
 * @returns {import('./common.js').DetectorResult} Result.
 */
export function detect(state, frame, ctx, params) {
  const { map } = ctx.env;
  const exit = ctx.junctionExit;
  // Active here means a restriction bans the manoeuvre from the entry lane.
  const turn = junctionTurn.detect(state, frame, ctx, { ...params, mode: 'restriction' });
  const manoeuvre = /** @type {ReturnType<typeof junctionTurn.manoeuvreOf> | undefined} */ (turn.tierInput.manoeuvre);
  const clean = { detectorState: turn.detectorState, active: false, tierInput: {} };
  if (!exit || manoeuvre === undefined || turn.active || !exit.exitLaneId) return clean;
  const { kept } = state;
  const resumes = kept !== null && kept.pass.id === exit.id && (kept.intoRoadId === null || kept.intoRoadId === exit.entryRoadId);
  /** @type {JunctionPass} */
  const entry = resumes ? kept.pass : exit;
  if (entry.entryLaneId === null) return clean;
  if (frame.ego.speed < 0 && laneById(map, exit.exitLaneId)?.road.id === entry.entryRoadId) return clean;
  const arrow = arrowFor(map, exit.id, entry.entryLaneId, entry.entryHeading);
  if (!arrow) return clean;
  const allowed = arrow.turns.includes(manoeuvre) || (manoeuvre === 'uturn' && arrow.turns.includes('left'));
  return { detectorState: turn.detectorState, active: !allowed, tierInput: { manoeuvre }, detail: { key: manoeuvre } };
}
