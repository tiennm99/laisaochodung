/**
 * Lesson briefing of a tutorial source: what the lesson teaches, shown by the UI before the run.
 * It belongs to one lesson, so a map that reuses a `layout` never inherits the layout's briefing.
 */

import { KEY_BINDINGS } from '../../../src/contracts/controls.js';

/** @typedef {import('../../../src/contracts/catalog.js').MapBriefing} MapBriefing */
/** @typedef {import('../../../src/contracts/controls.js').ControlAction} ControlAction */
/** @typedef {import('../../../src/contracts/vehicle.js').LocalText} LocalText */

/** Most rule lines a briefing may have. */
export const MAX_BRIEFING_RULES = 4;

const KEYS = Object.freeze(['goal', 'rules', 'actions']);

/** Every control action; the key table has one row per action. */
const ACTIONS = Object.freeze(KEY_BINDINGS.map((b) => b.action));

/**
 * @param {unknown} v Value.
 * @returns {v is Record<string, unknown>} Whether it is a mapping.
 */
function isMapping(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * @param {unknown} v Value.
 * @param {string} where Field.
 * @returns {LocalText} Text.
 */
function text(v, where) {
  if (!isMapping(v)) throw new Error(`${where}: expected a text like { vi: "…" }`);
  /** @type {Partial<LocalText>} */
  const out = {};
  for (const lang of /** @type {const} */ (['vi', 'en'])) {
    const s = v[lang];
    if (s === undefined && lang === 'en') continue;
    if (typeof s !== 'string' || s.trim() === '') throw new Error(`${where}.${lang}: expected a non-empty string`);
    out[lang] = s;
  }
  return /** @type {LocalText} */ (out);
}

/**
 * Validates the `briefing` key of a map source.
 * @param {unknown} v Value of the key.
 * @param {string} file Source file name for messages.
 * @returns {MapBriefing} Briefing.
 * @throws {Error} Without a goal, without 1 to 4 rules, or with an unknown action or key.
 */
export function parseBriefing(v, file) {
  const where = `${file} briefing`;
  if (!isMapping(v)) throw new Error(`${where}: expected a mapping`);
  const extra = Object.keys(v).find((k) => !KEYS.includes(k));
  if (extra !== undefined) throw new Error(`${where}: unknown key ${extra}`);
  const goal = text(v.goal, `${where}.goal`);
  if (!Array.isArray(v.rules) || v.rules.length < 1 || v.rules.length > MAX_BRIEFING_RULES) {
    throw new Error(`${where}.rules: expected 1 to ${MAX_BRIEFING_RULES} rules`);
  }
  const rules = v.rules.map((r, i) => text(r, `${where}.rules[${i}]`));
  if (v.actions === undefined) return { goal, rules };
  if (!Array.isArray(v.actions)) throw new Error(`${where}.actions: expected a list`);
  const actions = v.actions.map((a, i) => {
    if (!ACTIONS.includes(a)) throw new Error(`${where}.actions[${i}]: expected one of ${ACTIONS.join(', ')}`);
    if (v.actions.indexOf(a) !== i) throw new Error(`${where}.actions[${i}]: ${a} is listed twice`);
    return /** @type {ControlAction} */ (a);
  });
  return { goal, rules, actions };
}
