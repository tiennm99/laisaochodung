// Contacts in a junction where the ego did or did not owe way, on tutorial 02 with an injected
// contact. The plain charged runs are in tests/scenarios/kinematic/.

import { describe, expect, it } from 'vitest';
import { ACTOR_LIGHTS } from '../../contracts/index.js';
import { loadShippedMap } from '../../../tests/scenarios/kinematic/drive.js';
import { arc, LEFT_ACROSS, PRIORITY_PASS, PULL_OUT, runStage, turnedAt } from '../../../tests/scenarios/kinematic/yield-runs.js';

/** @typedef {import('../../../tests/scenarios/kinematic/yield-runs.js').Stage} Stage */

const NORTH = Math.PI / 2;
const VEHICLES = /** @type {const} */ (['car-sedan', 'scooter']);
const NO_FAULT = /Trò chơi không ghi nhận lỗi của bạn/u;

/**
 * Asserts that a report holds one no-fault notice and nothing else.
 * @param {import('../../contracts/index.js').ScoreReport} report Report.
 */
function expectNotice(report) {
  expect(report.breaches).toEqual([]);
  expect(report.score).toBe(10);
  expect(report.notices).toHaveLength(1);
  expect(report.notices[0].text.vi).toMatch(NO_FAULT);
}

const rules = (/** @type {import('../../contracts/index.js').ScoreReport} */ r) => r.breaches.map((b) => b.ruleId);

describe('yield-at-contact, contacts that stay notices', () => {
  for (const vehicleId of VEHICLES) {
    it(`an oncoming or crossing red-light runner hits the player (${vehicleId})`, async () => {
      expectNotice(await runStage(LEFT_ACROSS, { vehicleId, event: { otherViolations: ['red-light'] } }));
      expectNotice(await runStage(PULL_OUT, { vehicleId, event: { otherViolations: ['wrong-way'] } }));
    });

    it(`a straight pass on the priority road is struck from the side road (${vehicleId})`, async () => {
      expectNotice(await runStage(PRIORITY_PASS, { vehicleId }));
    });

    it(`the player is hit from behind while waiting to turn, still or creeping (${vehicleId})`, async () => {
      const behind = { ...LEFT_ACROSS, contactS: 47, other: { at: /** @type {[number, number]} */ ([1.75, 7]), heading: NORTH, speed: 9 } };
      for (const egoSpeed of [0, 1]) {
        const report = await runStage(behind, { vehicleId, event: { otherFromBehind: true, egoSpeed } });
        expectNotice(report);
        expect(report.notices[0].text.vi).toContain('từ phía sau');
      }
    });
  }

  it('the player has not begun to turn yet', async () => {
    const early = { ...LEFT_ACROSS, contactS: 47.5 };
    expect(turnedAt(early)).toBeLessThan((20 * Math.PI) / 180);
    expectNotice(await runStage(early));
  });

  it('the vehicle crosses the turning player instead of coming toward it', async () => {
    expectNotice(await runStage({ ...LEFT_ACROSS, other: { at: [-4, 0], heading: 0, speed: 8 } }));
  });

  it('the player was all but standing', async () => {
    expectNotice(await runStage(PULL_OUT, { event: { egoSpeed: 0.3 } }));
  });

  it('a vehicle runs into the back of a player who has turned onto the priority road', async () => {
    const merged = { ...PULL_OUT, path: /** @type {[number, number][]} */ ([[205, 1.75], [248.25, 1.75], [248.25, 40]]), contactS: 43.25 + 2, indicators: /** @type {const} */ ('right'), other: { at: /** @type {[number, number]} */ ([248.25, -0.6]), heading: -NORTH, speed: 10 } };
    expectNotice(await runStage(merged, { event: { otherFromBehind: true } }));
    expectNotice(await runStage(merged));
  });

  it('a second contact is the shove of a first one that was not the player\'s fault', async () => {
    const shove = { type: /** @type {const} */ ('collision'), otherKind: /** @type {const} */ ('car'), otherId: 'npc-runner', impulse: 3000, egoSpeed: 7, relSpeed: 8, sameLaneAhead: false, striker: /** @type {const} */ ('other'), otherFromBehind: false, otherViolations: /** @type {const} */ (['red-light']) };
    const report = await runStage(LEFT_ACROSS, { events: [{ t: -0.2, event: { ...shove, otherViolations: [...shove.otherViolations] } }] });
    expect(report.breaches).toEqual([]);
    expect(report.notices.length).toBeGreaterThan(0);
  });
});

describe('yield-at-contact, where the other vehicle came from', () => {

  for (const vehicleId of VEHICLES) {
    it(`the car ahead turned out of the same minor road (${vehicleId})`, async () => {
      // It has turned 60 degrees right, which is within the tolerance of the priority road's axis.
      const ahead = /** @type {Stage} */ ({
        path: [[205, 1.75], [252, 1.75]],
        contactS: 42,
        speed: 2.9,
        indicators: 'right',
        other: { path: [[205, 1.75], ...arc([246, 4], 2.25, 90, 0), [248.25, 60]], s: 41 + (2.25 * Math.PI) / 3, speed: 2 },
      });
      const report = await runStage(ahead, { vehicleId, event: { impulse: 50, relSpeed: 1, sameLaneAhead: true, striker: 'ego' } });
      expect(rules(report)).toEqual(['crash']);
      expect(report.breaches[0].clause?.id).toBe(vehicleId === 'car-sedan' ? 'D6.4.l' : 'D7.3.i');
    });
  }

  /**
   * Tutorial 02 with its first junction unsignalised and the north-south road given priority.
   * @returns {import('../../contracts/index.js').GameMap} Map.
   */
  function crossroads() {
    const map = loadShippedMap('tutorial-02-nga-tu');
    const junction = map.junctions.find((j) => j.id === 'j-j1');
    if (!junction) throw new Error('No junction j-j1');
    junction.signalized = false;
    junction.priorityRoadIds = ['bac', 'nam'];
    map.stopLines = map.stopLines.filter((s) => s.control !== 'signal');
    return map;
  }
  const across = { path: /** @type {[number, number][]} */ ([[-30, 1.75], [60, 1.75]]), contactS: 25.5, speed: 2.9, indicators: /** @type {const} */ ('off') };

  it('an oncoming car turns left out of the opposite minor road', async () => {
    const turning = /** @type {Stage} */ ({
      ...across,
      other: { path: [[60, -1.75], ...arc([3, 3], 4.75, 90, 180), [-1.75, 60]], s: 57 + (4.75 * Math.PI) / 3, speed: 5 },
    });
    expectNotice(await runStage(turning, { script: { map: crossroads() } }));
  });

  it('still charges the same crossing in front of a car on the priority road', async () => {
    const straight = { ...across, other: { at: /** @type {[number, number]} */ ([-1.75, 0]), heading: -NORTH, speed: 8 } };
    const report = await runStage(straight, { script: { map: crossroads() } });
    expect(rules(report)).toEqual(['priority-yield', 'crash']);
  });

  for (const signalised of [true, false]) {
    it(`a car turning left out of a side arm only comes to face the turning player (${signalised ? 'signals' : 'no signals'})`, async () => {
      for (const deg of [65, 75, 85]) {
        const fromEast = /** @type {Stage} */ ({
          ...LEFT_ACROSS,
          other: { path: [[60, -1.75], ...arc([3, 3], 4.75, 90, 180), [-1.75, 60]], s: 57 + (4.75 * deg * Math.PI) / 180, speed: 5 },
        });
        expectNotice(await runStage(fromEast, { script: signalised ? {} : { map: crossroads() } }));
      }
    });
  }

  it('does not judge a vehicle first seen inside the junction', async () => {
    const straight = { ...across, other: { at: /** @type {[number, number]} */ ([-1.75, 0]), heading: -NORTH, speed: 0.6 } };
    const hitT = across.contactS / across.speed;
    const report = await runStage(straight, {
      script: {
        map: crossroads(),
        extraActors: (t) => t < hitT - 1 ? [] : [{ id: 'npc-yield', kind: 'car', model: 'car', variant: 0, pos: { x: -1.75, z: 0.6 * (t - hitT) }, heading: -NORTH, speed: 0.6, active: true, lengthM: 4.5, widthM: 1.8, state: 'moving', lights: ACTOR_LIGHTS.off, violations: [] }],
      },
    });
    expectNotice(report);
  });
});

describe('yield-at-contact, at the end of a U-turn', () => {
  const RADIUS = 1.75;
  const path = /** @type {[number, number][]} */ ([[1.75, 50], ...arc([0, 3], RADIUS, 0, 180), [-1.75, 60]]);
  const uTurn = (/** @type {number} */ deg) => ({ path, contactS: 47 + (RADIUS * deg * Math.PI) / 180, speed: 3, indicators: /** @type {const} */ ('left') });

  for (const vehicleId of VEHICLES) {
    it(`touching the back of a car that leaves the same way is a following distance only (${vehicleId})`, async () => {
      const stage = { ...uTurn(175), other: { at: /** @type {[number, number]} */ ([-1.75, 7.4]), heading: -NORTH, speed: 1 } };
      const report = await runStage(stage, { vehicleId, event: { impulse: 50, relSpeed: 2, sameLaneAhead: true, striker: 'ego' } });
      expect(rules(report)).toEqual(['crash']);
      expect(report.breaches[0].clause?.id).toBe(vehicleId === 'car-sedan' ? 'D6.4.l' : 'D7.3.i');
    });
  }

  it('turning into the side of an oncoming car is still a failure to yield', async () => {
    const stage = { ...uTurn(140), other: { at: /** @type {[number, number]} */ ([-3.4, 2.5]), heading: -NORTH, speed: 8 } };
    expect(rules(await runStage(stage))).toEqual(['turn-yield', 'crash']);
  });
});

describe('yield-at-contact, one act one breach', () => {
  it('names the vehicle hit', async () => {
    const report = await runStage(LEFT_ACROSS, { event: { otherKind: 'motorbike' } });
    expect(report.breaches.find((b) => b.ruleId === 'turn-yield')?.detail?.vi).toBe('Bạn đang rẽ trái và va chạm với xe máy đi tới từ hướng ngược chiều.');
  });

  it('leaves a give-way line crossed too fast as the only cause', async () => {
    const report = await runStage({ ...PULL_OUT, speed: 5 });
    expect(rules(report)).toEqual(['give-way', 'crash']);
    expect(report.breaches[1].cause).toBe('give-way');
  });

  it('charges the failure to yield once the approach breach is too old to be the cause', async () => {
    // Over the line at 5 m/s, a halt of 4 s with the nose in the junction, then on at 2 m/s.
    const speed = [{ t: 0, value: 5 }, { t: 8, value: 5 }, { t: 8.001, value: 0 }, { t: 12, value: 0 }, { t: 12.001, value: 2 }];
    const report = await runStage({ ...PULL_OUT, speed: 2, contactT: 13.25 }, { script: { speed } });
    expect(rules(report)).toEqual(['give-way', 'priority-yield', 'crash']);
    expect(report.breaches[2].cause).toBe('priority-yield');
  });

  it('leaves a red light the player ran as the only cause', async () => {
    const map = loadShippedMap('tutorial-02-nga-tu');
    for (const s of map.signals) if (s.id === 'sig-nam-f') s.cycle.offset = 30;
    const report = await runStage(LEFT_ACROSS, { script: { map } });
    expect(rules(report)).toEqual(['red-light', 'crash']);
    expect(report.breaches[1].cause).toBe('red-light');
  });
});
