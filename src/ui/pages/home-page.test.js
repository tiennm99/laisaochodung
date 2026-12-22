import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import mapsIndex from '../../../tests/fixtures/maps-index.json';
import { VEHICLES, orderMaps, parseMapIndex } from '../lib/catalog.js';
import { LAST_CHOICE_STORAGE_KEY } from '../lib/last-choice-store.js';
import HomePage from './home-page.svelte';

const ENTRIES = orderMaps(parseMapIndex([...mapsIndex].reverse()));
const FIRST_TUTORIAL = 'fixture-minimal';
const OSM = 'fixture-osm';

/**
 * Server-rendered home page.
 * @param {Record<string, string>} stored `localStorage` entries.
 * @param {import('../lib/catalog.js').MapsState} [maps] Map index state.
 * @returns {string} Markup.
 */
function homeHtml(stored, maps = { status: 'ready', entries: ENTRIES }) {
  vi.stubGlobal('localStorage', { getItem: (/** @type {string} */ k) => stored[k] ?? null, setItem: () => {} });
  return render(HomePage, { props: { vehicles: VEHICLES, maps } }).body;
}

/**
 * Test id of the checked radio of a group.
 * @param {string} html Markup.
 * @param {string} name Group name.
 * @returns {(string | undefined)[]} Test ids of the checked radios.
 */
function checked(html, name) {
  return [...html.matchAll(/<input[^>]*>/gu)]
    .map((m) => m[0])
    .filter((tag) => tag.includes(`name="${name}"`) && /\schecked(?=[\s=>])/u.test(tag))
    .map((tag) => /data-testid="([^"]+)"/u.exec(tag)?.[1]);
}

/**
 * Stored choice entry.
 * @param {object} choice Choice.
 * @returns {Record<string, string>} Storage entries.
 */
const stored = (choice) => ({ [LAST_CHOICE_STORAGE_KEY]: JSON.stringify(choice) });

afterEach(() => vi.unstubAllGlobals());

describe('home page choices', () => {
  it('starts a new player on the first tutorial', () => {
    const html = homeHtml({});
    expect(checked(html, 'map')).toEqual([`map-${FIRST_TUTORIAL}`]);
    expect(checked(html, 'vehicle')).toEqual(['vehicle-car-sedan']);
    expect(checked(html, 'run-mode')).toEqual(['mode-scored']);
  });

  it('preselects the stored vehicle and map', () => {
    const html = homeHtml(stored({ vehicleId: 'scooter', mapId: OSM }));
    expect(checked(html, 'map')).toEqual([`map-${OSM}`]);
    expect(checked(html, 'vehicle')).toEqual(['vehicle-scooter']);
  });

  it('falls back for each stored id that is no longer on offer', () => {
    const html = homeHtml(stored({ vehicleId: 'scooter', mapId: 'retired-map' }));
    expect(checked(html, 'map')).toEqual([`map-${FIRST_TUTORIAL}`]);
    expect(checked(html, 'vehicle')).toEqual(['vehicle-scooter']);
  });
});

describe('start bar', () => {
  it('holds the one start button and names what it starts', () => {
    const html = homeHtml(stored({ vehicleId: 'scooter', mapId: OSM }));
    expect(html.match(/data-testid="start-button"/gu)).toHaveLength(1);
    const bar = html.slice(html.indexOf('data-testid="start-bar"'));
    expect(bar).toMatch(new RegExp(`href="#/play\\?map=${OSM}&amp;vehicle=scooter"[^>]*data-testid="start-button"`, 'u'));
    expect(bar).toContain(ENTRIES.find((m) => m.id === OSM)?.name.vi);
    expect(bar).toContain(VEHICLES.find((v) => v.id === 'scooter')?.name.vi);
  });

  it('starts nothing before the maps are there', () => {
    expect(homeHtml({}, { status: 'loading' })).not.toContain('data-testid="start-button"');
  });
});
