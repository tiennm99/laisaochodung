import { describe, expect, it, vi } from 'vitest';
import mapsIndex from '../../../tests/fixtures/maps-index.json';
import credits from '../../../tests/fixtures/credits.json';
import bundle from '../../../tests/fixtures/rules-bundle.json';
import { VEHICLES, fineDecrees, loadMapIndex, nextTutorial, orderMaps, parseCredits, parseMapIndex, parseVehicles, sourcesOf } from './catalog.js';

/** @typedef {import('../../contracts/catalog.js').MapIndexEntry} MapIndexEntry */

/**
 * Index in the order the map build writes it: by id, the endless maps last.
 * @type {MapIndexEntry[]}
 */
const BUILT_INDEX = [
  { id: 'osm-pasteur', name: { vi: 'Pasteur' }, kind: 'osm', lengthM: 396 },
  { id: 'tutorial-01-co-ban', name: { vi: 'Bài 1' }, kind: 'tutorial', lengthM: 603 },
  { id: 'tutorial-02-nga-tu', name: { vi: 'Bài 2' }, kind: 'tutorial', lengthM: 1070 },
  { id: 'tutorial-03-ban-dem', name: { vi: 'Bài 3' }, kind: 'tutorial', lengthM: 603 },
  { id: 'endless', name: { vi: 'Phố vô tận' }, kind: 'endless', lengthM: 0 },
  { id: 'endless-traffic', name: { vi: 'Phố vô tận (có xe cộ)' }, kind: 'endless', lengthM: 0 },
];

describe('catalog validation', () => {
  it('accepts the fixture map index and rejects malformed entries', () => {
    expect(parseMapIndex(mapsIndex)).toHaveLength(3);
    expect(() => parseMapIndex({})).toThrow();
    expect(() => parseMapIndex([{ id: 'x', name: { vi: 'X' }, kind: 'city', lengthM: 1 }])).toThrow(/entry 0/u);
  });

  it('accepts a well-formed briefing and time limit, and rejects malformed ones', () => {
    const base = BUILT_INDEX[1];
    const briefing = { goal: { vi: 'Về đích.' }, rules: [{ vi: 'Đi đúng làn.' }] };
    const good = [
      { briefing },
      { briefing: { ...briefing, actions: ['signalLeft', 'look'] }, timeLimitS: 120 },
      { briefing: { ...briefing, rules: Array(4).fill({ vi: 'x' }) } },
    ];
    for (const extra of good) expect(parseMapIndex([{ ...base, ...extra }])).toEqual([{ ...base, ...extra }]);
    const bad = [
      { briefing: null },
      { briefing: { rules: briefing.rules } },
      { briefing: { ...briefing, goal: 'Về đích.' } },
      { briefing: { ...briefing, rules: [] } },
      { briefing: { ...briefing, rules: Array(5).fill({ vi: 'x' }) } },
      { briefing: { ...briefing, rules: [{ vi: '' }] } },
      { briefing: { ...briefing, actions: ['fly'] } },
      { briefing: { ...briefing, actions: 'throttle' } },
      { timeLimitS: 0 },
      { timeLimitS: '120' },
      { timeLimitS: null },
    ];
    for (const extra of bad) expect(() => parseMapIndex([{ ...base, ...extra }]), JSON.stringify(extra)).toThrow(/entry 0/u);
  });

  it('accepts the fixture credits and rejects missing fields', () => {
    expect(parseCredits(credits)).toHaveLength(2);
    expect(() => parseCredits([{ file: 'a' }])).toThrow(/credit 0/u);
    // Links go straight into href: only https is accepted.
    expect(() => parseCredits([{ ...credits[0], licenceUrl: 'javascript:alert(1)' }])).toThrow(/credit 0/u);
  });

  it('loads the shipped vehicle catalog', () => {
    expect(VEHICLES.map((v) => v.id)).toEqual(['car-sedan', 'scooter']);
    expect(() => parseVehicles([])).toThrow();
  });

  it('reads legal sources from a rules bundle', () => {
    expect(sourcesOf(bundle).map((s) => s.id)).toContain('nd168-2024');
    expect(() => sourcesOf({})).toThrow();
    expect(() => sourcesOf({ sources: [{ ...bundle.sources[0], url: 'javascript:alert(1)' }] })).toThrow(/source 0/u);
  });

  it('fetches the map index and surfaces HTTP errors', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify(mapsIndex)));
    expect(await loadMapIndex(ok, '/maps/index.json')).toHaveLength(3);
    const built = vi.fn(async () => new Response(JSON.stringify(BUILT_INDEX)));
    expect((await loadMapIndex(built, '/maps/index.json'))[0].id).toBe('tutorial-01-co-ban');
    const missing = vi.fn(async () => new Response('', { status: 404 }));
    await expect(loadMapIndex(missing, '/maps/index.json')).rejects.toThrow(/404/u);
  });
});

describe('map order', () => {
  it('lists the tutorials by id, then the OSM maps, then the endless ones', () => {
    const ordered = ['tutorial-01-co-ban', 'tutorial-02-nga-tu', 'tutorial-03-ban-dem', 'osm-pasteur', 'endless', 'endless-traffic'];
    expect(orderMaps(BUILT_INDEX).map((m) => m.id)).toEqual(ordered);
    const shuffled = [3, 4, 0, 2, 5, 1].map((i) => BUILT_INDEX[i]);
    expect(orderMaps(shuffled).map((m) => m.id)).toEqual(ordered);
    expect(shuffled[0].id).toBe('tutorial-03-ban-dem');
  });

  it('gives the next tutorial, and none after the last or for another map', () => {
    expect(nextTutorial(BUILT_INDEX, 'tutorial-01-co-ban')).toBe('tutorial-02-nga-tu');
    expect(nextTutorial(BUILT_INDEX, 'tutorial-02-nga-tu')).toBe('tutorial-03-ban-dem');
    for (const id of ['tutorial-03-ban-dem', 'osm-pasteur', 'endless', 'unknown', null]) expect(nextTutorial(BUILT_INDEX, id), String(id)).toBeNull();
  });
});

describe('decrees behind the fines', () => {
  it('names only the decrees of the source list', () => {
    const list = ['168/2024/NĐ-CP', '36/2024/QH15', '238/2026/NĐ-CP', 'QCVN 41:2024/BGTVT'].map((number) => ({ number }));
    expect(fineDecrees(list)).toBe('Nghị định 168/2024/NĐ-CP và Nghị định 238/2026/NĐ-CP');
    expect(fineDecrees(list.slice(0, 2))).toBe('Nghị định 168/2024/NĐ-CP');
    expect(fineDecrees([])).toBe('');
  });
});
