import { describe, expect, it } from 'vitest';
import mapsIndex from '../../../tests/fixtures/maps-index.json';
import { briefingView } from './briefing.js';

/** @typedef {import('../../contracts/catalog.js').MapIndexEntry} MapIndexEntry */

const [LESSON, OSM] = /** @type {MapIndexEntry[]} */ (/** @type {unknown} */ (mapsIndex));
const CAR = /** @type {const} */ ({ legalClass: 'car', preset: 'simple', mode: 'scored' });

/**
 * The lesson with other actions.
 * @param {import('../../contracts/controls.js').ControlAction[] | undefined} actions Actions.
 * @returns {MapIndexEntry} Entry.
 */
const withActions = (actions) => ({ ...LESSON, briefing: { goal: { vi: 'Về đích.' }, rules: [{ vi: 'Dừng khi đèn đỏ.' }], ...(actions ? { actions } : {}) } });

describe('briefing view', () => {
  it('carries the goal, the rules, the keyed actions and the limit', () => {
    expect(briefingView(LESSON, CAR)).toEqual({
      title: LESSON.name.vi,
      goal: LESSON.briefing?.goal.vi,
      rules: LESSON.briefing?.rules.map((r) => r.vi),
      actions: [
        { action: 'throttle', name: 'Ga', key: 'W' },
        { action: 'brake', name: 'Phanh chân', key: 'S' },
      ],
      limit: '2:00',
    });
  });

  it('is null for a map without a briefing and before the index is known', () => {
    expect(briefingView(OSM, CAR)).toBeNull();
    expect(briefingView(null, CAR)).toBeNull();
  });

  it('states no limit in a free run or on a map without one', () => {
    expect(briefingView(LESSON, { ...CAR, mode: 'free' })?.limit).toBeNull();
    expect(briefingView({ ...LESSON, timeLimitS: undefined }, CAR)?.limit).toBeNull();
  });

  it('names no route or finish as the goal of a free run, and keeps the rules', () => {
    const free = briefingView(LESSON, { ...CAR, mode: 'free' });
    expect(free?.goal).toBe('Lái tự do trên bản đồ này: không có lộ trình và đích, lỗi vẫn được báo.');
    expect(free?.rules).toEqual(LESSON.briefing?.rules.map((r) => r.vi));
  });

  it('names the brake of the vehicle and leaves out controls it lacks', () => {
    const entry = withActions(['brake', 'handbrake', 'pushBack', 'lightsCycle']);
    const names = (/** @type {Parameters<typeof briefingView>[1]} */ run) => briefingView(entry, run)?.actions.map((a) => a.name);
    expect(names(CAR)).toEqual(['Phanh chân', 'Phanh tay', 'Đổi đèn: tắt, chiếu gần, chiếu xa']);
    expect(names({ ...CAR, legalClass: 'motorbike' })).toEqual(['Phanh', 'Lùi xe bằng chân', 'Đổi đèn: tắt, chiếu gần, chiếu xa']);
    expect(names({ ...CAR, legalClass: 'motorbike', preset: 'real' })?.[0]).toBe('Phanh trước');
  });

  it('lists no actions when the briefing names none', () => {
    expect(briefingView(withActions(undefined), CAR)?.actions).toEqual([]);
  });
});
