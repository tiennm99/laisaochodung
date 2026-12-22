import { expect, test } from '@playwright/test';
import { KEY_BINDINGS } from '../../src/contracts/controls.js';
import { startDriving } from './briefing.js';

/**
 * What surrounds the driving, on the shipped build: the first choice of a new player and the one
 * remembered later, the held start behind the briefing, keys on the pause panel, a paused picture
 * that survives a resize and a lost graphics context, the way out of a failed start, and the prompt
 * to turn an upright phone.
 */

/** First key of each action, from the game's own bindings. */
const KEY = Object.fromEntries(KEY_BINDINGS.map((b) => [b.action, b.keys[0]]));
const LESSON_1 = 'tutorial-01-co-ban';
const LESSON_2 = 'tutorial-02-nga-tu';

/**
 * Opens a lesson by its play link, up to its briefing.
 * @param {import('@playwright/test').Page} page Page.
 * @returns {Promise<void>} Resolves once the briefing shows.
 */
async function openLesson(page) {
  await page.goto(`/#/play?map=${LESSON_1}&vehicle=car-sedan`);
  await expect(page.getByTestId('briefing')).toBeVisible({ timeout: 20_000 });
}

/**
 * Colours in the game picture, with everything the page draws over it hidden for the reading. An
 * empty canvas shows the plain page behind it: one colour.
 * @param {import('@playwright/test').Page} page Page.
 * @returns {Promise<number>} Distinct colours, in steps of 8 per channel.
 */
async function pictureColours(page) {
  const cover = (/** @type {boolean} */ hidden) =>
    page.evaluate((hide) => {
      for (const el of document.querySelectorAll('[data-testid="play-screen"] > :not([data-testid="canvas-mount"])')) {
        /** @type {HTMLElement} */ (el).style.visibility = hide ? 'hidden' : '';
        for (const child of el.querySelectorAll('*')) /** @type {HTMLElement} */ (child).style.visibility = hide ? 'hidden' : '';
      }
    }, hidden);
  await cover(true);
  const png = await page.screenshot();
  await cover(false);
  return page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d'));
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const seen = new Set();
    for (let i = 0; i < data.length; i += 4) seen.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3));
    return seen.size;
  }, png.toString('base64'));
}
/** A drawn street has hundreds of colours; an empty canvas has one. */
const DRAWN_COLOURS = 50;

test('a new player starts on Bài 1, and the vehicle and map of a run are chosen again later', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByTestId(`map-${LESSON_1}`)).toBeChecked();
  await expect(page.getByTestId('start-choice')).toContainText('Bài 1');
  await expect(page.getByTestId('start-button')).toBeInViewport({ ratio: 1 });

  await page.getByTestId('vehicle-scooter').check();
  await page.getByTestId(`map-${LESSON_2}`).check();
  await page.getByTestId('start-button').click();
  await startDriving(page);
  await page.keyboard.press(KEY.pause);
  await page.getByTestId('pause-quit').click();
  await page.getByTestId('result-change-map').click();
  await expect(page.getByTestId(`map-${LESSON_2}`)).toBeChecked();
  await page.reload();
  await expect(page.getByTestId(`map-${LESSON_2}`)).toBeChecked();
  await expect(page.getByTestId('vehicle-scooter')).toBeChecked();
});

test('the briefing holds the clock until its button is pressed; on the pause panel Space presses the focused button', async ({ page }) => {
  await openLesson(page);
  await expect(page.getByTestId('briefing-rules').locator('li')).not.toHaveCount(0);
  const clock = page.getByTestId('hud-time-left');
  const full = await clock.innerText();
  // Neither time nor the driving and pause keys start or pause a held run.
  await page.keyboard.press(KEY.throttle);
  await page.keyboard.press(KEY.pause);
  await page.waitForTimeout(2500);
  await expect(clock).toHaveText(full);
  await expect(page.getByTestId('pause-overlay')).toHaveCount(0);

  await startDriving(page);
  await expect(clock).not.toHaveText(full, { timeout: 15_000 });

  await page.keyboard.press(KEY.pause);
  await expect(page.getByTestId('pause-overlay')).toBeVisible();
  await page.getByTestId('pause-resume').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('pause-overlay')).toHaveCount(0);
});

test('a paused run keeps its picture through a resize', async ({ page }) => {
  await openLesson(page);
  await startDriving(page);
  await page.keyboard.press(KEY.pause);
  await expect(page.getByTestId('pause-overlay')).toBeVisible();
  const canvas = page.getByTestId('game-canvas');
  const before = await canvas.evaluate((c) => /** @type {HTMLCanvasElement} */ (c).width);
  await page.setViewportSize({ width: 1000, height: 640 });
  await expect.poll(() => canvas.evaluate((c) => /** @type {HTMLCanvasElement} */ (c).width)).not.toBe(before);
  expect(await pictureColours(page)).toBeGreaterThan(DRAWN_COLOURS);
});

test('a lost graphics context pauses the run and says why; once it is back the run goes on', async ({ page }) => {
  await openLesson(page);
  await startDriving(page);
  const canvas = page.getByTestId('game-canvas');
  const extension = await canvas.evaluateHandle((c) => {
    const ext = /** @type {HTMLCanvasElement} */ (c).getContext('webgl2')?.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('No WEBGL_lose_context');
    ext.loseContext();
    return ext;
  });
  await expect(page.getByTestId('pause-overlay')).toBeVisible();
  await expect(page.getByTestId('pause-graphics')).toBeVisible();
  expect(await pictureColours(page)).toBeLessThan(DRAWN_COLOURS);
  // Nobody drives blind: resuming without a picture stays paused.
  await page.getByTestId('pause-resume').click();
  await expect(page.getByTestId('pause-graphics')).toBeVisible();

  await extension.evaluate((ext) => ext.restoreContext());
  await expect.poll(() => pictureColours(page), { timeout: 15_000 }).toBeGreaterThan(DRAWN_COLOURS);
  await page.getByTestId('pause-resume').click();
  await expect(page.getByTestId('pause-overlay')).toHaveCount(0);
});

test('a renderer chunk that does not load asks for a page reload, which starts the run', async ({ page }) => {
  const chunk = '**/assets/render-*.js';
  await page.route(chunk, (route) => route.abort());
  await page.goto(`/#/play?map=${LESSON_1}&vehicle=car-sedan`);
  await expect(page.getByTestId('play-error-reload')).toHaveText('Tải lại trang', { timeout: 20_000 });
  await expect(page.getByTestId('play-error-retry')).toHaveCount(0);
  await page.unroute(chunk);
  await page.getByTestId('play-error-reload').click();
  await startDriving(page);
});

test('a map that does not load can be tried again without a reload', async ({ page }) => {
  const file = `**/maps/${LESSON_1}.json`;
  await page.route(file, (route) => route.abort());
  await page.goto(`/#/play?map=${LESSON_1}&vehicle=car-sedan`);
  await expect(page.getByTestId('play-error-retry')).toHaveText('Thử lại', { timeout: 20_000 });
  await expect(page.getByTestId('play-error-reload')).toHaveCount(0);
  await page.unroute(file);
  await page.getByTestId('play-error-retry').click();
  await startDriving(page);
});

/**
 * Ends the run from the pause panel, up to the result screen.
 * @param {import('@playwright/test').Page} page Page.
 * @returns {Promise<void>} Resolves once the result shows.
 */
async function finishRun(page) {
  await page.keyboard.press(KEY.pause);
  await page.getByTestId('pause-quit').click();
  await expect(page.getByTestId('result-retry')).toBeVisible();
}

test('a restart hides the old panel while it loads, and leaving then starts no hidden run', async ({ page }) => {
  await openLesson(page);
  await startDriving(page);
  await finishRun(page);
  /** @type {(value?: unknown) => void} */
  let release = () => {};
  const gate = new Promise((resolve) => (release = resolve));
  let answered = 0;
  await page.route(`**/maps/${LESSON_1}.json`, async (route) => {
    await gate;
    await route.continue();
    answered += 1;
  });
  await page.getByTestId('result-retry').click();
  await expect(page.getByTestId('result-retry')).toHaveCount(0);
  await expect(page.getByTestId('play-screen')).toContainText('Đang tải bản đồ…');
  await page.goto('/#/');
  await expect(page.getByTestId('start-button')).toBeVisible();
  release();
  await expect.poll(() => answered).toBe(1);
  // A running session takes its keys from the page; watch for one long enough for a run to start.
  const taken = () =>
    page.evaluate(() => {
      const event = new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    });
  for (let i = 0; i < 15; i += 1) {
    expect(await taken()).toBe(false);
    await page.waitForTimeout(200);
  }
});

test('a restart whose map does not load says why and can be tried again', async ({ page }) => {
  await openLesson(page);
  await startDriving(page);
  await finishRun(page);
  const file = `**/maps/${LESSON_1}.json`;
  await page.route(file, (route) => route.abort());
  await page.getByTestId('result-retry').click();
  await expect(page.getByTestId('play-error')).toContainText('Không tải được bản đồ');
  await page.unroute(file);
  await page.getByTestId('play-error-retry').click();
  await startDriving(page);
});

test('with storage blocked, the vehicle, map and control preset hold for the visit', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/#/');
  await page.getByTestId('vehicle-scooter').check();
  await page.getByTestId('preset-real').check();
  await page.getByTestId(`map-${LESSON_2}`).check();
  await page.getByTestId('start-button').click();
  await startDriving(page);
  await page.keyboard.press(KEY.pause);
  await expect(page.getByTestId('pause-preset')).toContainText('Thực tế');
  await page.getByTestId('pause-quit').click();
  await page.getByTestId('result-change-map').click();
  for (const id of ['vehicle-scooter', 'preset-real', `map-${LESSON_2}`]) await expect(page.getByTestId(id)).toBeChecked();
});

test('an upright phone is asked to turn, before and during a run', async ({ page }) => {
  const upright = { width: 390, height: 844 };
  const landscape = { width: 844, height: 390 };
  await page.setViewportSize(upright);
  await page.goto(`/#/play?map=${LESSON_1}&vehicle=car-sedan`);
  const prompt = page.getByTestId('rotate-prompt');
  await expect(prompt).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('briefing')).toHaveCount(0);
  await page.setViewportSize(landscape);
  await expect(prompt).toHaveCount(0);
  await startDriving(page);
  // Turning the phone during the run pauses it, and turning it back leaves it paused.
  await page.setViewportSize(upright);
  await expect(prompt).toBeVisible();
  await page.setViewportSize(landscape);
  await expect(prompt).toHaveCount(0);
  await expect(page.getByTestId('pause-overlay')).toBeVisible();
});

test.describe('on a device with both touch and a mouse', () => {
  test.use({ hasTouch: true });

  test('the first mouse click on "Bắt đầu lái" starts the run', async ({ page }) => {
    await openLesson(page);
    // The page opens as on a phone, without key names; the press of the mouse brings them out. The
    // button must not move from under the pointer between that press and its release.
    await expect(page.getByTestId('briefing-actions').locator('kbd')).toHaveCount(0);
    // Raw mouse events: `click()` would quietly try again after a miss.
    const box = /** @type {{x: number, y: number, width: number, height: number}} */ (await page.getByTestId('briefing-close').boundingBox());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    await expect(page.getByTestId('briefing')).toHaveCount(0);

    // Opened again after the mouse was used, the briefing names the keys.
    await page.keyboard.press('Escape');
    await page.getByTestId('pause-briefing').click();
    await expect(page.getByTestId('briefing-actions').locator('kbd')).not.toHaveCount(0);
  });
});
