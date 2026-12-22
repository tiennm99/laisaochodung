/**
 * The player's last vehicle and map, kept in `localStorage`. Reading never throws: a missing,
 * invalid or unreadable value is no choice. A choice that cannot be stored holds for the visit
 * (`text-store.js`). The ids are stored as they are; `chooseId` checks them against the lists the
 * game offers now. Nothing here touches storage at import time.
 */

import { browserStorage, readText, writeText } from './text-store.js';

/** @typedef {import('./text-store.js').TextStorage} ChoiceStorage */

/**
 * @typedef {object} LastChoice
 * @property {string | null} vehicleId Vehicle id, or null when none is stored.
 * @property {string | null} mapId Map id, or null when none is stored.
 */

/** `localStorage` key of the last choice. */
export const LAST_CHOICE_STORAGE_KEY = 'laisaochodung.lastChoice';

/**
 * @param {unknown} v Stored value.
 * @returns {string | null} The id, or null for anything but a non-empty string.
 */
function idOf(v) {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/**
 * Reads the stored choice.
 * @param {ChoiceStorage | null} [storage] Storage; the browser's by default.
 * @returns {LastChoice} Stored ids, null where there is none.
 */
export function readLastChoice(storage = browserStorage()) {
  try {
    /** @type {unknown} */
    const value = JSON.parse(readText(storage, LAST_CHOICE_STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return { vehicleId: null, mapId: null };
    const { vehicleId, mapId } = /** @type {Record<string, unknown>} */ (value);
    return { vehicleId: idOf(vehicleId), mapId: idOf(mapId) };
  } catch {
    return { vehicleId: null, mapId: null };
  }
}

/**
 * Stores a choice; an id left out keeps its stored value.
 * @param {{vehicleId?: string, mapId?: string}} choice Ids the player chose.
 * @param {ChoiceStorage | null} [storage] Storage; the browser's by default.
 * @returns {boolean} Whether it was stored (false where storage is blocked or full).
 */
export function writeLastChoice(choice, storage = browserStorage()) {
  return writeText(storage, LAST_CHOICE_STORAGE_KEY, JSON.stringify({ ...readLastChoice(storage), ...choice }));
}

/**
 * The first wanted id the list has, else the list's first id.
 * @param {ReadonlyArray<{id: string}>} entries Vehicles or maps on offer.
 * @param {ReadonlyArray<string | null>} wanted Ids to try, most preferred first.
 * @returns {string | null} Id, or null for an empty list.
 */
export function chooseId(entries, wanted) {
  return wanted.find((id) => entries.some((e) => e.id === id)) ?? entries[0]?.id ?? null;
}
