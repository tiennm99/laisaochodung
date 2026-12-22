import { describe, expect, it } from 'vitest';
import { CONTROL_PRESET_STORAGE_KEY, readControlPreset, writeControlPreset } from './control-preset-store.js';

/**
 * In-memory storage.
 * @param {Record<string, string>} [init] Initial entries.
 * @returns {import('./control-preset-store.js').PresetStorage & {data: Map<string, string>}} Storage.
 */
function memory(init = {}) {
  const data = new Map(Object.entries(init));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

/** Storage whose every call throws, as a blocked or full `localStorage` does. */
const broken = {
  getItem() {
    throw new Error('SecurityError');
  },
  setItem() {
    throw new Error('QuotaExceededError');
  },
};

describe('control preset store', () => {
  it('uses the shared key and round-trips both presets', () => {
    expect(CONTROL_PRESET_STORAGE_KEY).toBe('laisaochodung.controlPreset');
    const s = memory();
    expect(writeControlPreset('real', s)).toBe(true);
    expect(s.data.get(CONTROL_PRESET_STORAGE_KEY)).toBe('real');
    expect(readControlPreset(s)).toBe('real');
    writeControlPreset('simple', s);
    expect(readControlPreset(s)).toBe('simple');
  });

  it('reads simple for a missing, invalid or unreadable value', () => {
    expect(readControlPreset(memory())).toBe('simple');
    expect(readControlPreset(memory({ [CONTROL_PRESET_STORAGE_KEY]: 'arcade' }))).toBe('simple');
    expect(readControlPreset(broken)).toBe('simple');
    expect(readControlPreset(null)).toBe('simple');
  });

  it('keeps a preset that cannot be stored for the visit, until a later one is stored', () => {
    const s = memory();
    let full = true;
    const storage = { getItem: s.getItem, setItem: (/** @type {string} */ k, /** @type {string} */ v) => (full ? broken.setItem() : s.setItem(k, v)) };
    writeControlPreset('real', storage);
    expect(readControlPreset(storage)).toBe('real');
    full = false;
    writeControlPreset('simple', storage);
    expect(readControlPreset(storage)).toBe('simple');
  });

  it('keeps the preset for the visit where the browser blocks localStorage', () => {
    const own = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: broken.getItem });
    try {
      expect(writeControlPreset('real')).toBe(false);
      expect(readControlPreset()).toBe('real');
    } finally {
      if (own) Object.defineProperty(globalThis, 'localStorage', own);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('reports a failed write and rejects an unknown preset', () => {
    expect(writeControlPreset('real', broken)).toBe(false);
    expect(writeControlPreset('real', null)).toBe(false);
    expect(() => writeControlPreset(/** @type {never} */ ('arcade'), memory())).toThrow(RangeError);
  });
});
