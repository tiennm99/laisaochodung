import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import hudStates from '../../../tests/fixtures/hud-states.json';
import { VEHICLES } from '../lib/catalog.js';
import Hud from './hud.svelte';

/** @typedef {import('../../contracts/hud.js').HudState} HudState */

const RUNNING = /** @type {HudState} */ (/** @type {unknown} */ (hudStates.running));
const CAR = VEHICLES.find((v) => v.legalClass === 'car');
const BIKE = VEHICLES.find((v) => v.legalClass === 'motorbike');

/** @type {import('../../contracts/hud.js').GameControls} */
const CONTROLS = { hold: () => {}, press: () => {}, steer: () => {} };

/**
 * Server-rendered HUD markup.
 * @param {HudState} state HUD state.
 * @param {import('../../contracts/vehicle.js').VehicleInfo | undefined} vehicle Vehicle.
 * @returns {string} Markup.
 */
function hudHtml(state, vehicle) {
  if (!vehicle) throw new Error('The vehicle catalog lacks a car or a motorbike');
  return render(Hud, { props: { state, vehicle, toasts: [], controls: CONTROLS, onpause: () => {}, ondismiss: () => {} } }).body;
}

describe('HUD rendering', () => {
  it('shows the score and the nav arrow in a scored run', () => {
    const html = hudHtml(RUNNING, CAR);
    expect(html).toContain('data-testid="hud-score"');
    expect(html).toContain('data-testid="hud-nav"');
    expect(html).not.toContain('data-testid="hud-tally"');
  });

  it('shows the breach tally and no nav arrow in a free run', () => {
    const html = hudHtml({ ...RUNNING, mode: 'free', nav: null, breachCount: 3 }, CAR);
    expect(hudHtml({ ...RUNNING, mode: 'free', nav: null, breachCount: 0 }, CAR)).toMatch(/data-testid="hud-tally"[^>]*>0 lỗi</u);
    expect(html).toMatch(/data-testid="hud-tally"[^>]*>3 lỗi</u);
    expect(html).not.toContain('data-testid="hud-score"');
    expect(html).not.toContain('data-testid="hud-nav"');
  });

  it('hides the nav arrow whenever the state has no nav', () => {
    expect(hudHtml({ ...RUNNING, nav: null }, CAR)).not.toContain('data-testid="hud-nav"');
  });

  it('gives the scooter a push-back button and a LÙI chip in R, and the car neither', () => {
    const bike = hudHtml({ ...RUNNING, gear: 'D' }, BIKE);
    expect(bike).toContain('data-testid="hud-push-back"');
    expect(bike).not.toContain('data-testid="hud-reverse"');
    expect(hudHtml({ ...RUNNING, gear: 'R' }, BIKE)).toMatch(/data-testid="hud-reverse"[^>]*>LÙI</u);
    const car = hudHtml({ ...RUNNING, gear: 'R' }, CAR);
    expect(car).not.toContain('data-action="pushBack"');
    expect(car).not.toContain('data-testid="hud-reverse"');
  });

  it('shows the remaining time only when the run has a limit, and marks the last 30 seconds', () => {
    expect(hudHtml({ ...RUNNING, timeLeftS: null }, CAR)).not.toContain('data-testid="hud-time-left"');
    const calm = /<p[^>]*data-testid="hud-time-left"[^>]*>/u.exec(hudHtml({ ...RUNNING, timeLeftS: 95 }, CAR))?.[0];
    expect(calm).toContain('data-urgent="false"');
    expect(calm).not.toContain('text-kepi-500');
    const html = hudHtml({ ...RUNNING, timeLeftS: 29 }, CAR);
    const urgent = /<p[^>]*data-testid="hud-time-left"[^>]*>\s*0:29/u.exec(html)?.[0];
    expect(urgent).toContain('data-urgent="true"');
    expect(urgent).toMatch(/font-bold text-kepi-500/u);
  });

  it('says "Quá tốc độ" in place of the unit above the limit', () => {
    const over = hudHtml({ ...RUNNING, speedKmh: 70, speedLimitKmh: 60 }, CAR);
    expect(over).toMatch(/data-testid="hud-over-limit"[^>]*>Quá tốc độ</u);
    expect(over).toMatch(/text-kepi-500[^>]*data-testid="hud-speed"[^>]*>70</u);
    expect(over).not.toContain('km/h</p>');
    for (const speedLimitKmh of [70, null]) {
      const html = hudHtml({ ...RUNNING, speedKmh: 70, speedLimitKmh }, CAR);
      expect(html).not.toContain('data-testid="hud-over-limit"');
      expect(html).toContain('km/h</p>');
    }
  });
});
