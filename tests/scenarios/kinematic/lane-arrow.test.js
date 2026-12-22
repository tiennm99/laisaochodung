import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pointAtDistance, polylineLength } from '../../../src/geometry/index.js';
import { ROOT } from '../../../scripts/rules/lib/test-support.js';
import { breachesOf, constantPlan, expectBreach, loadShippedMap, planDrive, polyLine, runPlan, vehicleOf } from './drive.js';

const MAP = 'tutorial-02-nga-tu';
const VEHICLES = /** @type {const} */ (['car-sedan', 'scooter']);
/** From the end of the one-way street to the north or the south road: `mot-chieu-f0` is painted right only, `mot-chieu-f1` left only. */
const TURNS = {
  leftFromRightOnly: polyLine([[440, -248.25], [501.75, -248.25], [501.75, -300]]),
  rightFromLeftOnly: polyLine([[440, -251.75], [498.25, -251.75], [498.25, -200]]),
  rightFromRightOnly: polyLine([[440, -248.25], [498.25, -248.25], [498.25, -200]]),
  leftFromLeftOnly: polyLine([[440, -251.75], [501.75, -251.75], [501.75, -300]]),
};

/**
 * Part of a polyline between two distances.
 * @param {import('./drive.js').Vec2[]} line Polyline.
 * @param {number} from Start distance.
 * @param {number} to End distance.
 * @returns {import('./drive.js').Vec2[]} Points about 1 m apart.
 */
function part(line, from, to) {
  const n = Math.max(1, Math.ceil(to - from));
  return Array.from({ length: n + 1 }, (_, i) => pointAtDistance(line, from + ((to - from) * i) / n).point);
}

describe('lane-arrow', () => {
  for (const vehicleId of VEHICLES) {
    for (const name of /** @type {const} */ (['leftFromRightOnly', 'rightFromLeftOnly'])) {
      it(`breaches once, and alone, a turn against the painted arrow (${name}, ${vehicleId})`, async () => {
        const map = loadShippedMap(MAP);
        const { report } = await runPlan(map, vehicleId, planDrive(map, vehicleOf(vehicleId), { path: TURNS[name] }));
        expect(breachesOf(report, 'lane-arrow')).toHaveLength(1);
        expect(report.breaches).toHaveLength(1);
        await expectBreach(report, 'lane-arrow', { tier: 0, vehicleId });
      });
    }

    it(`stays quiet on the turns the arrows show (${vehicleId})`, async () => {
      const map = loadShippedMap(MAP);
      for (const name of /** @type {const} */ (['rightFromRightOnly', 'leftFromLeftOnly'])) {
        const { report } = await runPlan(map, vehicleId, planDrive(map, vehicleOf(vehicleId), { path: TURNS[name] }));
        expect(report.breaches, name).toEqual([]);
      }
    });
  }

  const endless = ['tile-den', 'tile-dung', 'tile-uu-tien', 'tile-vach'].map((id) => `endless/${id}`);
  for (const id of ['tutorial-01-co-ban', MAP, 'tutorial-03-ban-dem', 'osm-pasteur', ...endless]) {
    it(`stays quiet along every connector of ${id}`, async () => {
      const map = JSON.parse(readFileSync(path.join(ROOT, 'public', 'maps', `${id}.json`), 'utf8'));
      const lanes = new Map(map.roads.flatMap((r) => r.lanes.map((l) => [l.id, l.centerline])));
      const arrowed = new Set((map.laneArrows ?? []).map((a) => a.laneId));
      let judged = 0;
      for (const c of map.connectors) {
        const from = lanes.get(c.fromLaneId);
        const to = lanes.get(c.toLaneId);
        const fromLen = polylineLength(from);
        const line = [...part(from, Math.max(0, fromLen - 12), fromLen), ...c.centerline.slice(1), ...part(to, 0, Math.min(8, polylineLength(to))).slice(1)];
        const { report } = await runPlan(map, 'car-sedan', constantPlan(map, vehicleOf('car-sedan'), line, 8));
        expect(breachesOf(report, 'lane-arrow'), c.id).toEqual([]);
        if (arrowed.has(c.fromLaneId)) judged += 1;
      }
      expect(map.connectors.length).toBeGreaterThan(0);
      expect(judged).toBeGreaterThanOrEqual(arrowed.size);
    }, 120000);
  }
});
