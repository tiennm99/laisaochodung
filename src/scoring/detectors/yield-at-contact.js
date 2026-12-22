/**
 * `yield-at-contact`: the ego is in a junction and has a contact with a vehicle it had to give way
 * to. Only a contact is judged: a near miss or a tight gap gives nothing.
 *
 * Mode `priority`: the ego came from a road that gives way there (`givesWayAt`), or over a STOP or
 * give-way line, and the other vehicle came to the junction on one of its priority roads and
 * travels within `axisMaxDeg` of the axis of one of them, either way.
 * Mode `turn`: the ego has turned at least `minTurnDeg` left of its entry heading, and the other
 * vehicle came to the junction from the opposite side and travels within `oppositeMaxDeg` of
 * opposite to that entry heading.
 *
 * In both modes the state follows the vehicles around the ego to know the lane each came from: one
 * that only turned into the priority or oncoming direction inside the junction is not judged, nor
 * is one whose lane was never seen.
 *
 * The scorer runs this detector before it decides fault in the step's contacts, so the episode it
 * opens is the contributing cause of the same contact. It must therefore stay quiet on every
 * contact that is not the player's failure to yield:
 * - the other vehicle is behind the ego, carries an excusing violation of the collision policy, or
 *   stands still (slower than `contactMinEgoSpeed`, or a wreck): a standing vehicle is an obstacle;
 * - the ego runs into the back of a vehicle going its own way: that is a following distance;
 * - the ego itself was below `contactMinEgoSpeed`: such a contact is always a notice;
 * - the ego is still at the scene of an earlier contact: that one decided the fault, and this one
 *   may be its shove.
 *
 * One act gives one breach: when the rule for the approach (`stop-line-no-slow` for `priority`,
 * `stop-line-on-red` for `turn`) was breached within `crashCauseWindowS`, that breach is the cause
 * and this rule adds nothing.
 */

import { angleDiff, headingVector, leftVector } from '../../geometry/index.js';
import { distanceToPolygon, junctionById, laneById, laneHeadingAt, locate, roadById, stopLinesForLane } from '../../map-query/index.js';
import { contactFields } from '../fault.js';
import { DEG, OPTIONAL_NUMBER } from './common.js';
import { givesWayAt } from './stop-line-common.js';
import * as stopLineNoSlow from './stop-line-no-slow.js';
import * as stopLineOnRed from './stop-line-on-red.js';

/** @typedef {import('../context.js').StepContext} StepContext */
/** @typedef {import('../context.js').NearActor} NearActor */
/** @typedef {import('../context.js').JunctionPass} JunctionPass */
/** @typedef {import('./common.js').Detector} Detector */
/** @typedef {import('../../contracts/index.js').CollisionEvent} CollisionEvent */
/**
 * Where a vehicle near the ego came from.
 * @typedef {object} Origin
 * @property {string | null} laneId Last lane it was on outside the junctions.
 * @property {string | null} junctionId Junction it is in, or null.
 * @property {{junctionId: string, laneId: string | null} | null} entry Last junction it entered and
 *   the lane it entered from; the lane is null when it was first seen inside.
 */
/**
 * @typedef {object} State
 * @property {boolean} atScene The step before was at the scene of a contact.
 * @property {unknown} approach State of the approach rule's detector.
 * @property {number | null} approachBreachT Last time the approach rule was breached.
 * @property {Record<string, Origin>} origins Origin of each vehicle near the ego, by id.
 */
/**
 * @typedef {object} Params
 * @property {'priority' | 'turn'} mode Mode.
 * @property {number} [axisMaxDeg] Mode `priority`: largest angle off a priority road's axis.
 * @property {number} [minTurnDeg] Mode `turn`: smallest left turn made so far.
 * @property {number} [oppositeMaxDeg] Mode `turn`: largest angle off the opposite of the entry heading.
 */

/** @type {import('./common.js').ParamSpecs} Parameters the rule's `detection.params` must give. */
export const paramSpec = Object.freeze({
  mode: { type: 'enum', values: ['priority', 'turn'] },
  axisMaxDeg: OPTIONAL_NUMBER,
  minTurnDeg: OPTIONAL_NUMBER,
  oppositeMaxDeg: OPTIONAL_NUMBER,
});

/** @type {import('./common.js').DetailSpec} One key per kind of the other vehicle. */
export const detailSpec = Object.freeze({ car: [], motorbike: [] });

/** Detector type and module of the rule that judges the approach, per mode. */
const APPROACH = Object.freeze({
  priority: { type: 'stop-line-no-slow', detector: /** @type {Detector} */ (stopLineNoSlow) },
  turn: { type: 'stop-line-on-red', detector: /** @type {Detector} */ (stopLineOnRed) },
});

/** Largest heading difference at which two vehicles go the same way, for a rear-end contact. */
const SAME_WAY_MAX = 45 * DEG;

/** Largest angle off the opposite of the ego's entry heading at which another approach faces it. */
const FACING_MAX = 45 * DEG;

/** @returns {State} Fresh state. */
export function init() {
  return { atScene: false, approach: null, approachBreachT: null, origins: {} };
}

/**
 * Origins after a step. Vehicles that left the actor list are dropped.
 * @param {Record<string, Origin>} prev Origins so far.
 * @param {StepContext} ctx Context.
 * @returns {Record<string, Origin>} Origins.
 */
function stepOrigins(prev, ctx) {
  const { map } = ctx.env;
  /** @type {Record<string, Origin>} */
  const next = {};
  for (const { pose } of ctx.actors) {
    if (pose.kind === 'pedestrian') continue;
    const { laneId, junctionId } = locate(map, pose.pos, pose.heading);
    const old = prev[pose.id] ?? { laneId: null, junctionId: null, entry: null };
    const entered = junctionId !== null && junctionId !== old.junctionId;
    next[pose.id] = {
      laneId: junctionId === null && laneId !== null ? laneId : old.laneId,
      junctionId,
      entry: entered ? { junctionId, laneId: old.laneId } : old.entry,
    };
  }
  return next;
}

/**
 * Lane a vehicle came to a junction on: the lane it entered from, or a lane that leads to the
 * junction while it has not entered yet.
 * @param {import('../../contracts/index.js').GameMap} map Map.
 * @param {string} junctionId Junction.
 * @param {Origin | undefined} origin Origin.
 * @returns {ReturnType<typeof laneById> | null} Lane with its road, null when unknown.
 */
function originLane(map, junctionId, origin) {
  if (!origin) return null;
  if (origin.junctionId === null && origin.laneId !== null) {
    const found = laneById(map, origin.laneId);
    const junction = junctionById(map, junctionId);
    if (found && junction?.roadIds.includes(found.road.id)) {
      const line = found.lane.centerline;
      if (distanceToPolygon(line[line.length - 1], junction.polygon) < distanceToPolygon(line[0], junction.polygon)) return found;
    }
  }
  if (origin.entry?.junctionId !== junctionId || origin.entry.laneId === null) return null;
  return laneById(map, origin.entry.laneId) ?? null;
}

/**
 * Whether the ego owed way to a vehicle crossing on the priority road.
 * @param {StepContext} ctx Context.
 * @param {JunctionPass} pass Junction pass.
 * @param {NearActor} other Other vehicle.
 * @param {Params} params Params.
 * @param {Record<string, Origin>} origins Origins of the vehicles near the ego.
 * @returns {boolean} Way owed.
 */
function owesPriority(ctx, pass, other, params, origins) {
  const { map } = ctx.env;
  const byLine = pass.entryLaneId !== null && stopLinesForLane(map, pass.entryLaneId).some((s) => s.control !== 'signal');
  if (!byLine && !givesWayAt(map, pass.id, pass.entryRoadId)) return false;
  const priorityRoadIds = junctionById(map, pass.id)?.priorityRoadIds ?? [];
  const from = originLane(map, pass.id, origins[other.pose.id]);
  if (!from || !priorityRoadIds.includes(from.road.id)) return false;
  const { pos, heading } = other.pose;
  const maxOff = (params.axisMaxDeg ?? 0) * DEG;
  return priorityRoadIds.some((id) =>
    (roadById(map, id)?.lanes ?? []).some((lane) => {
      const off = Math.abs(angleDiff(laneHeadingAt(map, lane.id, pos), heading));
      return Math.min(off, Math.PI - off) <= maxOff;
    }),
  );
}

/**
 * Whether the ego owed way to an oncoming vehicle while turning left.
 * @param {StepContext} ctx Context.
 * @param {JunctionPass} pass Junction pass.
 * @param {NearActor} other Other vehicle.
 * @param {Params} params Params.
 * @param {Record<string, Origin>} origins Origins of the vehicles near the ego.
 * @returns {boolean} Way owed.
 */
function owesOncoming(ctx, pass, other, params, origins) {
  if (angleDiff(pass.entryHeading, ctx.heading) < (params.minTurnDeg ?? 0) * DEG) return false;
  const { map } = ctx.env;
  const from = originLane(map, pass.id, origins[other.pose.id]);
  if (!from) return false;
  const [x, z] = from.lane.centerline[from.lane.centerline.length - 1];
  const offOpposite = (/** @type {number} */ heading) => Math.PI - Math.abs(angleDiff(pass.entryHeading, heading));
  if (offOpposite(laneHeadingAt(map, from.lane.id, { x, z })) > FACING_MAX) return false;
  return offOpposite(other.pose.heading) <= (params.oppositeMaxDeg ?? 0) * DEG;
}

/**
 * Whether the ego is right behind the other vehicle and going its way.
 * @param {StepContext} ctx Context.
 * @param {NearActor} other Other vehicle.
 * @returns {boolean} Rear-end position.
 */
function rearEnds(ctx, other) {
  const { pos, heading } = other.pose;
  if (Math.abs(angleDiff(heading, ctx.heading)) > SAME_WAY_MAX) return false;
  const dx = ctx.pos[0] - pos.x;
  const dz = ctx.pos[1] - pos.z;
  const [fx, fz] = headingVector(heading);
  const [lx, lz] = leftVector(heading);
  return dx * fx + dz * fz < -other.lengthM / 2 && Math.abs(dx * lx + dz * lz) < (ctx.env.vehicle.widthM + other.widthM) / 2;
}

/**
 * The other vehicle of a contact in which way may be owed, or null.
 * @param {StepContext} ctx Context.
 * @param {CollisionEvent} e Contact.
 * @returns {NearActor | null} Vehicle.
 */
function judgedParty(ctx, e) {
  const { bundle, vehicle } = ctx.env;
  const minSpeed = bundle.scoring.contactMinEgoSpeed;
  const c = contactFields(e);
  const excusing = bundle.collisionPolicy.excusingViolations ?? [];
  if (e.egoSpeed < minSpeed || c.otherFromBehind || c.otherViolations.some((v) => excusing.includes(v))) return null;
  const other = ctx.actors.find((a) => a.pose.id === e.otherId);
  if (!other || other.speed < minSpeed) return null;
  const behind = other.along < -vehicle.lengthM / 2 && Math.abs(other.lateral) < (vehicle.widthM + other.widthM) / 2;
  return behind || rearEnds(ctx, other) ? null : other;
}

/**
 * @param {State} state State.
 * @param {import('../../contracts/index.js').Frame} frame Frame.
 * @param {StepContext} ctx Context.
 * @param {Params} params Params.
 * @returns {import('./common.js').DetectorResult} Result.
 */
export function detect(state, frame, ctx, params) {
  const { bundle } = ctx.env;
  const { type, detector } = APPROACH[params.mode];
  const rule = bundle.rules.find((r) => r.detection.type === type);
  let { approach, approachBreachT } = state;
  if (rule) {
    const res = detector.detect(/** @type {never} */ (approach ?? detector.init()), frame, ctx, /** @type {never} */ (rule.detection.params));
    approach = res.detectorState;
    if (res.active) approachBreachT = ctx.t;
  }
  /** @type {State} */
  const detectorState = {
    atScene: ctx.postContact,
    approach,
    approachBreachT,
    origins: stepOrigins(state.origins, ctx),
  };
  const idle = { detectorState, active: false, tierInput: {} };

  const pass = ctx.junction;
  if (!pass || state.atScene || frame.events.length === 0) return idle;
  if (approachBreachT !== null && ctx.t - approachBreachT <= bundle.scoring.crashCauseWindowS + 1e-9) return idle;
  const owes = params.mode === 'priority' ? owesPriority : owesOncoming;
  for (const e of frame.events) {
    if (e.type !== 'collision' || (e.otherKind !== 'car' && e.otherKind !== 'motorbike')) continue;
    const other = judgedParty(ctx, e);
    if (other && owes(ctx, pass, other, params, detectorState.origins)) return { ...idle, active: true, detail: { key: e.otherKind } };
  }
  return idle;
}
