/**
 * Text values in `localStorage` that hold for the visit even where the browser blocks or refuses
 * storage: a value that could not be stored is remembered in memory and read back instead. Nothing
 * here throws or touches storage at import time.
 */

/** @typedef {Pick<Storage, 'getItem' | 'setItem'>} TextStorage */

/**
 * Values a storage did not take, by storage (null where there is none) and key.
 * @type {Map<TextStorage | null, Map<string, string>>}
 */
const unsaved = new Map();

/**
 * The browser's `localStorage`, or null where reading it throws (blocked storage) or it is absent.
 * @returns {TextStorage | null} Storage.
 */
export function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads a value: the one the storage did not take, else the stored one.
 * @param {TextStorage | null} storage Storage.
 * @param {string} key Key.
 * @returns {string | null} Value, or null for a missing or unreadable one.
 */
export function readText(storage, key) {
  const kept = unsaved.get(storage)?.get(key);
  if (kept !== undefined) return kept;
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * Stores a value, or remembers it for this visit.
 * @param {TextStorage | null} storage Storage.
 * @param {string} key Key.
 * @param {string} value Value.
 * @returns {boolean} Whether it was stored (false where storage is blocked or full).
 */
export function writeText(storage, key, value) {
  if (storage) {
    try {
      storage.setItem(key, value);
      unsaved.get(storage)?.delete(key);
      return true;
    } catch {
      // Remembered below.
    }
  }
  const kept = unsaved.get(storage) ?? new Map();
  kept.set(key, value);
  unsaved.set(storage, kept);
  return false;
}
