import { describe, expect, it } from 'vitest';
import { breachesOf, expectBreach } from './drive.js';
import { PULL_OUT, runStage } from './yield-runs.js';

describe('priority-yield', () => {
  for (const vehicleId of /** @type {const} */ (['car-sedan', 'scooter'])) {
    it(`charges the contact as an accident caused by the failure to yield (${vehicleId})`, async () => {
      const report = await runStage(PULL_OUT, { vehicleId });
      await expectBreach(report, 'priority-yield', { tier: 0, vehicleId });
      expect(breachesOf(report, 'priority-yield')).toHaveLength(1);
      const [crash] = breachesOf(report, 'crash');
      expect(crash.cause).toBe('priority-yield');
      expect(crash.clause?.id).toBe(vehicleId === 'car-sedan' ? 'D6.10.b' : 'D7.10.b');
      expect(crash.inferred).toBe(false);
      expect(report.breaches).toHaveLength(2);
      expect(report.notices).toEqual([]);
    });

    it(`stays quiet on the same run without the contact (${vehicleId})`, async () => {
      expect((await runStage(PULL_OUT, { vehicleId, contact: false })).breaches).toEqual([]);
    });
  }
});
