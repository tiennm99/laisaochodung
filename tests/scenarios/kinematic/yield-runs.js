/**
 * Staged junction contacts on tutorial 02 for the yield rules: the ego drives a scripted path at a
 * constant speed, one other vehicle drives a straight line or a path of its own so that it reaches
 * the ego at a given moment, and the contact is injected there.
 */

import { angleDiff, headingVector, pointAtDistance } from '../../../src/geometry/index.js';
import { ACTOR_LIGHTS, NO_VIOLATIONS } from '../../../src/contracts/index.js';
import { scoreScript } from '../../../scripts/rules/lib/test-support.js';
import { loadShippedMap, polyLine } from './drive.js';

/** @typedef {import('../../../src/contracts/index.js').CollisionEvent} CollisionEvent */
/** @typedef {import('../../../src/contracts/index.js').NpcViolation} NpcViolation */
/** @typedef {[number, number]} Vec2 */

const EAST = 0;
const SOUTH = -Math.PI / 2;

/**
 * The other vehicle on a straight line: its centre at the contact, heading and speed.
 * @typedef {{at: Vec2, heading: number, speed: number}} Other
 */
/**
 * The other vehicle on a path: the path, the distance along it at the contact, and its speed.
 * @typedef {{path: Vec2[], s: number, speed: number}} OtherOnPath
 */

/**
 * A staged run.
 * @typedef {object} Stage
 * @property {Vec2[]} path Ego path.
 * @property {number} contactS Distance along the path at the contact.
 * @property {number} speed Ego speed at the contact, and all the way when `contactT` is not given.
 * @property {number} [contactT] Time of the contact, for a run with its own speed script.
 * @property {'left' | 'right' | 'off'} indicators Indicator for the whole run.
 * @property {Other | OtherOnPath} other Other vehicle.
 */

/** Out of `giua` over its give-way line at a crawl, in front of a car coming south on the priority road. */
export const PULL_OUT = /** @type {Stage} */ ({
  path: polyLine([[205, 1.75], [251.75, 1.75], [251.75, -40]]),
  contactS: 42.5,
  speed: 2.9,
  indicators: 'left',
  other: { at: [248.25, -2.5], heading: SOUTH, speed: 10 },
});

/** Left from `nam` on green, a quarter circle, across a car coming south from `bac`. */
export const LEFT_ACROSS = /** @type {Stage} */ ({
  path: [
    ...polyLine([[1.75, 50], [1.75, 3]]),
    ...Array.from({ length: 20 }, (_, k) => {
      const phi = ((k + 1) * Math.PI) / 40;
      return /** @type {Vec2} */ ([-3 + 4.75 * Math.cos(phi), 3 - 4.75 * Math.sin(phi)]);
    }),
    ...polyLine([[-3, -1.75], [-60, -1.75]]).slice(1),
  ],
  contactS: 47 + (4.75 * Math.PI) / 4,
  speed: 7,
  indicators: 'left',
  other: { at: [-1.75, -4], heading: SOUTH, speed: 10 },
});

/** North along the priority road through the junction, struck by a car coming out of `giua`. */
export const PRIORITY_PASS = /** @type {Stage} */ ({
  path: polyLine([[251.75, 60], [251.75, -60]]),
  contactS: 60,
  speed: 8,
  indicators: 'off',
  other: { at: [248.5, 1.75], heading: EAST, speed: 5 },
});

/**
 * Points of a circular arc, both ends included.
 * @param {Vec2} centre Centre.
 * @param {number} radius Radius.
 * @param {number} fromDeg Angle of the first point, anticlockwise from east.
 * @param {number} toDeg Angle of the last point.
 * @returns {Vec2[]} Points.
 */
export function arc([cx, cz], radius, fromDeg, toDeg) {
  const n = 40;
  return Array.from({ length: n + 1 }, (_, k) => {
    const phi = ((fromDeg + ((toDeg - fromDeg) * k) / n) * Math.PI) / 180;
    return /** @type {Vec2} */ ([cx + radius * Math.cos(phi), cz - radius * Math.sin(phi)]);
  });
}

/**
 * Pose of the other vehicle some time after the contact (negative before it).
 * @param {Stage['other']} other Other vehicle.
 * @param {number} dt Seconds from the contact.
 * @returns {{at: Vec2, heading: number}} Centre and heading.
 */
function otherPose(other, dt) {
  if ('path' in other) {
    const { point, heading } = pointAtDistance(other.path, Math.max(0, other.s + other.speed * dt));
    return { at: point, heading };
  }
  const [hx, hz] = headingVector(other.heading);
  return { at: [other.at[0] + hx * other.speed * dt, other.at[1] + hz * other.speed * dt], heading: other.heading };
}

/**
 * How far the ego has turned at the contact from its heading at the start.
 * @param {Stage} stage Stage.
 * @returns {number} Angle in radians, positive left.
 */
export function turnedAt(stage) {
  return angleDiff(pointAtDistance(stage.path, 0).heading, pointAtDistance(stage.path, stage.contactS).heading);
}

/**
 * Runs a stage for half a second past the contact and scores it.
 * @param {Stage} stage Stage.
 * @param {object} [options] Options.
 * @param {'car-sedan' | 'scooter'} [options.vehicleId] Ego vehicle.
 * @param {boolean} [options.contact] Inject the contact (default true).
 * @param {Partial<CollisionEvent>} [options.event] Fields of the contact.
 * @param {Partial<Parameters<typeof scoreScript>[0]>} [options.script] Further script options.
 * @param {{t: number, event: import('../../../src/contracts/index.js').FrameEvent}[]} [options.events] More events, with times relative to the contact.
 * @returns {Promise<import('../../../src/contracts/index.js').ScoreReport>} Report.
 */
export async function runStage(stage, { vehicleId = 'car-sedan', contact = true, event = {}, script = {}, events = [] } = {}) {
  const hitT = Math.round((stage.contactT ?? stage.contactS / stage.speed) * 60) / 60;
  /** @type {CollisionEvent} */
  const hit = {
    type: 'collision',
    otherKind: 'car',
    otherId: 'npc-yield',
    impulse: 3000,
    egoSpeed: stage.speed,
    relSpeed: 10,
    sameLaneAhead: false,
    striker: 'other',
    otherFromBehind: false,
    otherModel: 'car',
    otherViolations: NO_VIOLATIONS,
    ...event,
  };
  const { report } = await scoreScript({
    map: loadShippedMap('tutorial-02-nga-tu'),
    vehicleId,
    path: stage.path,
    speed: stage.speed,
    controls: [{ t: 0, indicators: stage.indicators }],
    durationS: hitT + 0.5,
    route: 'off',
    extraActors: (t) => {
      const { at, heading } = otherPose(stage.other, t - hitT);
      return [{
        id: 'npc-yield',
        kind: /** @type {'car' | 'motorbike'} */ (hit.otherKind),
        model: 'car',
        variant: 0,
        pos: { x: at[0], z: at[1] },
        heading,
        speed: stage.other.speed,
        active: true,
        lengthM: 4.5,
        widthM: 1.8,
        state: 'moving',
        lights: ACTOR_LIGHTS.off,
        violations: hit.otherViolations ?? NO_VIOLATIONS,
      }];
    },
    events: [...(contact ? [{ t: hitT, event: hit }] : []), ...events.map((e) => ({ ...e, t: hitT + e.t }))],
    ...script,
  });
  return report;
}
