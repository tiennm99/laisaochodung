import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import hudStates from '../../../tests/fixtures/hud-states.json';
import ResultScreen from './result-screen.svelte';

/** @typedef {import('../../contracts/score.js').ScoreReport} ScoreReport */

const REPORT = /** @type {ScoreReport} */ (/** @type {unknown} */ (hudStates.finished.report));

/**
 * Server-rendered result screen.
 * @param {ScoreReport} report Report.
 * @param {import('../../contracts/hud.js').RunMode} [mode] Run mode.
 * @returns {string} Markup.
 */
function resultHtml(report, mode) {
  return render(ResultScreen, { props: { report, mode, onretry: () => {}, onchangemap: () => {} } }).body;
}

describe('result screen variants', () => {
  it('shows the score, end reason and licence line after a scored run', () => {
    const html = resultHtml(REPORT);
    for (const id of ['result-score', 'result-ended-by', 'result-licence', 'result-fine-total']) expect(html).toContain(`data-testid="${id}"`);
    expect(html).toMatch(/data-testid="result-title"[^>]*>Kết quả</u);
  });

  it('shows the breach list and fine estimate after a free run, with no score, licence or "Bỏ cuộc"', () => {
    const html = resultHtml({ ...REPORT, endedBy: 'quit', finished: false }, 'free');
    expect(html).toMatch(/data-testid="result-title"[^>]*>Kết thúc lái tự do</u);
    expect(html).toContain('data-testid="result-fine-total"');
    expect(html).toContain(REPORT.breaches.length > 0 ? 'data-testid="result-breaches"' : 'data-testid="result-clean"');
    for (const id of ['result-score', 'result-ended-by', 'result-licence']) expect(html).not.toContain(`data-testid="${id}"`);
    expect(html).not.toContain('Bỏ cuộc');
    expect(html).not.toContain('Điều 50');
  });

  it('says why the score is 0 after a scored crash, and not after a free run or a finish', () => {
    const reason = 'Tông người đi bộ: lượt chơi kết thúc, điểm về 0.';
    const crash = /** @type {ScoreReport} */ ({ ...REPORT, score: 0, endedBy: 'crash', finished: false });
    expect(resultHtml(crash)).toContain(reason);
    expect(resultHtml(crash, 'free')).not.toContain(reason);
    expect(resultHtml({ ...REPORT, endedBy: 'finish' })).not.toContain(reason);
  });

  it('keeps the actions outside the scrolling list, with "Bài tiếp theo" only when there is a next lesson', () => {
    const breaches = Array.from({ length: 12 }, (_b, i) => ({ ...REPORT.breaches[0], episodeId: `speeding-${i}` }));
    const props = { report: { ...REPORT, breaches }, onretry: () => {}, onchangemap: () => {} };
    const html = render(ResultScreen, { props }).body;
    expect(html.match(/data-testid="result-breach"/gu)).toHaveLength(12);
    const footer = html.slice(html.indexOf('<footer'));
    expect(footer).toContain('Chơi lại');
    expect(footer).toContain('Đổi bản đồ');
    // The scrolling body is closed before the footer opens: they are siblings.
    const body = html.slice(html.indexOf('data-testid="result-body"'), html.indexOf('<footer'));
    expect(body.match(/<\/div>/gu)?.length).toBe((body.match(/<div/gu)?.length ?? 0) + 1);
    expect(html).not.toContain('Bài tiếp theo');
    expect(render(ResultScreen, { props: { ...props, onnext: () => {} } }).body).toMatch(/data-testid="result-next"[^>]*>Bài tiếp theo/u);
  });

  it('is a modal dialog named by a heading that can take focus', () => {
    const html = resultHtml(REPORT);
    const dialog = /<div[^>]*data-testid="result-screen"[^>]*>/u.exec(html)?.[0] ?? '';
    expect(dialog).toContain('role="dialog"');
    expect(dialog).toContain('aria-modal="true"');
    const id = /aria-labelledby="([^"]+)"/u.exec(dialog)?.[1];
    const heading = /<h2[^>]*>/u.exec(html)?.[0] ?? '';
    expect(id).toBeTruthy();
    expect(heading).toContain(`id="${id}"`);
    expect(heading).toContain('tabindex="-1"');
  });
});
