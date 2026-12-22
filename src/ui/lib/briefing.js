/**
 * What the lesson briefing shows: the map's goal and rules, the controls the lesson needs with
 * their keys, and the time limit of a scored run.
 */

import { actionLabel } from './hud-view.js';
import { badgeFor } from './key-label.js';
import { formatClock } from './format.js';

/** @typedef {import('../../contracts/controls.js').ControlAction} ControlAction */
/** @typedef {import('../../contracts/vehicle.js').LegalClass} LegalClass */

/**
 * @typedef {object} BriefingView
 * @property {string} title Map name.
 * @property {string} goal What the player has to do; a free run has its own text.
 * @property {string[]} rules Rules the lesson practises.
 * @property {{action: ControlAction, name: string, key: string}[]} actions Controls the lesson
 *   needs on this vehicle, each with the text of its key.
 * @property {string | null} limit Time limit as a clock, or null in a run without one.
 */

/** Actions only one vehicle class has; every other action works on both. */
const ONLY_ON = Object.freeze(
  /** @type {Partial<Record<ControlAction, LegalClass>>} */ ({
    gearUp: 'car',
    gearDown: 'car',
    handbrake: 'car',
    brakeRear: 'motorbike',
    pushBack: 'motorbike',
  }),
);

/**
 * Name of an action on the vehicle: the brake is a foot brake or a front brake, and names of
 * one class drop the class they repeat.
 * @param {ControlAction} action Action.
 * @param {LegalClass} legalClass Vehicle class.
 * @param {import('../../contracts/controls.js').ControlPreset} preset Control preset of the run.
 * @returns {string} Name.
 */
function nameOn(action, legalClass, preset) {
  if (action === 'brake') {
    if (legalClass === 'car') return 'Phanh chân';
    return preset === 'simple' ? 'Phanh' : 'Phanh trước';
  }
  return actionLabel(action).replace(/ \((?:ô tô|xe máy)\)$/u, '');
}

/** Goal of a run without a route or a finish, in place of the lesson's own goal. */
const FREE_GOAL = 'Lái tự do trên bản đồ này: không có lộ trình và đích, lỗi vẫn được báo.';

/**
 * The briefing of a map for one run.
 * @param {import('../../contracts/catalog.js').MapIndexEntry | null} entry Map index entry.
 * @param {object} run The run.
 * @param {LegalClass} run.legalClass Vehicle class.
 * @param {import('../../contracts/controls.js').ControlPreset} run.preset Control preset.
 * @param {import('../../contracts/hud.js').RunMode} run.mode Run mode.
 * @returns {BriefingView | null} Briefing, or null for a map without one.
 */
export function briefingView(entry, { legalClass, preset, mode }) {
  const briefing = entry?.briefing;
  if (!entry || !briefing) return null;
  return {
    title: entry.name.vi,
    goal: mode === 'free' ? FREE_GOAL : briefing.goal.vi,
    rules: briefing.rules.map((rule) => rule.vi),
    actions: (briefing.actions ?? [])
      .filter((action) => (ONLY_ON[action] ?? legalClass) === legalClass)
      .map((action) => ({ action, name: nameOn(action, legalClass, preset), key: badgeFor(action) })),
    limit: mode === 'scored' && typeof entry.timeLimitS === 'number' ? formatClock(entry.timeLimitS) : null,
  };
}
