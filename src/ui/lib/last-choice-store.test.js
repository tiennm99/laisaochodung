import { describe, expect, it } from 'vitest';
import { LAST_CHOICE_STORAGE_KEY, chooseId, readLastChoice, writeLastChoice } from './last-choice-store.js';

const NONE = { vehicleId: null, mapId: null };

/**
 * In-memory storage.
 * @param {Record<string, string>} [init] Initial entries.
 * @returns {import('./last-choice-store.js').ChoiceStorage} Storage.
 */
function memory(init = {}) {
  const data = new Map(Object.entries(init));
  return {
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

describe('last choice store', () => {
  it('round-trips the vehicle and the map, and keeps the id a write leaves out', () => {
    const s = memory();
    expect(writeLastChoice({ vehicleId: 'scooter', mapId: 'tutorial-02' }, s)).toBe(true);
    expect(readLastChoice(s)).toEqual({ vehicleId: 'scooter', mapId: 'tutorial-02' });
    writeLastChoice({ mapId: 'osm-a' }, s);
    expect(readLastChoice(s)).toEqual({ vehicleId: 'scooter', mapId: 'osm-a' });
  });

  it('reads no choice from a missing, malformed or unreadable value', () => {
    expect(readLastChoice(memory())).toEqual(NONE);
    for (const text of ['{', 'null', '"scooter"', '[]', '{"vehicleId":3,"mapId":""}']) {
      expect(readLastChoice(memory({ [LAST_CHOICE_STORAGE_KEY]: text })), text).toEqual(NONE);
    }
    expect(readLastChoice(broken)).toEqual(NONE);
    expect(readLastChoice(null)).toEqual(NONE);
  });

  it('reports a failed write', () => {
    expect(writeLastChoice({ mapId: 'a' }, broken)).toBe(false);
    expect(writeLastChoice({ mapId: 'a' }, null)).toBe(false);
  });

  it('keeps a choice that cannot be stored for the visit, over an older stored one', () => {
    const blocked = { ...broken };
    writeLastChoice({ vehicleId: 'scooter' }, blocked);
    writeLastChoice({ mapId: 'tutorial-02' }, blocked);
    expect(readLastChoice(blocked)).toEqual({ vehicleId: 'scooter', mapId: 'tutorial-02' });

    const full = { ...memory({ [LAST_CHOICE_STORAGE_KEY]: '{"vehicleId":"car","mapId":"a"}' }), setItem: broken.setItem };
    writeLastChoice({ mapId: 'b' }, full);
    expect(readLastChoice(full)).toEqual({ vehicleId: 'car', mapId: 'b' });
  });

  it('chooses the first wanted id on offer, and ignores an unknown one', () => {
    const list = [{ id: 'a' }, { id: 'b' }];
    expect(chooseId(list, [null, 'b'])).toBe('b');
    expect(chooseId(list, ['a', 'b'])).toBe('a');
    expect(chooseId(list, [null, 'retired-map'])).toBe('a');
    expect(chooseId([], ['a'])).toBeNull();
  });
});
