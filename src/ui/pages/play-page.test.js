import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import hudStates from '../../../tests/fixtures/hud-states.json';
import mapsIndex from '../../../tests/fixtures/maps-index.json';
import { VEHICLES } from '../lib/catalog.js';
import { briefingView } from '../lib/briefing.js';
import { startErrorView } from '../lib/hud-view.js';
import PlayPage from './play-page.svelte';
import Host from './play-page.test-host.svelte';

/** @typedef {import('../../contracts/hud.js').HudState} HudState */
/** @typedef {import('../../contracts/score.js').Breach} Breach */

const PAUSED = /** @type {HudState} */ (/** @type {unknown} */ (hudStates.paused));
const BREACHES = /** @type {Breach[]} */ (/** @type {unknown} */ (hudStates.withToasts.toasts));
const LESSON = /** @type {import('../../contracts/catalog.js').MapIndexEntry} */ (/** @type {unknown} */ (mapsIndex[0]));
const noop = () => {};

/**
 * Server-rendered markup of one panel, without Svelte's comments.
 * @param {string} panel Panel snippet.
 * @param {unknown} [args] Its argument.
 * @returns {string} Markup.
 */
function panelHtml(panel, args) {
  return render(Host, { props: { panel: /** @type {'pausePanel'} */ (panel), args } }).body.replace(/<!--[\s\S]*?-->/gu, '');
}

/**
 * A panel is a labelled, non-modal dialog whose label is a heading that can take focus.
 * @param {string} html Markup.
 */
function expectLabelledDialog(html) {
  const id = /role="dialog"[^>]*aria-labelledby="([^"]+)"/u.exec(html)?.[1];
  expect(id).toBeTruthy();
  expect(html).toMatch(new RegExp(`<h2[^>]*id="${id}"[^>]*tabindex="-1"`, 'u'));
  expect(html).not.toContain('aria-modal');
}

describe('briefing panel', () => {
  const briefing = briefingView(LESSON, { legalClass: 'car', preset: 'simple', mode: 'scored' });

  it('shows the goal, every rule, the keyed actions and the limit', () => {
    const html = panelHtml('briefingPanel', { briefing, showKeys: true, closeLabel: 'Bắt đầu lái', onclose: noop });
    expectLabelledDialog(html);
    expect(html).toContain(LESSON.name.vi);
    expect(html).toContain(LESSON.briefing?.goal.vi);
    for (const rule of LESSON.briefing?.rules ?? []) expect(html).toContain(rule.vi);
    expect(html).toMatch(/Ga\s*<kbd[^>]*>W<\/kbd>/u);
    expect(html).toMatch(/Phanh chân\s*<kbd[^>]*>S<\/kbd>/u);
    expect(html).toMatch(/data-testid="briefing-limit"[^>]*>.*2:00/u);
    expect(html).toMatch(/data-testid="briefing-close"[^>]*>Bắt đầu lái</u);
  });

  it('shows names without keys on touch', () => {
    const html = panelHtml('briefingPanel', { briefing, showKeys: false, closeLabel: 'Bắt đầu lái', onclose: noop });
    expect(html).toContain('Phanh chân');
    expect(html).not.toContain('<kbd');
  });
});

describe('pause panel', () => {
  const args = { state: PAUSED, breaches: [], onresume: noop, onrestart: noop, onquit: noop };

  it('is a labelled dialog and lists nothing after a clean drive', () => {
    const html = panelHtml('pausePanel', args);
    expectLabelledDialog(html);
    expect(html).not.toContain('Lỗi trong lượt này');
    expect(html).not.toContain('data-testid="pause-briefing"');
    expect(html).not.toContain('data-testid="pause-graphics"');
  });

  it('lists the breaches of the run with their citations', () => {
    const breaches = [BREACHES[0], BREACHES[1]];
    const html = panelHtml('pausePanel', { ...args, breaches });
    expect(html).toContain('Lỗi trong lượt này (2)');
    expect(html.match(/data-testid="pause-breach"/gu)).toHaveLength(2);
    for (const b of breaches) expect(html).toContain(b.title.vi);
    expect(html).toContain('data-testid="breach-citation"');
    expect(html).toContain('data-testid="breach-deduction"');
    expect(panelHtml('pausePanel', { ...args, state: { ...PAUSED, mode: 'free' }, breaches })).not.toContain('data-testid="breach-deduction"');
  });

  it('offers the briefing again only when the map has one', () => {
    expect(panelHtml('pausePanel', { ...args, onbriefing: noop })).toMatch(/data-testid="pause-briefing"[^>]*>Xem lại hướng dẫn</u);
  });

  it('explains a pause the graphics caused', () => {
    expect(panelHtml('pausePanel', { ...args, state: { ...PAUSED, pauseCause: 'graphics' } })).toContain(
      'Đồ hoạ bị gián đoạn. Bấm Tiếp tục khi hình ảnh trở lại, hoặc Chơi lại.',
    );
  });
});

describe('rotate prompt', () => {
  it('asks for landscape in a labelled dialog', () => {
    const html = panelHtml('rotatePrompt');
    expectLabelledDialog(html);
    expect(html).toContain('Xoay ngang điện thoại để lái');
  });
});

describe('start-error panel', () => {
  for (const code of /** @type {const} */ (['webgl', 'chunk', 'map', 'unknown'])) {
    it(`offers ${code === 'chunk' ? 'a reload, not a retry' : 'a retry, not a reload'} and the way home for "${code}"`, () => {
      const { message, action } = startErrorView({ code });
      const html = panelHtml('startErrorPanel', { message, onretry: action === 'retry' ? noop : undefined, onreload: action === 'reload' ? noop : undefined });
      expect(html).toContain(message);
      expect(html.includes('>Thử lại<')).toBe(code !== 'chunk');
      expect(html.includes('>Tải lại trang<')).toBe(code === 'chunk');
      expect(html).toMatch(/href="#\/"[^>]*>Về trang chủ</u);
    });
  }
});

describe('play page', () => {
  it('names a missing game with only the way home', () => {
    const { body } = render(PlayPage, { props: { game: null, canvas: null, mapId: 'm', vehicleId: VEHICLES[0].id, vehicles: VEHICLES, mapEntry: LESSON } });
    expect(body).toContain('Trò chơi chưa sẵn sàng.');
    expect(body).toContain('Về trang chủ');
    for (const id of ['play-error-retry', 'play-error-reload', 'briefing']) expect(body).not.toContain(`data-testid="${id}"`);
  });
});
