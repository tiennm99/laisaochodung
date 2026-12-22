import { describe, expect, it, vi } from 'vitest';
import { ENDED_BY } from '../../contracts/score.js';
import { END_REASONS, endReasonLabel, focusHeading, licenceLabel, resultVariant, zeroScoreReason } from './result.js';

describe('result view model', () => {
  it('labels every end reason in Vietnamese', () => {
    for (const reason of ENDED_BY) expect(END_REASONS[reason]).toBeTruthy();
    expect(endReasonLabel('quit')).toBe('Bỏ cuộc');
  });

  it('shows the licence from 12 to the remaining points', () => {
    expect(licenceLabel({ start: 12, deducted: 2, remaining: 10 })).toBe('12 → 10 điểm');
  });

  it('explains the zero after a scored pedestrian crash only', () => {
    expect(zeroScoreReason({ endedBy: 'crash' }, 'scored')).toBe('Tông người đi bộ: lượt chơi kết thúc, điểm về 0.');
    expect(zeroScoreReason({ endedBy: 'crash' }, undefined)).not.toBeNull();
    expect(zeroScoreReason({ endedBy: 'crash' }, 'free')).toBeNull();
    for (const endedBy of /** @type {const} */ (['finish', 'timeout', 'quit'])) expect(zeroScoreReason({ endedBy }, 'scored')).toBeNull();
  });

  it('focuses a heading without scrolling to it', () => {
    const focus = vi.fn();
    focusHeading({ focus });
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it('drops the score, end reason and licence line after a free run', () => {
    expect(resultVariant('scored')).toEqual({ title: 'Kết quả', showScore: true, showEndReason: true, showLicence: true });
    expect(resultVariant('free')).toEqual({ title: 'Kết thúc lái tự do', showScore: false, showEndReason: false, showLicence: false });
    expect(resultVariant(undefined)).toBe(resultVariant('scored'));
  });
});
