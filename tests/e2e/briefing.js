/** The lesson briefing, shared by the browser tests: every tutorial run opens held on it. */

import { expect } from '@playwright/test';

/**
 * Waits for the briefing of a held run and closes it with "Bắt đầu lái", which starts the clock.
 * @param {import('@playwright/test').Page} page Page.
 * @param {{touch?: boolean}} [options] `touch` taps the button, as a player on a phone does.
 * @returns {Promise<void>} Resolves once the briefing is gone.
 */
export async function startDriving(page, { touch = false } = {}) {
  const button = page.getByTestId('briefing-close');
  await expect(button).toHaveText('Bắt đầu lái', { timeout: 20_000 });
  if (touch) await button.tap();
  else await button.click();
  await expect(page.getByTestId('briefing')).toHaveCount(0);
}
