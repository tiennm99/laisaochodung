import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvasView, loadMap, parseDevRunQuery } from './browser.js';

/** @typedef {import('../contracts/map.js').GameMap} GameMap */
/** @typedef {import('../contracts/vehicle.js').VehicleInfo} VehicleInfo */
/** @typedef {import('../contracts/modules.js').CreateRenderer} CreateRenderer */

const RAPIER_ID = '@dimforge/rapier3d-compat';

describe('lazy parts of the game', () => {
  const lazy = [RAPIER_ID, '../render/index.js', '../generated/rules.json', '../generated/traffic-params.json'];
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    for (const id of lazy) vi.doUnmock(id);
    vi.resetModules();
  });

  it('starts Rapier again after one failed WASM start, and keeps a good one', async () => {
    const init = vi.fn().mockRejectedValueOnce(new Error('out of memory')).mockResolvedValue(undefined);
    const RAPIER = { init };
    vi.doMock(RAPIER_ID, () => ({ default: RAPIER }));
    const { loadRapier } = await import('./browser.js');
    const failed = await loadRapier().catch((/** @type {unknown} */ err) => err);
    expect(failed).toMatchObject({ message: 'out of memory' });
    expect(failed).not.toHaveProperty('code', 'chunk');
    await expect(loadRapier()).resolves.toBe(RAPIER);
    await expect(loadRapier()).resolves.toBe(RAPIER);
    expect(init).toHaveBeenCalledTimes(2);
  });

  it.each(/** @type {const} */ ([
    ['loadRapier', RAPIER_ID],
    ['loadRenderer', '../render/index.js'],
    ['loadRules', '../generated/rules.json'],
    ['loadTrafficParams', '../generated/traffic-params.json'],
  ]))('%s: a failed import is a chunk error', async (name, id) => {
    vi.doMock(id, () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    const browser = await import('./browser.js');
    await expect(browser[name]()).rejects.toMatchObject({ code: 'chunk' });
  });

  it('keeps the chunk code when the endless map with traffic lacks its parameters', async () => {
    vi.doMock('../generated/traffic-params.json', () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    const browser = await import('./browser.js');
    await expect(browser.loadMap('endless-traffic', { baseUrl: '/' })).rejects.toMatchObject({ code: 'chunk' });
  });
});

describe('loadMap', () => {
  /**
   * @param {() => Promise<Response>} answer Response.
   * @returns {Promise<GameMap>} Load of the map `a-map`.
   */
  const load = (answer) => loadMap('a-map', { fetchFn: /** @type {typeof fetch} */ (answer), baseUrl: '/' });

  it('gives the map the file holds', async () => {
    await expect(load(async () => new Response('{"id":"a-map"}'))).resolves.toEqual({ id: 'a-map' });
  });

  it.each(/** @type {Array<[string, () => Promise<Response>]>} */ ([
    ['no connection', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a missing file', async () => new Response('', { status: 404 })],
    ['a page in place of the file', async () => new Response('<!doctype html>')],
    ['another map', async () => new Response('{"id":"b-map"}')],
  ]))('%s is a map error', async (_name, answer) => {
    await expect(load(answer)).rejects.toMatchObject({ code: 'map' });
  });
});

describe('createCanvasView', () => {
  const map = /** @type {GameMap} */ ({});
  const vehicle = /** @type {VehicleInfo} */ ({});
  const host = /** @type {HTMLElement} */ (/** @type {unknown} */ ({ clientWidth: 100, clientHeight: 50, replaceChildren() {} }));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /**
   * Puts a fake DOM in place, whose canvas reports a context loss when `loseContext` is called.
   * @param {boolean} webgl The browser gives a context.
   * @returns {{canvas: EventTarget, loseContext: ReturnType<typeof vi.fn>}} The canvas and the spy.
   */
  function fakeDom(webgl) {
    const canvas = new EventTarget();
    const loseContext = vi.fn(() => canvas.dispatchEvent(new Event('webglcontextlost')));
    const gl = { getExtension: () => ({ loseContext }) };
    Object.assign(canvas, { dataset: {}, clientWidth: 100, clientHeight: 50, remove() {}, getContext: () => (webgl ? gl : null) });
    vi.stubGlobal('document', { createElement: () => canvas });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    return { canvas, loseContext };
  }
  /** @type {CreateRenderer} */
  const createRenderer = () => ({ render() {}, resize() {}, dispose() {} });
  /** @type {CreateRenderer} */
  const failing = () => {
    throw new Error('Error creating WebGL context.');
  };

  it('reports a lost and a restored context, but not its own release on dispose', () => {
    const { canvas, loseContext } = fakeDom(true);
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();
    const view = createCanvasView(host, createRenderer, map, vehicle, { onContextLost, onContextRestored });
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(onContextLost).toHaveBeenCalledTimes(1);
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    view.dispose();
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(onContextLost).toHaveBeenCalledTimes(1);
  });

  it('is a webgl error when the browser gives no context, and not when the renderer fails with one', () => {
    fakeDom(false);
    expect(() => createCanvasView(host, failing, map, vehicle)).toThrow(expect.objectContaining({ code: 'webgl' }));
    const { loseContext } = fakeDom(true);
    expect(() => createCanvasView(host, failing, map, vehicle)).toThrow(expect.objectContaining({ code: 'unknown' }));
    expect(loseContext).toHaveBeenCalledTimes(1);
  });
});

describe('parseDevRunQuery', () => {
  it('reads nothing from a hash without a query', () => {
    expect(parseDevRunQuery('#/play')).toEqual({});
  });

  it('reads traffic, seed and agentScale', () => {
    expect(parseDevRunQuery('#/play?map=osm-pasteur&vehicle=car-sedan&seed=42&traffic=off&agentScale=0.5')).toEqual({ traffic: 'off', seed: 42, agentScale: 0.5 });
    expect(parseDevRunQuery('#/play?traffic=map')).toEqual({ traffic: 'map' });
  });

  it.each([
    ['1', 1],
    ['1.0', 1],
    ['0.25', 0.25],
    ['.6', 0.6],
  ])('accepts agentScale=%s', (text, value) => {
    expect(parseDevRunQuery(`#/play?agentScale=${text}`).agentScale).toBe(value);
  });

  it.each(['0', '0.0', '1.5', '2', '-0.5', '', 'half', '1e-1', '0x1', ' 0.5', 'Infinity', 'NaN', '0.5.1'])('rejects agentScale=%j', (text) => {
    expect(() => parseDevRunQuery(`#/play?agentScale=${encodeURIComponent(text)}`)).toThrow(/agentScale must be a decimal in \(0, 1\]/u);
  });

  it('rejects a seed or traffic value it does not understand', () => {
    expect(() => parseDevRunQuery('#/play?seed=abc')).toThrow(RangeError);
    expect(() => parseDevRunQuery('#/play?traffic=on')).toThrow(RangeError);
  });
});
