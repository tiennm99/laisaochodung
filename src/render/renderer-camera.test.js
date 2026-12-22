import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildFrames } from '../testing/index.js';
import { COCKPIT_RIG, CHASE_FOV_DEG } from './scene.js';

/** @typedef {import('../contracts/map.js').GameMap} GameMap */
/** @typedef {import('../contracts/vehicle.js').VehicleInfo} VehicleInfo */

/** Scenes the fake WebGL renderer was asked to draw, with the camera of each draw. */
const draws = /** @type {{scene: import('three').Scene, camera: import('three').PerspectiveCamera}[]} */ ([]);
/** Sizes the fake WebGL renderer was given. */
const sizes = /** @type {[number, number][]} */ ([]);

// Node has no WebGL: a stand-in renderer records what it is asked to draw.
vi.mock('three', async (importOriginal) => {
  const actual = /** @type {typeof import('three')} */ (await importOriginal());
  class FakeWebGLRenderer {
    constructor() {
      this.shadowMap = { enabled: false, type: 0 };
      this.info = { render: { calls: 0 } };
      this.outputColorSpace = '';
      this.toneMapping = 0;
    }

    setPixelRatio() {}

    /**
     * @param {number} w Width.
     * @param {number} h Height.
     */
    setSize(w, h) {
      sizes.push([w, h]);
    }

    /**
     * @param {import('three').Scene} scene Scene.
     * @param {import('three').PerspectiveCamera} camera Camera.
     */
    render(scene, camera) {
      draws.push({ scene, camera });
      this.info.render.calls = 1;
    }

    dispose() {}
  }
  return { ...actual, WebGLRenderer: FakeWebGLRenderer };
});

// No fetch for the GLBs in Node; every view keeps its stand-in.
vi.mock('./assets.js', async (importOriginal) => {
  const actual = /** @type {Record<string, unknown>} */ (await importOriginal());
  return {
    ...actual,
    loadModel: (/** @type {string} */ path) => Promise.reject(new Error(`no model ${path}`)),
    loadTexture: () => Promise.resolve(new Texture()),
    releaseModels: () => Promise.resolve(),
  };
});

const { createRenderer } = await import('./renderer.js');

/**
 * @param {string} rel Repo-relative path.
 * @returns {unknown} Parsed JSON.
 */
const json = (rel) => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8'));
const MAP = /** @type {GameMap} */ (json('public/maps/tutorial-01-co-ban.json'));
const VEHICLES = /** @type {VehicleInfo[]} */ (json('data/vehicles/vehicles.json'));

/** A canvas whose document has no WebGL, so the renderer takes the high-quality path. */
const canvas = /** @type {HTMLCanvasElement} */ (
  /** @type {unknown} */ ({ clientWidth: 1280, clientHeight: 720, ownerDocument: { createElement: () => ({ getContext: () => null }) } })
);

afterEach(() => {
  draws.length = 0;
  sizes.length = 0;
  vi.restoreAllMocks();
});

/**
 * Whether an object and all its parents are visible.
 * @param {import('three').Object3D} o Object.
 * @returns {boolean} Shown.
 */
function shown(o) {
  for (let n = /** @type {import('three').Object3D | null} */ (o); n; n = n.parent) if (!n.visible) return false;
  return true;
}

describe('renderer camera modes', () => {
  for (const legalClass of /** @type {const} */ (['car', 'motorbike'])) {
    it(`${legalClass}: a switch redraws the last frame at once, hides the body, shows the cockpit and keeps the headlight`, () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const vehicle = /** @type {VehicleInfo} */ (VEHICLES.find((v) => (legalClass === 'car' ? v.legalClass === 'car' : v.legalClass !== 'car')));
      const start = MAP.route.start.pos;
      const frames = buildFrames({ map: MAP, vehicle, path: [[start.x, start.z], [start.x + 1, start.z]], speed: 0, durationS: 0.1 });
      const renderer = createRenderer(canvas, MAP, vehicle);
      // Before any frame there is nothing to redraw.
      renderer.setCameraMode?.('cockpit');
      expect(draws).toHaveLength(0);
      renderer.render(null, frames[0], 1);
      expect(draws).toHaveLength(1);
      const { scene, camera } = draws[0];
      expect(camera.fov).toBe(COCKPIT_RIG[legalClass].fovDeg);
      const cockpit = /** @type {import('three').Object3D} */ (scene.getObjectByName('cockpit'));
      const ego = /** @type {import('three').Object3D} */ (scene.getObjectByName(`vehicle-${vehicle.id}`));
      const body = /** @type {import('three').Object3D[]} */ ([]);
      ego.traverse((o) => {
        if (o.userData.egoBody) body.push(o);
      });
      expect(body.length).toBeGreaterThan(0);
      expect(shown(cockpit)).toBe(true);
      expect(body.some(shown)).toBe(false);
      const spots = /** @type {import('three').Object3D[]} */ ([]);
      ego.traverse((o) => {
        if (/** @type {import('three').SpotLight} */ (o).isSpotLight) spots.push(o);
      });
      expect(spots).toHaveLength(1);
      expect(spots[0].parent && shown(spots[0].parent)).toBe(true);

      // Back to chase: one redraw of the same tick, body back, cockpit gone.
      renderer.setCameraMode?.('chase');
      expect(draws).toHaveLength(2);
      expect(draws[1].camera.fov).toBe(CHASE_FOV_DEG);
      expect(shown(cockpit)).toBe(false);
      expect(body.every(shown)).toBe(true);

      renderer.dispose();
      expect(() => renderer.setCameraMode?.('cockpit')).not.toThrow();
      expect(() => renderer.setCameraMode?.(/** @type {never} */ ('drone'))).not.toThrow();
      expect(draws).toHaveLength(2);
    });
  }

  it('free-look redraws the last frame only while no frame is rendered, once per animation frame, and through the ease back', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let nowMs = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    /** @type {(() => void)[]} */
    const queued = [];
    vi.stubGlobal('requestAnimationFrame', (/** @type {() => void} */ cb) => queued.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {
      queued.length = 0;
    });
    const flush = () => {
      for (const cb of queued.splice(0)) cb();
    };
    try {
      const vehicle = /** @type {VehicleInfo} */ (VEHICLES.find((v) => v.legalClass === 'car'));
      const start = MAP.route.start.pos;
      const frames = buildFrames({ map: MAP, vehicle, path: [[start.x, start.z], [start.x + 1, start.z]], speed: 0, durationS: 0.1 });
      const renderer = createRenderer(canvas, MAP, vehicle);
      renderer.look?.({ dyaw: 0.3, held: true });
      expect(queued).toHaveLength(0);
      renderer.render(null, frames[0], 1);
      // Running: the loop draws the change, so the waiting redraw never draws.
      renderer.look?.({ dyaw: 0.3, held: true });
      nowMs += 1000 / 60;
      renderer.render(null, frames[0], 1);
      flush();
      expect(draws).toHaveLength(2);
      expect(queued).toHaveLength(0);
      // Paused: many changes, one redraw.
      nowMs += 500;
      renderer.look?.({ dyaw: 0.1, held: true });
      renderer.look?.({ dyaw: 0.1, held: true });
      expect(queued).toHaveLength(1);
      flush();
      expect(draws).toHaveLength(3);
      expect(queued).toHaveLength(0);
      /** @returns {number} Animation frames until the ease back stops redrawing. */
      const easeFrames = () => {
        let n = 0;
        while (queued.length > 0 && n < 200) {
          nowMs += 1000 / 60;
          flush();
          n += 1;
        }
        return n;
      };
      // Released while paused, right after a redraw: redraws until the view is back behind the car.
      renderer.look?.({ held: false });
      const quick = easeFrames();
      expect(quick).toBeGreaterThan(5);
      expect(quick).toBeLessThan(200);
      expect(draws).toHaveLength(3 + quick);
      // Released after holding still for a second: the first redraw eases by one frame, not the
      // whole still spell, so the ease back takes as long.
      renderer.look?.({ dyaw: 0.5, held: true });
      flush();
      nowMs += 1000;
      renderer.look?.({ held: false });
      const still = easeFrames();
      const quick2 = (() => {
        renderer.look?.({ dyaw: 0.5, held: true });
        flush();
        renderer.look?.({ held: false });
        return easeFrames();
      })();
      expect(Math.abs(still - quick2)).toBeLessThanOrEqual(1);
      // Released just after the loop stopped (a finish or a pause): the redraw waits out the stall
      // window instead of being dropped, so the last picture is back behind the car.
      renderer.look?.({ dyaw: 0.5, held: true });
      nowMs += 1000 / 60;
      renderer.render(null, frames[0], 1);
      const before = draws.length;
      nowMs += 5;
      renderer.look?.({ held: false });
      const late = easeFrames();
      expect(late).toBeGreaterThan(5);
      expect(late).toBeLessThan(200);
      expect(draws.length).toBeGreaterThan(before);
      // Released while running, then the loop stops mid ease: the ease back carries on by itself.
      renderer.look?.({ dyaw: 0.5, held: true });
      nowMs += 1000 / 60;
      renderer.render(null, frames[0], 1);
      renderer.look?.({ held: false });
      nowMs += 1000 / 60;
      renderer.render(null, frames[0], 1);
      const stopped = draws.length;
      expect(easeFrames()).toBeGreaterThan(5);
      expect(draws.length).toBeGreaterThan(stopped);
      expect(queued).toHaveLength(0);
      renderer.look?.({ dyaw: 0.1, held: true });
      renderer.dispose();
      expect(queued).toHaveLength(0);
      expect(() => renderer.look?.({ dyaw: 0.1, held: true })).not.toThrow();
      expect(queued).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a fall ghost copies the bike with its body shown and without the cockpit', async () => {
    const { createVehicleView } = await import('./vehicle-view.js');
    const { vehicleModel } = await import('./vehicles/index.js');
    const { buildCockpit } = await import('./cockpit.js');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = createVehicleView({ config: vehicleModel('scooter', 'motorbike'), lengthM: 1.85, widthM: 0.7, lamps: true });
    const cockpit = buildCockpit('motorbike', 0xff0000, 1.85, 0.7);
    view.mount(cockpit.group);
    view.setBodyVisible(false);
    const copy = view.ghost();
    let bodies = 0;
    copy.traverse((o) => {
      if (o.userData.egoBody) {
        bodies += 1;
        expect(o.visible).toBe(true);
      }
      if (o.userData.mounted) expect(o.visible).toBe(false);
      if (/** @type {import('three').SpotLight} */ (o).isSpotLight) expect(o.visible).toBe(false);
    });
    expect(bodies).toBeGreaterThan(0);
    cockpit.dispose();
    view.dispose();
  });

  it('a resize redraws the last frame once at the new size, and leaves the canvas alone when the size is unchanged', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const vehicle = VEHICLES[0];
    const start = MAP.route.start.pos;
    const frames = buildFrames({ map: MAP, vehicle, path: [[start.x, start.z], [start.x + 1, start.z]], speed: 0, durationS: 0.1 });
    const renderer = createRenderer(canvas, MAP, vehicle);
    // Nothing drawn yet: the size is set, and there is nothing to redraw.
    renderer.resize(1280, 720);
    expect(sizes).toEqual([[1280, 720]]);
    expect(draws).toHaveLength(0);
    renderer.render(null, frames[0], 1);
    expect(draws).toHaveLength(1);
    // The same size again would only clear the canvas.
    renderer.resize(1280, 720);
    renderer.resize(1280.6, 720.2);
    expect(sizes).toHaveLength(1);
    expect(draws).toHaveLength(1);
    renderer.resize(600, 1100);
    expect(sizes).toEqual([[1280, 720], [600, 1100]]);
    expect(draws).toHaveLength(2);
    expect(draws[1].camera.aspect).toBeCloseTo(600 / 1100, 9);
    renderer.dispose();
    renderer.resize(800, 600);
    expect(draws).toHaveLength(2);
  });

  it('lights the lamps of traffic from the frame environment', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const night = /** @type {GameMap} */ (json('public/maps/tutorial-03-ban-dem.json'));
    const start = night.route.start.pos;
    const [frame] = buildFrames({ map: night, vehicle: VEHICLES[0], path: [[start.x, start.z], [start.x + 1, start.z]], speed: 0, durationS: 0.1 });
    const cars = frame.actors.filter((a) => a.kind !== 'pedestrian').length;
    expect(cars).toBeGreaterThan(0);
    const renderer = createRenderer(canvas, night, VEHICLES[0]);
    renderer.render(null, frame, 1);
    const heads = () => /** @type {import('three').InstancedMesh | undefined} */ (draws[draws.length - 1].scene.getObjectByName('lamp:head'));
    expect(heads()?.count).toBe(2 * cars);
    renderer.render(null, { ...frame, tick: frame.tick + 1, env: { ...frame.env, clockMin: 720, weather: 'clear' } }, 1);
    expect(heads()?.visible).toBe(false);
    renderer.dispose();
  });

  it('rejects an unknown mode while live', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const renderer = createRenderer(canvas, MAP, VEHICLES[0]);
    expect(() => renderer.setCameraMode?.(/** @type {never} */ ('drone'))).toThrow(RangeError);
    renderer.dispose();
  });
});
