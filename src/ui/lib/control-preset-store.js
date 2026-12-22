/**
 * The player's control preset, kept in `localStorage`. Reading never throws: a missing, invalid
 * or unreadable value is `simple`. A preset that cannot be stored holds for the visit
 * (`text-store.js`). Nothing here touches storage at import time.
 */

import { CONTROL_PRESETS } from '../../contracts/controls.js';
import { browserStorage, readText, writeText } from './text-store.js';

/** @typedef {import('../../contracts/controls.js').ControlPreset} ControlPreset */
/** @typedef {import('./text-store.js').TextStorage} PresetStorage */

/** `localStorage` key of the preset. */
export const CONTROL_PRESET_STORAGE_KEY = 'laisaochodung.controlPreset';
/** Preset of a new player. */
export const DEFAULT_PRESET = /** @type {ControlPreset} */ ('simple');

/**
 * Reads the stored preset.
 * @param {PresetStorage | null} [storage] Storage; the browser's by default.
 * @returns {ControlPreset} Stored preset, or `simple`.
 */
export function readControlPreset(storage = browserStorage()) {
  const value = /** @type {ControlPreset} */ (readText(storage, CONTROL_PRESET_STORAGE_KEY));
  return CONTROL_PRESETS.includes(value) ? value : DEFAULT_PRESET;
}

/**
 * Stores a preset.
 * @param {ControlPreset} preset Preset.
 * @param {PresetStorage | null} [storage] Storage; the browser's by default.
 * @returns {boolean} Whether it was stored (false where storage is blocked or full).
 */
export function writeControlPreset(preset, storage = browserStorage()) {
  if (!CONTROL_PRESETS.includes(preset)) throw new RangeError(`Unknown control preset "${String(preset)}"`);
  return writeText(storage, CONTROL_PRESET_STORAGE_KEY, preset);
}
