/**
 * Actors drawn from frame poses: an instanced traffic view for every vehicle (traffic agents and
 * scripted cars alike) and one view per scripted pedestrian.
 *
 * Vehicles are drawn with one `InstancedMesh` per model and part, rebuilt from the frame's poses
 * every render: an id that leaves the frame simply is not written, and the next id takes its slot.
 * Each pose's look (model, colours, rider, passenger) comes from `resolveLook`. Parts:
 *
 * - car bodies (`CAR_BODIES`) and their wheels, shared between bodies with the same wheel mesh;
 *   a generated box car stands in until a GLB loads, or for good when it fails;
 * - motorbikes and the bus: the procedural model (`vehicles/motorbike.js`, `vehicles/bus.js`)
 *   with generated wheels stands in until the vehicle model of `SWAP_BODIES` loads, or for good
 *   when it fails. A procedural motorbike is merged with a baked Mini Characters rider (one mesh
 *   per type and rider); a vehicle model draws its rider and pillion passenger, baked on its
 *   `seat` and `pillion` anchors, in sets of their own, and its wheels in a shared wheel set;
 * - brake and indicator lamps, emissive quads driven by `pose.lights` (indicators blink on the
 *   frame time); while the head lamps are lit, a lit indicator has an orange glow of its own and
 *   both are drawn over the head and tail glows, so the glare never hides a turn signal;
 * - head and tail lamps with a soft additive glow, lit at night or in rain on every vehicle that is
 *   not a wreck; they ignore fog, so an oncoming vehicle shows through rain, and cast no light;
 * - wrecks: a `crashed` car is darkened and tilted, a `fallen` motorbike lies on its side with
 *   its rider lying beside it, and debris lies where the wreck happened.
 *
 * Vehicle models come at two detail levels (`tools/blender/README.md`): traffic draws the far
 * `<key>.far.glb` by default, and the `detailSlots` vehicles nearest the player draw the near
 * `<key>.glb` in sets of their own (names ending in `:near`) once it has loaded. A vehicle turns
 * near at a distance rank below `detailSlots` and far again at rank `detailSlots +
 * DETAIL_HYSTERESIS` or beyond, so at most that many are near and none flickers between the two.
 * With no slots (the software-rendering path) no near file is fetched.
 *
 * Every vehicle model, wheel and debris piece samples the vehicle palette (`VEHICLE_PALETTE`);
 * stand-ins and riders sample the Mini Characters colour map. A new id fades in by scaling up
 * from its ground point over `FADE_S` (no transparent pass), and a wreck near the player that leaves
 * the frame scales down with its debris over `WRECK_FADE_S`. Paint colours touch only the paint
 * texels (`vehicles/look-material.js`).
 */

import {
  AdditiveBlending,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { DT } from '../contracts/units.js';
import { loadModel, loadTexture } from './assets.js';
import { interpolateActor } from './interpolate.js';
import { blinkOn, headingToYaw } from './math.js';
import { bakeFallenRider, bakeRider } from './rider-bake.js';
import { createPedestrianView, MODEL_YAW } from './vehicle-view.js';
import { BUS_SIZE, buildBus } from './vehicles/bus.js';
import { CAR_BODIES, DEBRIS, PASSENGER, RIDERS, SWAP_BODIES, VEHICLE_PALETTE, WALKERS, actorModel, hashId, resolveLook } from './vehicles/index.js';
import { BIKE_WHEELS, CAR_WHEELS } from './vehicles/model-config.js';
import { boxCarParts, modelParts } from './vehicles/model-parts.js';
import { createLookMaterial, lookRgb } from './vehicles/look-material.js';
import { MOTORBIKE_LENGTH_M, MOTORBIKE_TYPES, buildMotorbike } from './vehicles/motorbike.js';
import { PALETTE_TEXTURE, merge, unitWheel } from './vehicles/procedural.js';

/** @typedef {import('../contracts/map.js').GameMap} GameMap */
/** @typedef {import('../contracts/telemetry.js').Frame} Frame */
/** @typedef {import('../contracts/telemetry.js').ActorPose} ActorPose */
/** @typedef {import('./interpolate.js').DrawPose} DrawPose */
/** @typedef {import('./vehicles/model-parts.js').WheelPivot} WheelPivot */
/** @typedef {import('./vehicles/model-parts.js').ModelParts} ModelParts */
/** @typedef {import('./vehicles/index.js').Look} Look */
/** @typedef {import('three/addons/loaders/GLTFLoader.js').GLTF} GLTF */

/** Stride length of the walk cycle in metres (a drawing choice). */
const STRIDE_M = 1.4;
/** Fade-in time of a new agent, seconds. */
export const FADE_S = 0.5;
/** Fade-out time of a wreck that leaves the frame near the player, seconds (design). */
export const WRECK_FADE_S = 0.5;
/** A wreck leaving the frame farther than this from the player is dropped at once, metres (design). */
export const WRECK_FADE_RANGE_M = 60;
/** Most wrecks fading out at once: extra instances on top of the map's agents and actors. */
export const WRECK_FADE_SLOTS = 8;
/** Night factor above which vehicles light their head and tail lamps (design). */
export const LAMPS_FROM_NIGHT = 0.1;
/** Most scripted pedestrians drawn as skinned, animated figures; the rest stay primitive. */
export const MAX_SKINNED_PEDESTRIANS = 8;
/** Shade of a wrecked car (1 is unchanged). */
const WRECK_SHADE = 0.45;
/** Shade of a fallen motorbike. */
const FALLEN_SHADE = 0.8;
/** Debris pieces dropped by one wreck. */
const DEBRIS_PER_WRECK = 3;
/** Nearest vehicles drawn with the near model on a hardware GPU (`renderer.js`). */
export const DETAIL_SLOTS = 20;
/** Extra distance ranks a near vehicle keeps its near model before it turns far again. */
export const DETAIL_HYSTERESIS = 4;
/** Colour of lit brake lamps and indicators (sRGB). */
const BRAKE_LIT = 0xff2a1a;
const INDICATOR_LIT = 0xffa000;
/** Colours of lit head and tail lamps and their glow (sRGB); a tail lamp is much dimmer than a brake lamp. */
const HEAD_LIT = 0xfff1d0;
const TAIL_LIT = 0x64100a;
const HEAD_GLOW = 0xffe2b0;
const TAIL_GLOW = 0x300806;
/** Glow opacity by day (rain only) and at full night. */
const GLOW_DAY = 0.35;
const GLOW_NIGHT = 1;

/**
 * @typedef {object} ActorAssets
 * @property {(path: string) => Promise<GLTF>} loadModel GLB loader.
 * @property {(path: string) => Promise<import('three').Texture>} loadTexture Colour-map loader.
 */

/** @type {ActorAssets} */
const DEFAULT_ASSETS = { loadModel, loadTexture };

/**
 * @typedef {object} ActorOptions
 * @property {number} [detailSlots] Nearest vehicles drawn with the near model (0, the default:
 *   every vehicle draws the far model and no near file is fetched).
 */

/**
 * @typedef {object} ActorViews
 * @property {Group} group Meshes.
 * @property {(prev: Frame | null, frame: Frame, alpha: number, newTick: boolean, night?: number, rain?: boolean) => void} update
 *   Pose every actor; the night factor (0..1, 0 by default) and rain (off by default) light the
 *   head and tail lamps. A tick older than the last one starts over, as `reset` does.
 * @property {() => void} reset Forget accumulated wheel and walk phases, fades and wrecks.
 * @property {() => void} dispose Free resources.
 */

/**
 * One instanced mesh: a model part drawn once per instance written this frame.
 */
class InstancedSet {
  /**
   * @param {string} name Name (`model:part`).
   * @param {BufferGeometry} geometry Geometry (owned).
   * @param {import('three').Material} material Material (shared, not owned).
   * @param {number} capacity Most instances.
   * @param {boolean} look Carries the look attributes (`lookA`, `lookB`).
   */
  constructor(name, geometry, material, capacity, look) {
    this.capacity = capacity;
    this.look = look;
    this.n = 0;
    this.warned = false;
    this.lookA = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.lookB = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.lookA.setUsage(DynamicDrawUsage);
    this.lookB.setUsage(DynamicDrawUsage);
    this.mesh = new InstancedMesh(this.prepare(geometry), material, capacity);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = look;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /**
   * Adds the look attributes to a geometry.
   * @param {BufferGeometry} geometry Geometry.
   * @returns {BufferGeometry} Same geometry.
   */
  prepare(geometry) {
    if (this.look) {
      geometry.setAttribute('lookA', this.lookA);
      geometry.setAttribute('lookB', this.lookB);
    }
    return geometry;
  }

  /**
   * Whether the geometry has anything to draw.
   * @returns {boolean} Drawable.
   */
  get drawable() {
    return (this.mesh.geometry.getAttribute('position')?.count ?? 0) > 0;
  }

  /**
   * Replaces the geometry (a model finished loading) and optionally the material.
   * @param {BufferGeometry} geometry New geometry (owned).
   * @param {import('three').Material} [material] New material.
   */
  setGeometry(geometry, material) {
    const old = this.mesh.geometry;
    this.mesh.geometry = this.prepare(geometry);
    old.dispose();
    if (material) this.mesh.material = material;
  }

  begin() {
    this.n = 0;
  }

  /**
   * Writes one instance.
   * @param {Matrix4} matrix World matrix.
   * @param {[number, number, number]} a Body paint (linear RGB or the keep sentinel).
   * @param {number} shade Shade.
   * @param {[number, number, number]} b Second paint.
   */
  push(matrix, a, shade, b) {
    if (this.n >= this.capacity) {
      if (!this.warned) console.error(`Actors: more than ${this.capacity} instances of ${this.mesh.name}; the rest are not drawn.`);
      this.warned = true;
      return;
    }
    const i = this.n;
    this.mesh.setMatrixAt(i, matrix);
    if (this.look) {
      this.lookA.setXYZW(i, a[0], a[1], a[2], shade);
      this.lookB.setXYZ(i, b[0], b[1], b[2]);
    }
    this.n += 1;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0 && this.drawable;
    if (this.n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.look) {
        this.lookA.needsUpdate = true;
        this.lookB.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/**
 * Body of a car model key: its fit box, wheel set and pivots, swapped from the box car when the
 * GLB loads.
 * @typedef {object} CarState
 * @property {InstancedSet} body Body set.
 * @property {boolean} loaded The GLB has loaded (until then the box car stands in).
 * @property {import('three').Box3} box Model bounds in native units.
 * @property {string} wheelSet Wheel set name.
 * @property {WheelPivot[]} pivots Wheel pivots in native units.
 * @property {number} wheelRadius Native wheel radius (for spin).
 * @property {[number, number, number] | null} unitWheelScale Native unit-wheel scale (width,
 *   radius, radius) of the box car, or null for a GLB wheel mesh.
 */

/**
 * Per-id state kept between frames.
 * @typedef {object} AgentState
 * @property {Look} look Look.
 * @property {number} lookKey `variant` and model the look was resolved for.
 * @property {[number, number, number]} paintA Linear RGB of `look.paintA`, kept with the look.
 * @property {[number, number, number]} paintB Linear RGB of `look.paintB`, kept with the look.
 * @property {number} distance Distance travelled, metres (wheel spin).
 * @property {number} fadeFrom Frame time the fade-in started; -Infinity for no fade.
 * @property {number} sign ±1 from the id: side a wreck tilts or falls to.
 * @property {{x: number, z: number} | null} wreck Where it crashed or fell.
 * @property {ActorPose | null} last Copy of the last pose while crashed or fallen, for the fade-out
 *   once it leaves the frame; null otherwise.
 * @property {number} walk Walk phase (pedestrians).
 * @property {boolean} near Drawn with the near model (one of the nearest vehicles).
 * @property {number} d2 Squared distance to the player at the last ranking.
 */

/**
 * A wreck that left the frame and is fading out.
 * @typedef {object} FadingWreck
 * @property {ActorPose} pose Last pose.
 * @property {AgentState} st State.
 * @property {number} from Frame time it left.
 */

/**
 * Lamp positions `[x, y, z]` per role in metres in the vehicle frame (left +X, front +Z).
 * @typedef {object} LampTable
 * @property {number[][]} head Head lamps.
 * @property {number[][]} brake Brake lamps, also the tail lamps.
 * @property {number[][]} left Left indicators.
 * @property {number[][]} right Right indicators.
 */

/**
 * Builds the actor views of a map.
 * @param {GameMap} map Map.
 * @param {ActorOptions} [options] Options.
 * @returns {ActorViews} Views.
 */
export function buildActors(map, options) {
  return createActorViews(map, DEFAULT_ASSETS, options);
}

/**
 * Builds the actor views of a map with the given asset loaders (tests pass file loaders).
 * @param {GameMap} map Map.
 * @param {ActorAssets} assets Loaders.
 * @param {ActorOptions} [options] Options.
 * @returns {ActorViews} Views.
 */
export function createActorViews(map, assets, { detailSlots = 0 } = {}) {
  const group = new Group();
  group.name = 'actors';
  const vehicles = new Group();
  vehicles.name = 'vehicles';
  group.add(vehicles);
  const capacity = Math.max(1, (map.traffic?.maxAgents ?? 0) + map.actors.length) + WRECK_FADE_SLOTS;
  let disposed = false;

  /**
   * Logs a failed load; the stand-in stays.
   * @param {string} what What failed.
   * @returns {(err: unknown) => void} Handler.
   */
  const failed = (what) => (err) => {
    console.error(`${what}: ${err instanceof Error ? err.message : String(err)}; keeping the stand-in.`);
  };

  const palette = createLookMaterial();
  const vehiclePalette = createLookMaterial({ roughness: 0.5 });
  for (const [material, path] of /** @type {const} */ ([
    [palette, PALETTE_TEXTURE],
    [vehiclePalette, VEHICLE_PALETTE],
  ])) {
    assets
      .loadTexture(path)
      .then((t) => {
        material.map = t;
        material.needsUpdate = true;
      })
      .catch(failed(`Texture ${path}`));
  }
  // Brake lamps ignore fog as the tail lamps do, or a braking car would turn darker in rain.
  const brakeMaterial = new MeshBasicMaterial({ color: BRAKE_LIT, side: DoubleSide, toneMapped: false, fog: false });
  // Transparent only to be drawn after the glows, which are transparent too (`renderOrder`).
  const indicatorMaterial = new MeshBasicMaterial({ color: INDICATOR_LIT, side: DoubleSide, transparent: true, toneMapped: false, fog: false });
  const headMaterial = new MeshBasicMaterial({ color: HEAD_LIT, toneMapped: false, fog: false });
  const tailMaterial = new MeshBasicMaterial({ color: TAIL_LIT, toneMapped: false, fog: false });
  const glowMap = glowTexture();
  const glowMaterials = [HEAD_GLOW, TAIL_GLOW].map(
    (color) =>
      new MeshBasicMaterial({ color, map: glowMap, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false }),
  );
  // Blended normally: added to the white head glow, orange would only turn whiter.
  const indicatorGlowMaterial = new MeshBasicMaterial({ color: INDICATOR_LIT, map: glowMap, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  const lampQuad = new PlaneGeometry(1, 1);

  /** @type {Map<string, InstancedSet>} */
  const sets = new Map();
  /**
   * The set of a name, created on first use.
   * @param {string} name Name.
   * @param {() => BufferGeometry} geometry Initial geometry.
   * @param {import('three').Material} material Material.
   * @param {number} perAgent Instances per agent.
   * @param {boolean} [look] Look attributes (false for lamps).
   * @param {number} [renderOrder] Draw order within the transparent pass.
   * @returns {InstancedSet} Set.
   */
  const set = (name, geometry, material, perAgent, look = true, renderOrder = 0) => {
    let s = sets.get(name);
    if (!s) {
      s = new InstancedSet(name, geometry(), material, capacity * perAgent, look);
      s.mesh.renderOrder = renderOrder;
      sets.set(name, s);
      vehicles.add(s.mesh);
    }
    return s;
  };
  const unitWheels = () => set('wheel:unit', unitWheel, palette, 6);

  /**
   * The shared wheel set of a loaded model's wheel geometry: models with the same wheel mesh
   * draw into one set. Disposes the geometry when an equal one already has a set.
   * @param {BufferGeometry} wheel Wheel geometry.
   * @param {boolean} near The wheel of a near model.
   * @returns {string} Wheel set name.
   */
  const wheelSetOf = (wheel, near) => {
    const name = `wheel:${wheelFingerprint(wheel)}${near ? ':near' : ''}`;
    set(name, () => wheel, vehiclePalette, 4);
    if (sets.get(name)?.mesh.geometry !== wheel) wheel.dispose();
    return name;
  };

  /** @type {Map<string, CarState>} */
  const cars = new Map();
  /**
   * State of a car body at one detail level, created (and its GLB requested) on first use.
   * @param {string} key `CAR_BODIES` key.
   * @param {boolean} near The near model.
   * @returns {CarState} State.
   */
  const carState = (key, near) => {
    const id = near ? `${key}:near` : key;
    const known = cars.get(id);
    if (known) return known;
    const spec = CAR_BODIES[key];
    const glb = near ? spec.glb : (spec.far ?? spec.glb);
    const box = boxCarParts();
    const state = /** @type {CarState} */ ({
      body: set(`car:${id}`, () => box.body, palette, 1),
      loaded: false,
      box: box.box,
      wheelSet: 'wheel:unit',
      pivots: box.pivots,
      wheelRadius: box.wheelRadius,
      unitWheelScale: [box.wheelWidth, box.wheelRadius, box.wheelRadius],
    });
    cars.set(id, state);
    assets
      .loadModel(glb)
      .then((gltf) => {
        if (disposed) return;
        const parts = modelParts(gltf, spec.paint, CAR_WHEELS);
        state.body.setGeometry(parts.body, vehiclePalette);
        state.box = parts.box;
        state.loaded = true;
        if (parts.wheel) {
          state.wheelSet = wheelSetOf(parts.wheel, near);
          state.pivots = parts.pivots;
          state.wheelRadius = Math.max(0.05, parts.pivots[0].y);
          state.unitWheelScale = null;
        } else {
          state.pivots = [];
        }
      })
      .catch(failed(`Model ${glb}`));
    return state;
  };
  /**
   * The car body to draw: the near model when asked for and loaded (requested on first use),
   * else the far model.
   * @param {string} key `CAR_BODIES` key.
   * @param {boolean} near Near wanted.
   * @returns {CarState} State.
   */
  const carOf = (key, near) => {
    if (near) {
      const state = carState(key, true);
      if (state.loaded) return state;
    }
    return carState(key, false);
  };

  // Motorbikes, passengers, fallen bikes and the lying rider. Bike geometry is drawn at once;
  // riders join it when their character loads.
  const bikes = new Map(MOTORBIKE_TYPES.map((type) => [type, buildMotorbike(type)]));

  /**
   * A swap-in vehicle model: its parts once the GLB loaded, null before and after a failure.
   * @typedef {object} SwapState
   * @property {ModelParts | null} parts Loaded parts (owned).
   * @property {string | null} wheelSet Wheel set of the loaded wheels.
   * @property {Promise<ModelParts | null>} settled Resolves with the parts, or null on a failure.
   * @property {(() => void)[]} waiting Sets to swap once the parts are ready.
   */
  /** @type {Map<string, SwapState>} */
  const swaps = new Map();
  /**
   * The swap-in model of a key at one detail level, requested on first use.
   * @param {string} key `SWAP_BODIES` key.
   * @param {boolean} [near] The near model.
   * @returns {SwapState} State.
   */
  const swapState = (key, near = false) => {
    const id = near ? `${key}:near` : key;
    const known = swaps.get(id);
    if (known) return known;
    const spec = SWAP_BODIES[key];
    const glb = near ? spec.glb : (spec.far ?? spec.glb);
    const wheelNodes = key === 'bus' ? CAR_WHEELS : BIKE_WHEELS;
    /** @type {SwapState} */
    const state = { parts: null, wheelSet: null, settled: Promise.resolve(null), waiting: [] };
    state.settled = assets
      .loadModel(glb)
      .then((gltf) => {
        if (disposed) return null;
        const parts = modelParts(gltf, spec.paint, wheelNodes);
        if (!parts.wheel) throw new Error(`${glb} lacks its wheel nodes`);
        state.parts = parts;
        state.wheelSet = wheelSetOf(parts.wheel, near);
        for (const swap of state.waiting) swap();
        state.waiting.length = 0;
        return parts;
      })
      .catch((err) => {
        failed(`Model ${glb}`)(err);
        return null;
      });
    swaps.set(id, state);
    return state;
  };
  /**
   * Loaded parts of a swap-in model, or null while it loads or after a failure.
   * @param {string} key `SWAP_BODIES` key.
   * @param {boolean} [near] The near model.
   * @returns {ModelParts | null} Parts.
   */
  const swapParts = (key, near = false) => swapState(key, near).parts;
  /**
   * Whether a swap-in model draws at the near level: near wanted and its parts loaded (requested
   * on first use). Never touches the near model when not wanted.
   * @param {string} key `SWAP_BODIES` key.
   * @param {boolean} near Near wanted.
   * @returns {boolean} Draw near.
   */
  const swapNear = (key, near) => near && swapParts(key, true) !== null;
  /**
   * A set drawn with a key's vehicle model once it loads, and with the procedural stand-in until
   * then (or for good when it fails). The set owns a copy of the body.
   * @param {string} name Set name.
   * @param {string} key `SWAP_BODIES` key.
   * @param {() => BufferGeometry} standIn Stand-in geometry.
   * @param {boolean} [near] Draw the near model.
   * @returns {InstancedSet} Set.
   */
  const swapSet = (name, key, standIn, near = false) => {
    const existing = sets.get(name);
    if (existing) return existing;
    const s = set(name, standIn, palette, 1);
    const state = swapState(key, near);
    const swap = () => s.setGeometry(/** @type {ModelParts} */ (state.parts).body.clone(), vehiclePalette);
    if (state.parts) swap();
    else state.waiting.push(swap);
    return s;
  };
  /**
   * A rider baked onto a motorbike model's anchor once both the model and the character load,
   * empty until then. When the model fails, the procedural point stays. Near and far models
   * share their anchors, so one baked rider serves both.
   * @param {string} name Set name.
   * @param {import('./vehicles/motorbike.js').MotorbikeType} type Type.
   * @param {string} character Character GLB.
   * @param {'drive' | 'sit'} clip Pose clip.
   * @param {'seat' | 'pillion'} anchor Anchor node.
   * @returns {InstancedSet} Set.
   */
  const bakedSet = (name, type, character, clip, anchor) => {
    const existing = sets.get(name);
    if (existing) return existing;
    const s = set(name, () => new BufferGeometry(), palette, 1);
    const bike = /** @type {import('./vehicles/motorbike.js').MotorbikeModel} */ (bikes.get(type));
    Promise.all([swapState(type).settled, assets.loadModel(character)])
      .then(([parts, gltf]) => {
        if (disposed) return;
        s.setGeometry(bakeRider(gltf, clip, parts?.anchors[anchor] ?? bike[anchor], bike.legPitch));
      })
      .catch(failed(`Rider ${character}`));
    return s;
  };
  /**
   * Rider-only set of a motorbike model and rider.
   * @param {import('./vehicles/motorbike.js').MotorbikeType} type Type.
   * @param {number} rider Rider index.
   * @returns {InstancedSet} Set.
   */
  const riderSet = (type, rider) => bakedSet(`rider:${type}:${rider}`, type, RIDERS[rider], 'drive', 'seat');
  /**
   * Set of a ridden procedural motorbike type and rider.
   * @param {import('./vehicles/motorbike.js').MotorbikeType} type Type.
   * @param {number} rider Rider index.
   * @returns {InstancedSet} Set.
   */
  const riddenSet = (type, rider) => {
    const name = `bike:${type}:${rider}`;
    const existing = sets.get(name);
    if (existing) return existing;
    const s = set(name, () => buildMotorbike(type).body, palette, 1);
    const bike = /** @type {import('./vehicles/motorbike.js').MotorbikeModel} */ (bikes.get(type));
    assets
      .loadModel(RIDERS[rider])
      .then((gltf) => {
        if (disposed) return;
        s.setGeometry(merge([buildMotorbike(type).body, bakeRider(gltf, 'drive', bike.seat, bike.legPitch)]));
      })
      .catch(failed(`Rider ${RIDERS[rider]}`));
    return s;
  };
  /**
   * Passenger set of a motorbike type.
   * @param {import('./vehicles/motorbike.js').MotorbikeType} type Type.
   * @returns {InstancedSet} Set.
   */
  const pillionSet = (type) => bakedSet(`pillion:${type}`, type, PASSENGER, 'sit', 'pillion');
  /** @returns {InstancedSet} Lying rider set (empty until the character loads). */
  const lyingSet = () => {
    const existing = sets.get('rider:fallen');
    if (existing) return existing;
    const s = set('rider:fallen', () => new BufferGeometry(), palette, 1);
    assets
      .loadModel(RIDERS[0])
      .then((gltf) => {
        if (disposed) return;
        s.setGeometry(bakeFallenRider(gltf));
      })
      .catch(failed(`Rider ${RIDERS[0]}`));
    return s;
  };
  const bus = buildBus();
  /**
   * @param {boolean} near Near model.
   * @returns {InstancedSet} Bus set.
   */
  const busSet = (near) => swapSet(near ? 'bus:near' : 'bus', 'bus', () => buildBus().body, near);

  /** @type {{set: () => InstancedSet, box: import('three').Box3 | null}[]} */
  const debris = DEBRIS.map((spec, i) => {
    const entry = {
      box: /** @type {import('three').Box3 | null} */ (null),
      set: () => {
        const name = `debris:${i}`;
        const existing = sets.get(name);
        if (existing) return existing;
        const s = set(name, () => new BufferGeometry(), vehiclePalette, 1);
        assets
          .loadModel(spec.glb)
          .then((gltf) => {
            if (disposed) return;
            const parts = modelParts(gltf, spec.paint, []);
            entry.box = parts.box;
            s.setGeometry(parts.body);
          })
          .catch(failed(`Debris ${spec.glb}`));
        return s;
      },
    };
    return entry;
  });

  const brakeLamps = () => set('lamp:brake', () => lampQuad.clone(), brakeMaterial, 2, false);
  const indicatorLamps = () => set('lamp:indicator', () => lampQuad.clone(), indicatorMaterial, 4, false, 2);
  const indicatorGlows = () => set('lamp:indicator-glow', () => lampQuad.clone(), indicatorGlowMaterial, 4, false, 1);
  const headLamps = () => set('lamp:head', () => lampQuad.clone(), headMaterial, 2, false);
  const tailLamps = () => set('lamp:tail', () => lampQuad.clone(), tailMaterial, 2, false);
  const headGlows = () => set('lamp:head-glow', () => lampQuad.clone(), glowMaterials[0], 2, false);
  const tailGlows = () => set('lamp:tail-glow', () => lampQuad.clone(), glowMaterials[1], 2, false);

  // Scripted pedestrians: one view each, the first few skinned.
  /** @type {Map<string, import('./vehicle-view.js').PedestrianView>} */
  const pedestrians = new Map();
  let walkers = 0;
  for (const actor of map.actors) {
    if (actor.kind !== 'pedestrian') continue;
    const character = walkers < MAX_SKINNED_PEDESTRIANS ? WALKERS[walkers % WALKERS.length] : null;
    walkers += 1;
    const view = createPedestrianView(actorModel(actor.model, 'pedestrian'), actor.lengthM, actor.widthM, {
      character,
      load: assets.loadModel,
    });
    group.add(view.root);
    pedestrians.set(actor.id, view);
  }

  /** @type {Map<string, AgentState>} */
  const agents = new Map();
  /** @type {Set<string>} */
  const seen = new Set();
  let fresh = true;
  /** @type {FadingWreck[]} Wrecks fading out, oldest first; at most `WRECK_FADE_SLOTS`. */
  const fading = [];
  let lastTick = -Infinity;
  /** Head and tail lamps are lit this frame. */
  let lampsOn = false;

  // Scratch objects.
  const base = new Matrix4();
  const m = new Matrix4();
  const part = new Matrix4();
  const frameM = new Matrix4();
  const bodyM = new Matrix4();
  const c3 = new Vector3();
  const q = new Quaternion();
  const v = new Vector3();
  const s3 = new Vector3();
  const Y = new Vector3(0, 1, 0);
  const white = /** @type {[number, number, number]} */ ([1, 1, 1]);
  const keep = lookRgb(null);
  const sides = [1, -1];
  const drawPose = { x: 0, y: 0, z: 0, heading: 0 };
  /** @type {LampTable} */
  const carLampsAt = {
    head: [
      [0, 0, 0],
      [0, 0, 0],
    ],
    brake: [
      [0, 0, 0],
      [0, 0, 0],
    ],
    left: [
      [0, 0, 0],
      [0, 0, 0],
    ],
    right: [
      [0, 0, 0],
      [0, 0, 0],
    ],
  };

  /**
   * State of a pose, created on its first frame.
   * @param {ActorPose} pose Pose.
   * @param {number} t Frame time.
   * @returns {AgentState} State.
   */
  const stateOf = (pose, t) => {
    const key = pose.variant * 7919 + hashId(pose.model);
    let st = agents.get(pose.id);
    if (!st) {
      const look = resolveLook(pose);
      st = {
        look,
        lookKey: key,
        paintA: lookRgb(look.paintA),
        paintB: lookRgb(look.paintB),
        distance: 0,
        fadeFrom: fresh ? -Infinity : t,
        sign: hashId(pose.id) % 2 === 0 ? 1 : -1,
        wreck: null,
        last: null,
        walk: 0,
        near: false,
        d2: 0,
      };
      agents.set(pose.id, st);
    } else if (st.lookKey !== key) {
      st.look = resolveLook(pose);
      st.lookKey = key;
      st.paintA = lookRgb(st.look.paintA);
      st.paintB = lookRgb(st.look.paintB);
    }
    return st;
  };

  /**
   * Base matrix of a pose: ground position, heading, an optional roll and pitch, the vehicle
   * frame turn and the fade scale.
   * @param {DrawPose} draw Draw pose.
   * @param {number} roll Roll about the forward axis (positive lifts the left side).
   * @param {number} pitch Pitch (positive lifts the nose).
   * @param {number} lift Height above the ground.
   * @param {number} fade Scale 0..1.
   * @returns {Matrix4} `base`.
   */
  const baseMatrix = (draw, roll, pitch, lift, fade) => {
    base.makeRotationY(headingToYaw(draw.heading));
    if (roll !== 0 || pitch !== 0) base.multiply(m.makeRotationX(roll)).multiply(m.makeRotationZ(pitch));
    base.multiply(m.makeRotationY(MODEL_YAW));
    base.setPosition(draw.x, lift, draw.z);
    return base.multiply(m.makeScale(fade, fade, fade));
  };

  /**
   * Writes a lamp quad.
   * @param {InstancedSet} target Lamp set.
   * @param {Matrix4} frame Model frame in metres (vehicle frame axes).
   * @param {number} x Left.
   * @param {number} y Height.
   * @param {number} z Along.
   * @param {number} w Quad width.
   * @param {number} h Quad height.
   */
  const lamp = (target, frame, x, y, z, w, h) => {
    q.setFromAxisAngle(Y, z < 0 ? Math.PI : 0);
    part.compose(v.set(x, y, z), q, s3.set(w, h, 1));
    target.push(m.multiplyMatrices(frame, part), white, 1, white);
  };

  /**
   * Draws a lit indicator, with its glow while the head and tail lamps are lit.
   * @param {Matrix4} frame Model frame in metres.
   * @param {number[]} p Position.
   * @param {number} size Lamp size factor.
   */
  const indicator = (frame, p, size) => {
    lamp(indicatorLamps(), frame, p[0], p[1], p[2], 0.12 * size, 0.08 * size);
    if (!lampsOn) return;
    const z = p[2] + (p[2] < 0 ? -1 : 1) * GLOW_OFFSET_M;
    lamp(indicatorGlows(), frame, p[0], p[1], z, INDICATOR_GLOW_M * size, INDICATOR_GLOW_M * size);
  };

  /**
   * Draws the lamps of a pose from metre positions in its model frame.
   * @param {ActorPose} pose Pose.
   * @param {Matrix4} frame Model frame in metres.
   * @param {LampTable} at Lamp positions.
   * @param {number} size Lamp size factor.
   * @param {number} t Frame time.
   */
  const lamps = (pose, frame, at, size, t) => {
    const lit = pose.lights;
    if (lit.brake) for (const p of at.brake) lamp(brakeLamps(), frame, p[0], p[1], p[2], 0.28 * size, 0.13 * size);
    if (lampsOn) {
      for (const p of at.head) {
        lamp(headLamps(), frame, p[0], p[1], p[2], 0.3 * size, 0.15 * size);
        lamp(headGlows(), frame, p[0], p[1], p[2] + GLOW_OFFSET_M, HEAD_GLOW_M * size, HEAD_GLOW_M * size);
      }
      for (const p of at.brake) {
        // A lit brake lamp covers its tail lamp.
        if (!lit.brake) lamp(tailLamps(), frame, p[0], p[1], p[2], 0.28 * size, 0.13 * size);
        lamp(tailGlows(), frame, p[0], p[1], p[2] - GLOW_OFFSET_M, TAIL_GLOW_M * size, TAIL_GLOW_M * size);
      }
    }
    const blink = blinkOn(t);
    if (blink && lit.left) for (const p of at.left) indicator(frame, p, size);
    if (blink && lit.right) for (const p of at.right) indicator(frame, p, size);
  };

  /**
   * Car lamp positions in metres for a footprint and body height, written into one reused table
   * that `lamps` reads at once.
   * @param {number} L Length.
   * @param {number} W Width.
   * @param {number} H Body height.
   * @returns {LampTable} Positions.
   */
  const carLamps = (L, W, H) => carLampPositions(L, W, H, carLampsAt);

  /**
   * Draws the wheels of a loaded vehicle model around its pivots.
   * @param {ModelParts} parts Loaded parts.
   * @param {string} wheelSet Wheel set name.
   * @param {Matrix4} frame Model frame (native units).
   * @param {number} spin Distance over native radius 1: each wheel turns by `spin / radius`.
   * @param {[number, number, number]} paint Body paint (wheels have no paint texels).
   * @param {number} shade Shade.
   */
  const modelWheels = (parts, wheelSet, frame, spin, paint, shade) => {
    const wheels = /** @type {InstancedSet} */ (sets.get(wheelSet));
    for (const p of parts.pivots) {
      const angle = spin / Math.max(0.05, p.y);
      part.copy(frame).multiply(m.makeTranslation(p.x, p.y, p.z));
      if (p.right) part.multiply(m.makeRotationY(Math.PI));
      part.multiply(m.makeRotationX(p.right ? -angle : angle));
      wheels.push(part, paint, shade, white);
    }
  };

  /**
   * Draws a car body (or its box-car stand-in) with its wheels and lamps.
   * @param {ActorPose} pose Pose.
   * @param {AgentState} st State.
   * @param {DrawPose} draw Draw pose.
   * @param {number} fade Fade scale.
   * @param {number} t Frame time.
   */
  const drawCar = (pose, st, draw, fade, t) => {
    const k = carOf(st.look.body, st.near);
    const size = k.box.getSize(v);
    const sx = pose.widthM / size.x;
    const sz = pose.lengthM / size.z;
    const sy = Math.sqrt(sx * sz);
    const height = size.y * sy;
    const centre = k.box.getCenter(c3);
    const crashed = pose.state === 'crashed';
    const metres = frameM.copy(baseMatrix(draw, crashed ? 0.07 * st.sign : 0, crashed ? -0.03 : 0, 0, fade));
    const body = bodyM
      .copy(metres)
      .multiply(m.makeScale(sx, sy, sz))
      .multiply(m.makeTranslation(-centre.x, -k.box.min.y, -centre.z));
    const paint = st.paintA;
    const shade = crashed ? WRECK_SHADE : 1;
    k.body.push(body, paint, shade, white);
    const wheels = /** @type {InstancedSet} */ (sets.get(k.wheelSet) ?? unitWheels());
    const spin = crashed ? 0 : st.distance / (k.wheelRadius * sy);
    for (const p of k.pivots) {
      part.copy(body).multiply(m.makeTranslation(p.x, p.y, p.z));
      if (p.right) part.multiply(m.makeRotationY(Math.PI));
      part.multiply(m.makeRotationX(p.right ? -spin : spin));
      if (k.unitWheelScale) part.multiply(m.makeScale(...k.unitWheelScale));
      wheels.push(part, paint, shade, white);
    }
    if (!crashed) lamps(pose, metres, carLamps(pose.lengthM, pose.widthM, height), 1, t);
  };

  /**
   * Draws a motorbike with its rider, passenger and lamps, or lying on its side when fallen.
   * @param {ActorPose} pose Pose.
   * @param {AgentState} st State.
   * @param {DrawPose} draw Draw pose.
   * @param {number} fade Fade scale.
   * @param {number} t Frame time.
   */
  const drawBike = (pose, st, draw, fade, t) => {
    const type = /** @type {import('./vehicles/motorbike.js').MotorbikeType} */ (st.look.body);
    const bike = /** @type {import('./vehicles/motorbike.js').MotorbikeModel} */ (bikes.get(type));
    const k = pose.lengthM / MOTORBIKE_LENGTH_M;
    const fallen = pose.state === 'fallen';
    const paintA = st.paintA;
    const paintB = st.paintB;
    const scaled = bodyM.copy(baseMatrix(draw, fallen ? (Math.PI / 2) * st.sign : 0, 0, fallen ? 0.2 * k : 0, fade)).multiply(m.makeScale(k, k, k));
    const shade = fallen ? FALLEN_SHADE : 1;
    const near = !fallen && swapNear(type, st.near);
    const model = swapParts(type, near);
    if (fallen) {
      swapSet(`fallen:${type}`, type, () => buildMotorbike(type).body).push(scaled, paintA, shade, paintB);
      // The rider lies a body length ahead, turned by the id.
      const lying = baseMatrix(draw, 0, 0, 0, fade).multiply(m.makeTranslation(-0.6 * st.sign, 0, 1.3)).multiply(m.makeRotationY(0.8 * st.sign));
      lyingSet().push(lying, paintA, 1, paintB);
    } else if (model) {
      swapSet(`bike-body:${type}${near ? ':near' : ''}`, type, () => new BufferGeometry(), near).push(scaled, paintA, 1, paintB);
      riderSet(type, st.look.rider).push(scaled, paintA, 1, paintB);
    } else {
      riddenSet(type, st.look.rider).push(scaled, paintA, 1, paintB);
      // Bake the rider for the vehicle model now, so it rides from the model's first frame.
      riderSet(type, st.look.rider);
    }
    if (!fallen && st.look.passenger) pillionSet(type).push(scaled, paintA, 1, paintB);
    const spin = fallen ? 0 : st.distance / k;
    if (model) {
      modelWheels(model, /** @type {string} */ (swapState(type, near).wheelSet), scaled, spin, paintA, shade);
    } else {
      const wheels = unitWheels();
      for (const w of bike.wheels) {
        part.copy(scaled).multiply(m.makeTranslation(0, w.radius, w.z)).multiply(m.makeRotationX(spin / w.radius)).multiply(m.makeScale(w.width, w.radius, w.radius));
        wheels.push(part, paintA, shade, paintB);
      }
    }
    if (!fallen) lamps(pose, scaled, bike.lamps, 0.5, t);
  };

  /**
   * Draws the bus.
   * @param {ActorPose} pose Pose.
   * @param {AgentState} st State.
   * @param {DrawPose} draw Draw pose.
   * @param {number} fade Fade scale.
   * @param {number} t Frame time.
   */
  const drawBus = (pose, st, draw, fade, t) => {
    const crashed = pose.state === 'crashed';
    const fit = bodyM
      .copy(baseMatrix(draw, crashed ? 0.04 * st.sign : 0, 0, 0, fade))
      .multiply(m.makeScale(pose.widthM / BUS_SIZE.widthM, 1, pose.lengthM / BUS_SIZE.lengthM));
    const shade = crashed ? WRECK_SHADE : 1;
    const near = swapNear('bus', st.near);
    busSet(near).push(fit, keep, shade, keep);
    const spin = crashed ? 0 : st.distance;
    const model = swapParts('bus', near);
    if (model) {
      modelWheels(model, /** @type {string} */ (swapState('bus', near).wheelSet), fit, spin, keep, shade);
    } else {
      const wheels = unitWheels();
      for (const w of bus.wheels) {
        for (const side of sides) {
          const x = side * (BUS_SIZE.widthM / 2 - w.width / 2 - 0.04);
          part.copy(fit).multiply(m.makeTranslation(x, w.radius, w.z)).multiply(m.makeRotationX(spin / w.radius)).multiply(m.makeScale(w.width, w.radius, w.radius));
          wheels.push(part, keep, shade, keep);
        }
      }
    }
    if (!crashed) lamps(pose, fit, bus.lamps, 1, t);
  };

  /**
   * Draws the debris of a wreck around the point where it happened, in the wreck's paint.
   * @param {string} id Wreck id.
   * @param {{x: number, z: number}} at Wreck point.
   * @param {[number, number, number]} paint Body paint of the wreck (or the keep sentinel).
   * @param {number} scale Scale 0..1 about each piece's ground point.
   */
  const drawDebris = (id, at, paint, scale) => {
    const seed = hashId(`${id}:debris`);
    for (let j = 0; j < DEBRIS_PER_WRECK; j += 1) {
      const d = debris[j % debris.length];
      const target = d.set();
      const h = Math.imul(seed + j * 0x9e3779b1, 0x85ebca6b) >>> 0;
      const angle = ((h & 0xffff) / 0x10000) * Math.PI * 2;
      const r = 0.8 + ((h >>> 16) / 0x10000) * 1.6;
      const minY = d.box ? d.box.min.y : 0;
      q.setFromAxisAngle(Y, angle * 1.7);
      part.compose(v.set(at.x + Math.cos(angle) * r, -minY * scale, at.z + Math.sin(angle) * r), q, s3.set(scale, scale, scale));
      target.push(part, paint, 1, keep);
    }
  };

  /** @type {AgentState[]} Vehicles of the current tick, for the distance ranking. */
  const ranked = [];
  /**
   * Picks the vehicles drawn near: ranks this tick's vehicles by distance to the player.
   * @param {Frame} frame Frame.
   */
  const rankDetail = (frame) => {
    ranked.length = 0;
    const ex = frame.ego.pos.x;
    const ez = frame.ego.pos.z;
    for (const pose of frame.actors) {
      if (pose.kind === 'pedestrian') continue;
      const st = stateOf(pose, frame.t);
      st.d2 = (pose.pos.x - ex) ** 2 + (pose.pos.z - ez) ** 2;
      ranked.push(st);
    }
    ranked.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < ranked.length; i += 1) {
      if (i < detailSlots) ranked[i].near = true;
      else if (i >= detailSlots + DETAIL_HYSTERESIS) ranked[i].near = false;
    }
  };

  /**
   * Draws a vehicle pose by its family, with the debris of a wreck.
   * @param {ActorPose} pose Pose.
   * @param {AgentState} st State.
   * @param {DrawPose} draw Draw pose.
   * @param {number} scale Vehicle scale 0..1 (fade in or out).
   * @param {number} debrisScale Debris scale 0..1.
   * @param {number} t Frame time.
   */
  const drawVehicle = (pose, st, draw, scale, debrisScale, t) => {
    if (st.look.family === 'bike') drawBike(pose, st, draw, scale, t);
    else if (st.look.family === 'bus') drawBus(pose, st, draw, scale, t);
    else drawCar(pose, st, draw, scale, t);
    if (st.wreck) drawDebris(pose.id, st.wreck, st.paintA, debrisScale);
  };

  /**
   * Forgets the ids that left the frame; a wreck that left near the player starts fading out.
   * @param {Frame} frame Frame of a new tick.
   */
  const dropLeft = (frame) => {
    for (const [id, st] of agents) {
      if (seen.has(id)) continue;
      agents.delete(id);
      const pose = st.last;
      if (!pose || Math.hypot(pose.pos.x - frame.ego.pos.x, pose.pos.z - frame.ego.pos.z) > WRECK_FADE_RANGE_M) continue;
      if (fading.length >= WRECK_FADE_SLOTS) fading.shift();
      fading.push({ pose, st, from: frame.t });
    }
  };

  /**
   * Draws the fading wrecks and drops the finished ones.
   * @param {number} t Frame time.
   */
  const drawFading = (t) => {
    for (let i = fading.length - 1; i >= 0; i -= 1) {
      const { pose, st, from } = fading[i];
      const u = Math.max(0, (t - from) / WRECK_FADE_S);
      if (u >= 1) {
        fading.splice(i, 1);
        continue;
      }
      const scale = Math.max(1e-3, 1 - smooth(u));
      drawPose.x = pose.pos.x;
      drawPose.y = 0;
      drawPose.z = pose.pos.z;
      drawPose.heading = pose.heading;
      drawVehicle(pose, st, drawPose, scale, scale, t);
    }
  };

  /** Forgets every id and fading wreck, and draws nothing until the next update. */
  const reset = () => {
    agents.clear();
    seen.clear();
    fading.length = 0;
    fresh = true;
    lastTick = -Infinity;
    for (const s of sets.values()) {
      s.begin();
      s.end();
    }
  };

  return {
    group,
    update(prev, frame, alpha, newTick, night = 0, rain = false) {
      const t = frame.t;
      if (frame.tick < lastTick) reset();
      lastTick = frame.tick;
      lampsOn = rain || night > LAMPS_FROM_NIGHT;
      for (const material of glowMaterials) material.opacity = GLOW_DAY + (GLOW_NIGHT - GLOW_DAY) * Math.min(1, Math.max(0, night));
      if (newTick) seen.clear();
      if (newTick && detailSlots > 0) rankDetail(frame);
      for (const s of sets.values()) s.begin();
      for (const pose of frame.actors) {
        const st = stateOf(pose, t);
        if (newTick) {
          seen.add(pose.id);
          st.distance += pose.speed * DT;
          if (pose.kind === 'pedestrian') st.walk += (pose.speed * DT * 2 * Math.PI) / STRIDE_M;
          const wrecked = pose.state === 'crashed' || pose.state === 'fallen';
          if (wrecked && !st.wreck) st.wreck = { x: pose.pos.x, z: pose.pos.z };
          st.last = wrecked ? { ...pose, pos: { ...pose.pos } } : null;
          if (pose.state === 'moving') st.wreck = null;
        }
        const draw = interpolateActor(prev, frame, pose, alpha, drawPose);
        if (pose.kind === 'pedestrian') {
          pedestrians.get(pose.id)?.update(draw, pose.speed > 0 ? st.walk : 0, t);
          continue;
        }
        const fade = Math.max(1e-3, smooth(Math.min(1, Math.max(0, (t - st.fadeFrom) / FADE_S))));
        drawVehicle(pose, st, draw, fade, 1, t);
      }
      if (newTick) {
        dropLeft(frame);
        fresh = false;
      }
      drawFading(t);
      for (const s of sets.values()) s.end();
    },
    reset,
    dispose() {
      disposed = true;
      for (const s of sets.values()) s.dispose();
      sets.clear();
      for (const b of bikes.values()) b.body.dispose();
      bus.body.dispose();
      for (const view of pedestrians.values()) view.dispose();
      for (const sw of swaps.values()) sw.parts?.body.dispose();
      palette.dispose();
      vehiclePalette.dispose();
      brakeMaterial.dispose();
      indicatorMaterial.dispose();
      indicatorGlowMaterial.dispose();
      headMaterial.dispose();
      tailMaterial.dispose();
      for (const material of glowMaterials) material.dispose();
      glowMap.dispose();
      lampQuad.dispose();
    },
  };
}

/** Glow quad sizes of a car's head and tail lamps and indicators, metres (design). */
const HEAD_GLOW_M = 1.1;
const TAIL_GLOW_M = 0.6;
const INDICATOR_GLOW_M = 0.6;
/** Front indicator centre below the head lamp centre, metres: more than half of both quads. */
const INDICATOR_DROP_M = 0.14;
/** How far a glow quad stands off its lamp, metres. */
const GLOW_OFFSET_M = 0.03;
/** Side of the glow texture, pixels. */
const GLOW_PX = 32;

/**
 * Soft round glow: white with an alpha that falls from the centre to nothing at the edge.
 * @returns {DataTexture} Texture.
 */
function glowTexture() {
  const data = new Uint8Array(GLOW_PX * GLOW_PX * 4).fill(255);
  const c = (GLOW_PX - 1) / 2;
  for (let y = 0; y < GLOW_PX; y += 1) {
    for (let x = 0; x < GLOW_PX; x += 1) {
      const fall = Math.max(0, 1 - Math.hypot(x - c, y - c) / c);
      data[(y * GLOW_PX + x) * 4 + 3] = Math.round(255 * fall * fall);
    }
  }
  const texture = new DataTexture(data, GLOW_PX, GLOW_PX);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Smoothstep of 0..1.
 * @param {number} u Input 0..1.
 * @returns {number} Eased 0..1.
 */
const smooth = (u) => u * u * (3 - 2 * u);

/**
 * Car lamp positions in metres for a footprint and body height, written into `out`.
 * @param {number} L Length.
 * @param {number} W Width.
 * @param {number} H Body height.
 * @param {LampTable} out Table of two `[x, y, z]` entries per group, overwritten.
 * @returns {LampTable} `out`.
 */
export function carLampPositions(L, W, H, out) {
  const y = Math.min(1.0, H * 0.48);
  const yHead = Math.min(0.78, H * 0.48);
  const yFront = yHead - INDICATOR_DROP_M;
  const xb = W / 2 - 0.22;
  const xi = W / 2 - 0.08;
  const zr = -L / 2 - 0.03;
  const zf = L / 2 + 0.03;
  setXyz(out.head[0], xb, yHead, zf);
  setXyz(out.head[1], -xb, yHead, zf);
  setXyz(out.brake[0], xb, y, zr);
  setXyz(out.brake[1], -xb, y, zr);
  setXyz(out.left[0], xi, y + 0.13, zr);
  setXyz(out.left[1], xi, yFront, zf);
  setXyz(out.right[0], -xi, y + 0.13, zr);
  setXyz(out.right[1], -xi, yFront, zf);
  return out;
}

/**
 * Writes a point.
 * @param {number[]} p Point, overwritten.
 * @param {number} x X.
 * @param {number} y Y.
 * @param {number} z Z.
 */
function setXyz(p, x, y, z) {
  p[0] = x;
  p[1] = y;
  p[2] = z;
}

/**
 * Identity of a wheel mesh, so vehicle models with the same wheel share one wheel set.
 * @param {BufferGeometry} geometry Wheel geometry.
 * @returns {string} Fingerprint.
 */
export function wheelFingerprint(geometry) {
  const pos = geometry.getAttribute('position');
  let sum = 0;
  // Squares as well, so wheels symmetric about their pivot (sums of zero) still differ by size.
  let squares = 0;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    sum += x * 1.3 + y * 1.7 + z * 2.1;
    squares += x * x + 2 * y * y + 3 * z * z;
  }
  return `${pos.count}:${sum.toFixed(3)}:${squares.toFixed(3)}`;
}
