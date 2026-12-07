// First-run cards and the Settings screen through the real UI: node dev/e2e/settings.js
const assert = require('assert');
const { run } = require('./_lib');

run('settings', async ({ page, shot, state }) => {
  // onboarding: three cards, once
  await page.waitForSelector('#onboard');
  await shot('onboarding');
  for (const label of ['Next', 'Next', 'Got it']) {
    assert.strictEqual(await page.locator('#onb-next').textContent(), label);
    await page.locator('#onb-next').click();
  }
  assert.strictEqual(await page.locator('#onboard').count(), 0, 'onboarding closes');
  await page.reload();
  await page.waitForSelector('.focus');
  assert.strictEqual(await page.locator('#onboard').count(), 0, 'onboarding shows only once');

  // settings: change the block length, save, reload, still there
  await page.locator('.gear').click();
  await page.waitForSelector('[name=focusMinutes]');
  assert(await page.locator('nav').isHidden(), 'tab bar hidden in settings');
  assert.strictEqual(await page.locator('[name=focusMinutes]').inputValue(), '45');
  assert.strictEqual(await page.locator('#settings .item', { hasText: 'GitHub' }).last().locator('small').textContent(), 'Not set up');
  await shot('open');
  await page.locator('[name=focusMinutes]').fill('5');
  await page.locator('[data-set=save]').click();
  await page.waitForSelector('#toast.show:has-text("15 to 120")');
  await page.locator('[name=focusMinutes]').fill('60');
  await page.locator('[name=githubToken]').fill('ghp_e2etoken');
  await page.locator('[data-set=save]').click();
  await page.waitForSelector('#toast.show:has-text("Saved")');
  const st = await state();
  assert.strictEqual(st.props.FOCUS_MINUTES, '60', 'saved to script properties');
  assert.strictEqual(st.props.GITHUB_TOKEN, 'ghp_e2etoken');
  assert.strictEqual(await page.locator('[name=githubToken]').inputValue(), '', 'token is never shown again');
  assert(!(await page.content()).includes('ghp_e2etoken'), 'token not in the page');

  await page.locator('[data-set=secret]').click();
  assert.strictEqual(await page.locator('#settings input[aria-label=Secret]').inputValue(), st.props.SECRET, 'show reveals the secret');

  await page.reload();
  await page.locator('.gear').click();
  await page.waitForSelector('[name=focusMinutes]');
  assert.strictEqual(await page.locator('[name=focusMinutes]').inputValue(), '60', 'value persisted');
  await shot('full');
  await page.locator('[data-set=close]').first().click();
  await page.waitForSelector('.focus');
}, { bothThemes: true, onboarding: true });
