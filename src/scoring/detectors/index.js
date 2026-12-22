/**
 * Detector registry: one module per `detection.type`.
 */

import * as againstLaneDir from './against-lane-dir.js';
import * as collision from './collision.js';
import * as crosswalkOccupied from './crosswalk-occupied.js';
import * as entryCross from './entry-cross.js';
import * as footprintInPolygon from './footprint-in-polygon.js';
import * as gapAhead from './gap-ahead.js';
import * as highBeamMisuse from './high-beam-misuse.js';
import * as hornHeld from './horn-held.js';
import * as hornInWindow from './horn-in-window.js';
import * as junctionTurn from './junction-turn.js';
import * as laneArrowTurn from './lane-arrow-turn.js';
import * as laneLineCross from './lane-line-cross.js';
import * as lightsRequired from './lights-required.js';
import * as reversingInZone from './reversing-in-zone.js';
import * as speedOverLimit from './speed-over-limit.js';
import * as stopLineNoSlow from './stop-line-no-slow.js';
import * as stopLineNoStop from './stop-line-no-stop.js';
import * as stopLineOnRed from './stop-line-on-red.js';
import * as stoppedInZone from './stopped-in-zone.js';
import * as yieldAtContact from './yield-at-contact.js';

/** @typedef {import('./common.js').Detector} Detector */

/** @type {Readonly<Record<string, Detector>>} */
export const DETECTORS = Object.freeze({
  'speed-over-limit': speedOverLimit,
  'stop-line-on-red': stopLineOnRed,
  'against-lane-dir': againstLaneDir,
  'lane-line-cross': laneLineCross,
  'junction-turn': junctionTurn,
  'lane-arrow-turn': laneArrowTurn,
  'stop-line-no-stop': stopLineNoStop,
  'stop-line-no-slow': stopLineNoSlow,
  'entry-cross': entryCross,
  'lights-required': lightsRequired,
  'high-beam-misuse': highBeamMisuse,
  'horn-in-window': hornInWindow,
  'horn-held': hornHeld,
  'stopped-in-zone': stoppedInZone,
  'reversing-in-zone': reversingInZone,
  'footprint-in-polygon': footprintInPolygon,
  'crosswalk-occupied': crosswalkOccupied,
  'gap-ahead': gapAhead,
  'yield-at-contact': yieldAtContact,
  collision,
});

/** Known detector types. */
export const DETECTOR_TYPES = Object.freeze(Object.keys(DETECTORS));
