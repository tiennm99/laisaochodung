import { describe, expect, it } from 'vitest';
import { breachesOf, constantPlan, expectBreach, loadShippedMap, runPlan, straightLine, vehicleOf } from './drive.js';

const MAP = 'tutorial-02-nga-tu';
const LINE = straightLine(-185, -40, 1.75);

/**
 * Report of a 15 s drive on the western approach.
 * @param {'car-sedan' | 'scooter'} vehicleId Vehicle.
 * @param {import('./drive.js').ControlChange[]} controls Horn script.
 * @param {(map: import('./drive.js').GameMap) => void} [edit] Map edits.
 * @returns {Promise<import('./drive.js').ScoreReport>} Report.
 */
async function drive(vehicleId, controls, edit) {
  const map = loadShippedMap(MAP);
  edit?.(map);
  return (await runPlan(map, vehicleId, constantPlan(map, vehicleOf(vehicleId), LINE, 8, { durationS: 15, controls }))).report;
}

const HELD = [{ t: 0, horn: true }];
const rural = (/** @type {import('./drive.js').GameMap} */ map) => {
  map.zones = map.zones.filter((z) => z.type !== 'built-up');
};

describe('continuous-horn', () => {
  it('breaches a car horn held for 15 s by day, built-up or not', async () => {
    for (const edit of [undefined, rural]) {
      const report = await drive('car-sedan', HELD, edit);
      expect(breachesOf(report, 'continuous-horn')).toHaveLength(1);
      expect(report.breaches).toHaveLength(1);
      await expectBreach(report, 'continuous-horn', { tier: 0 });
    }
  });

  it('breaches a scooter only in the built-up zone, with the licence suspension', async () => {
    const report = await drive('scooter', HELD);
    expect(report.breaches).toHaveLength(1);
    await expectBreach(report, 'continuous-horn', { tier: 0, vehicleId: 'scooter' });
    expect(breachesOf(report, 'continuous-horn')[0].clause?.suspensionMonths).toEqual({ min: 10, max: 12 });
    expect((await drive('scooter', HELD, rural)).breaches).toEqual([]);
  });

  it('stays quiet on 3 s taps', async () => {
    const taps = [0, 4, 8, 12].flatMap((t) => [{ t, horn: true }, { t: t + 3, horn: false }]);
    for (const vehicleId of /** @type {const} */ (['car-sedan', 'scooter'])) expect((await drive(vehicleId, taps)).breaches).toEqual([]);
  });

  it('gives one horn breach only at 23:00', async () => {
    for (const vehicleId of /** @type {const} */ (['car-sedan', 'scooter'])) {
      const report = await drive(vehicleId, HELD, (map) => {
        map.environment.startClockMin = 1380;
      });
      expect(report.breaches).toHaveLength(1);
      expect(report.breaches[0].ruleId).toMatch(/horn/u);
    }
  });
});
