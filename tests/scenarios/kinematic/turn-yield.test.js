import { describe, expect, it } from 'vitest';
import { breachesOf, expectBreach } from './drive.js';
import { LEFT_ACROSS, runStage } from './yield-runs.js';

describe('turn-yield', () => {
  for (const vehicleId of /** @type {const} */ (['car-sedan', 'scooter'])) {
    it(`charges the contact as an accident caused by the failure to yield (${vehicleId})`, async () => {
      const report = await runStage(LEFT_ACROSS, { vehicleId });
      await expectBreach(report, 'turn-yield', { tier: 0, vehicleId });
      expect(breachesOf(report, 'turn-yield')).toHaveLength(1);
      const [crash] = breachesOf(report, 'crash');
      expect(crash.cause).toBe('turn-yield');
      expect(crash.clause?.id).toBe(vehicleId === 'car-sedan' ? 'D6.10.a' : 'D7.10.a');
      expect(crash.inferred).toBe(false);
      expect(report.breaches).toHaveLength(2);
      expect(report.notices).toEqual([]);
    });

    it(`stays quiet on the same run without the contact (${vehicleId})`, async () => {
      expect((await runStage(LEFT_ACROSS, { vehicleId, contact: false })).breaches).toEqual([]);
    });
  }
});
