import { describe, expect, it } from 'vitest';
import { DT } from '../../../src/contracts/units.js';
import { scoreScript } from '../../../scripts/rules/lib/test-support.js';
import { breachesOf, expectBreach, loadShippedMap } from './drive.js';

const MAP = 'tutorial-02-nga-tu';

/**
 * Track backing away from a point against the heading.
 * @param {[number, number]} from Start.
 * @param {number} heading Heading; the vehicle moves the other way.
 * @param {number} metres Distance.
 * @param {number} speed Speed magnitude.
 * @returns {import('../../../src/testing/frame-builder.js').EgoTrackPoint[]} Track.
 */
function backing([x, z], heading, metres, speed) {
  return Array.from({ length: Math.round(metres / (speed * DT)) }, (_, k) => {
    const s = k * speed * DT;
    return { pos: { x: x - Math.cos(heading) * s, z: z + Math.sin(heading) * s }, heading, speed: -speed };
  });
}

/**
 * Report of a track on tutorial 02.
 * @param {ReturnType<typeof backing>} egoTrack Track.
 * @param {Partial<Parameters<typeof scoreScript>[0]>} [more] Script options.
 * @returns {Promise<import('../../../src/contracts/index.js').ScoreReport>} Report.
 */
async function runTrack(egoTrack, more = {}) {
  return (await scoreScript({ map: loadShippedMap(MAP), egoTrack, route: 'off', ...more })).report;
}

const ONE_WAY = /** @type {[number, number]} */ ([400, -248.25]);

describe('reversing', () => {
  it('breaches 24 m backwards down the one-way street, once and alone', async () => {
    const report = await runTrack(backing(ONE_WAY, 0, 24, 3));
    expect(breachesOf(report, 'reversing')).toHaveLength(1);
    expect(report.breaches).toHaveLength(1);
    await expectBreach(report, 'reversing', { tier: 0 });
  });

  it('breaches backing out through the signalled junction and its zebra, once and alone', async () => {
    const report = await runTrack(backing([1.75, -3], Math.PI / 2, 30, 4.5));
    expect(report.breaches.map((b) => b.ruleId)).toEqual(['reversing']);
  });

  it('stays quiet on a 2 m correction', async () => {
    expect((await runTrack(backing(ONE_WAY, 0, 2, 1))).breaches).toEqual([]);
  });

  it('stays quiet while backing away from a contact', async () => {
    const event = { type: /** @type {const} */ ('collision'), otherKind: /** @type {const} */ ('car'), otherId: 'npc', impulse: 100, egoSpeed: 3, relSpeed: 3, sameLaneAhead: false, striker: /** @type {const} */ ('other') };
    const track = backing(ONE_WAY, 0, 8, 3);
    expect(breachesOf(await runTrack(track, { events: [{ t: 0.1, event }] }), 'reversing')).toEqual([]);
    expect(breachesOf(await runTrack(track), 'reversing')).toHaveLength(1);
  });

  it('never judges a scooter', async () => {
    expect((await runTrack(backing(ONE_WAY, 0, 24, 3), { vehicleId: 'scooter' })).breaches).toEqual([]);
  });
});
