// Edge cases of the lane-arrow, reversing and continuous-horn detectors on variants of the minimal
// fixture map. The shipped-map scenarios are in tests/scenarios/kinematic/.

import { describe, expect, it } from 'vitest';
import { DT } from '../../contracts/index.js';
import { clone, mapVariant, realBundle, scoreScript, summary } from '../../../scripts/rules/lib/test-support.js';

/** @typedef {import('../../contracts/index.js').GameMap} GameMap */
/** @typedef {import('../../contracts/index.js').LaneArrow} LaneArrow */
/** @typedef {import('../../testing/frame-builder.js').EgoTrackPoint} EgoTrackPoint */
/** @typedef {'car-sedan' | 'scooter'} VehicleId */
/** @typedef {[number, number]} Vec2 */

const VEHICLES = /** @type {VehicleId[]} */ (['car-sedan', 'scooter']);

/**
 * Minimal map without actors or restrictions, edited.
 * @param {(m: GameMap) => void} [edit] Edits.
 * @returns {GameMap} Map.
 */
function quiet(edit) {
  return mapVariant((m) => {
    m.actors = [];
    m.restrictions = [];
    edit?.(m);
  });
}

/**
 * An arrow on the eastbound approach `rw-e`.
 * @param {LaneArrow['turns']} turns Turns shown.
 * @param {number} [x] Tip.
 * @returns {LaneArrow} Arrow.
 */
function arrow(turns, x = 75) {
  return { id: `la-${x}`, laneId: 'rw-e', pos: { x, z: 1.75 }, heading: 0, turns };
}

/**
 * Track of straight legs: each leg moves `metres` along the heading (negative backwards) at
 * `speed`, then the next leg starts where it ended. A leg may turn the vehicle on the spot first.
 * @param {Vec2} from Start.
 * @param {{metres: number, speed: number, heading: number}[]} legs Legs.
 * @returns {EgoTrackPoint[]} Track.
 */
function track(from, legs) {
  /** @type {EgoTrackPoint[]} */
  const out = [];
  let [x, z] = from;
  for (const { metres, speed, heading } of legs) {
    const v = Math.sign(metres) * speed;
    const n = Math.round(Math.abs(metres) / (speed * DT));
    for (let i = 0; i < n; i += 1) {
      out.push({ pos: { x, z }, heading, speed: v });
      x += Math.cos(heading) * v * DT;
      z -= Math.sin(heading) * v * DT;
    }
  }
  return out;
}

describe('lane-arrow-turn', () => {
  /** @type {Record<string, Vec2[]>} */
  const PATHS = {
    straight: [[40, 1.75], [130, 1.75]],
    left: [[40, 1.75], [101.75, 1.75], [101.75, -30]],
    uturn: [[40, 1.75], [100, 1.75], [100, -1.75], [60, -1.75]],
  };

  /**
   * Lane-arrow breaches of a signalled drive through the junction.
   * @param {GameMap} map Map.
   * @param {Vec2[]} path Path.
   * @param {VehicleId} [vehicleId] Vehicle.
   * @returns {Promise<string[]>} Detail sentences.
   */
  async function judged(map, path, vehicleId = 'car-sedan') {
    const { report } = await scoreScript({ map, vehicleId, path, speed: 8, route: 'off', durationS: 12, controls: [{ t: 0, indicators: 'left' }] });
    return report.breaches.filter((b) => b.ruleId === 'lane-arrow').map((b) => b.detail?.vi ?? '');
  }

  for (const vehicleId of VEHICLES) {
    it(`judges every manoeuvre, straight on included, against the arrow (${vehicleId})`, async () => {
      const rightOnly = quiet((m) => { m.laneArrows = [arrow(['right'])]; });
      expect(await judged(rightOnly, PATHS.straight, vehicleId)).toEqual(['Bạn đi thẳng từ làn có mũi tên không chỉ hướng đi thẳng.']);
      expect(await judged(rightOnly, PATHS.left, vehicleId)).toEqual(['Bạn rẽ trái từ làn có mũi tên không chỉ hướng rẽ trái.']);
      expect(await judged(rightOnly, PATHS.uturn, vehicleId)).toEqual(['Bạn quay đầu từ làn có mũi tên không chỉ hướng rẽ trái hoặc quay đầu.']);
    });
  }

  it('lets a left arrow permit a U-turn, and a combined arrow each of its turns', async () => {
    expect(await judged(quiet((m) => { m.laneArrows = [arrow(['left'])]; }), PATHS.uturn)).toEqual([]);
    const combined = quiet((m) => { m.laneArrows = [arrow(['straight', 'left'])]; });
    expect(await judged(combined, PATHS.straight)).toEqual([]);
    expect(await judged(combined, PATHS.left)).toEqual([]);
  });

  it('never judges a lane without an arrow', async () => {
    for (const path of Object.values(PATHS)) expect(await judged(quiet(), path)).toEqual([]);
    const elsewhere = quiet((m) => { m.laneArrows = [{ ...arrow(['right']), laneId: 're-w', pos: { x: 130, z: -1.75 }, heading: Math.PI }]; });
    expect(await judged(elsewhere, PATHS.left)).toEqual([]);
  });

  it('takes the arrow nearest the junction', async () => {
    const map = quiet((m) => { m.laneArrows = [arrow(['straight'], 80), arrow(['left'], 50)]; });
    expect(await judged(map, PATHS.straight)).toEqual([]);
    expect(await judged(map, PATHS.left)).toHaveLength(1);
  });

  it('leaves a turn that a sign bans to banned-turn', async () => {
    const map = quiet((m) => {
      m.laneArrows = [arrow(['right'])];
      m.restrictions = [{ id: 'rx', junctionId: 'j1', fromLaneIds: ['rw-e'], banned: ['left'], signId: 's-p123a' }];
    });
    const { report } = await scoreScript({ map, path: PATHS.left, speed: 8, route: 'off', durationS: 12, controls: [{ t: 0, indicators: 'left' }] });
    expect(report.breaches.map((b) => b.ruleId)).toEqual(['banned-turn']);
  });

  it('does not judge backing out by the approach road, slowly or fast', async () => {
    const map = quiet((m) => { m.laneArrows = [arrow(['right'])]; });
    for (const speed of [1, 2.5]) {
      const egoTrack = track([85, 1.75], [{ metres: 13, speed: 5, heading: 0 }, { metres: -14, speed, heading: 0 }]);
      const { report } = await scoreScript({ map, vehicleId: 'scooter', egoTrack, route: 'off' });
      expect(report.breaches.filter((b) => b.ruleId === 'lane-arrow')).toEqual([]);
    }
  });

  it('does not judge a lane that starts at the junction', async () => {
    // Back from the exit road into the junction and drive on again: the arrow there is for its far end.
    const map = quiet((m) => { m.laneArrows = [{ ...arrow(['right']), laneId: 're-e', pos: { x: 180, z: 1.75 } }]; });
    const egoTrack = track([110, 1.75], [{ metres: -10, speed: 3, heading: 0 }, { metres: 20, speed: 5, heading: 0 }]);
    const { report } = await scoreScript({ map, vehicleId: 'scooter', egoTrack, route: 'off' });
    expect(report.breaches.filter((b) => b.ruleId === 'lane-arrow')).toEqual([]);
  });

  it('is marked as an inferred reading of the sign-and-marking clause', async () => {
    const map = quiet((m) => { m.laneArrows = [arrow(['right'])]; });
    const { report } = await scoreScript({ map, path: PATHS.straight, speed: 8, route: 'off', durationS: 11 });
    expect(summary(report)).toEqual(['lane-arrow:0:D6.1.a']);
    expect(report.breaches[0].inferred).toBe(true);
  });
});

describe('reversing-in-zone', () => {
  const NORTH = Math.PI / 2;

  /**
   * Breaches of a track.
   * @param {EgoTrackPoint[]} egoTrack Track.
   * @param {{map?: GameMap, vehicleId?: VehicleId, events?: {t: number, event: import('../../contracts/index.js').FrameEvent}[]}} [more] Options.
   * @returns {Promise<import('../../contracts/index.js').Breach[]>} Reversing breaches.
   */
  async function judged(egoTrack, { map = quiet(), vehicleId = 'car-sedan', events = [] } = {}) {
    const { report } = await scoreScript({ map, vehicleId, egoTrack, events, route: 'off' });
    return report.breaches.filter((b) => b.ruleId === 'reversing');
  }

  it('names each place reversing is banned in', async () => {
    const junction = await judged(track([102, 1.75], [{ metres: -5, speed: 2, heading: 0 }]));
    expect(junction.map((b) => b.detail?.vi)).toEqual(['Bạn lùi xe liên tục từ 3 m trở lên, vào trong nút giao.']);
    const crosswalk = await judged(track([93.8, 1.75], [{ metres: -3.5, speed: 2, heading: 0 }]));
    expect(crosswalk.map((b) => b.detail?.vi)).toEqual(['Bạn lùi xe liên tục từ 3 m trở lên, vào vạch người đi bộ qua đường.']);
    const oneway = await judged(track([100, 10], [{ metres: -6, speed: 2, heading: NORTH }]));
    expect(oneway.map((b) => b.clause?.id)).toEqual(['D6.4.e']);
    expect(oneway[0].detail?.vi).toContain('trên đường một chiều');
    const noStopping = quiet((m) => {
      m.zones.push({ id: 'z-ns', type: 'no-stopping', polygon: [[20, 0], [60, 0], [60, 3.5], [20, 3.5]], laneIds: ['rw-e'], signIds: [], source: 'default' });
    });
    const banned = await judged(track([50, 1.75], [{ metres: -6, speed: 2, heading: 0 }]), { map: noStopping });
    expect(banned[0].detail?.vi).toContain('khu vực cấm dừng');
  });

  it('is clean on an ordinary two-way road, however far', async () => {
    expect(await judged(track([60, 1.75], [{ metres: -30, speed: 3, heading: 0 }]))).toEqual([]);
  });

  it('starts over when the ego drives forward or stops', async () => {
    const back = { metres: -2.8, speed: 2, heading: NORTH };
    expect(await judged(track([100, 10], [back, { metres: 1, speed: 2, heading: NORTH }, back]))).toEqual([]);
    const pause = Array.from({ length: 30 }, () => ({ pos: { x: 100, z: 12.8 }, heading: NORTH, speed: 0 }));
    expect(await judged([...track([100, 10], [back]), ...pause, ...track([100, 12.8], [back])])).toEqual([]);
    expect(await judged(track([100, 10], [back, back]))).toHaveLength(1);
  });

  it('never judges a scooter', async () => {
    expect(await judged(track([100, 10], [{ metres: -20, speed: 1.2, heading: NORTH }]), { vehicleId: 'scooter' })).toEqual([]);
  });
});

describe('horn-held', () => {
  /**
   * Horn breaches of a 20 s drive on the eastbound approach.
   * @param {import('../../testing/frame-builder.js').ControlChange[]} controls Horn script.
   * @param {VehicleId} vehicleId Vehicle.
   * @param {(m: GameMap) => void} [edit] Map edits.
   * @returns {Promise<string[]>} Summaries.
   */
  async function horn(controls, vehicleId, edit) {
    const { report } = await scoreScript({ map: quiet(edit), vehicleId, path: [[5, 1.75], [85, 1.75]], speed: 4, durationS: 18, route: 'off', controls: [{ t: 0, lights: 'low' }, ...controls] });
    return summary(report);
  }

  it('needs the horn held for the whole threshold', async () => {
    expect(await horn([{ t: 1, horn: true }, { t: 5.9, horn: false }], 'car-sedan')).toEqual([]);
    expect(await horn([{ t: 1, horn: true }, { t: 6.1, horn: false }], 'car-sedan')).toEqual(['continuous-horn:0:D6.3.b']);
  });

  it('reports one breach across the start of the night window, and none twice inside it', async () => {
    const at = (/** @type {number} */ min) => (/** @type {GameMap} */ m) => { m.environment.startClockMin = min; };
    const hold = [{ t: 0, horn: true }];
    // The hold is reported 5 s in; 22:00 comes 9 s in.
    expect(await horn(hold, 'scooter', at(1320 - 9 / 60))).toEqual(['continuous-horn:0:D7.9.k']);
    // 22:00 comes 3 s in, before the hold is long enough.
    expect(await horn(hold, 'scooter', at(1320 - 3 / 60))).toEqual(['night-horn:0:D7.1.i']);
    expect(await horn(hold, 'car-sedan', at(1380))).toEqual(['night-horn:0:D6.1.đ']);
  });

  it('does not report a hold again after it leaves the built-up zone or the night window', async () => {
    const leaving = (/** @type {GameMap} */ m) => {
      m.environment.startClockMin = 1380;
      // The ego leaves the zone 3 s in, before the hold is long enough.
      for (const z of m.zones) if (z.type === 'built-up') z.polygon = z.polygon.map(([x, y]) => [Math.min(x, 17), y]);
    };
    const morning = (/** @type {GameMap} */ m) => { m.environment.startClockMin = 300 - 8 / 60; };
    const hold = [{ t: 0, horn: true }];
    expect(await horn(hold, 'car-sedan', leaving)).toEqual(['night-horn:0:D6.1.đ']);
    expect(await horn(hold, 'car-sedan', morning)).toEqual(['night-horn:0:D6.1.đ']);
    expect(await horn(hold, 'scooter', morning)).toEqual(['night-horn:0:D7.1.i']);
    // A new press after 05:00 is a new act.
    expect(await horn([{ t: 0, horn: true }, { t: 9, horn: false }, { t: 10, horn: true }], 'scooter', morning)).toEqual(['night-horn:0:D7.1.i', 'continuous-horn:0:D7.9.k']);
  });

  it('still reports a held car horn at night outside a built-up zone, where night-horn is silent', async () => {
    const rural = (/** @type {GameMap} */ m) => {
      m.zones = [];
      m.environment.startClockMin = 1380;
    };
    expect(await horn([{ t: 0, horn: true }], 'car-sedan', rural)).toEqual(['continuous-horn:0:D6.3.b']);
    expect(await horn([{ t: 0, horn: true }], 'scooter', rural)).toEqual([]);
  });

  it('never becomes the cause of a contact', async () => {
    const bundle = clone(await realBundle());
    expect(bundle.collisionPolicy.nonContributingRules).toContain('continuous-horn');
    const { report } = await scoreScript({
      map: quiet(),
      path: [[5, 1.75], [85, 1.75]],
      speed: 4,
      durationS: 10,
      route: 'off',
      controls: [{ t: 0, horn: true }],
      events: [{ t: 7, event: { type: 'collision', otherKind: 'car', otherId: 'npc', impulse: 500, egoSpeed: 4, relSpeed: 2, sameLaneAhead: false, striker: 'other' } }],
    });
    expect(summary(report)).toEqual(['continuous-horn:0:D6.3.b']);
    expect(report.notices).toHaveLength(1);
  });
});
