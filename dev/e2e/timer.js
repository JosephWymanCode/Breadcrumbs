// Focus timer through the real UI, with Playwright's fake clock: node dev/e2e/timer.js
const assert = require('assert');
const { run } = require('./_lib');

run('timer', async ({ page, shot, state }) => {
  await page.clock.install();
  await page.reload();
  await page.waitForSelector('.focus');
  const dlg = page.locator('#timer'), time = page.locator('#tm-time');
  await shot('cards');

  // body-doubling link comes from Settings
  await page.locator('[data-set=open]').click();
  await page.locator('[name=bodyDoubleUrl]').fill('https://www.focusmate.com');
  await page.locator('[data-set=save]').click();
  await page.waitForSelector('#toast.show');
  assert.strictEqual((await state()).props.BODY_DOUBLE_URL, 'https://www.focusmate.com');
  await page.locator('#settings [data-set=close]').first().click();

  // start 5 min on the first focus card
  await page.locator('.focus').first().locator('.start').click();
  await dlg.waitFor();
  assert.strictEqual(await dlg.getAttribute('role'), 'dialog');
  assert.strictEqual(await page.locator('#tm-name').textContent(), 'Breadcrumbs');
  assert.strictEqual(await page.locator('#tm-step').textContent(), '→ deploy to Apps Script');
  assert.strictEqual(await time.textContent(), '05:00');
  assert.strictEqual(await page.locator('.presets [data-tm="5"]').getAttribute('aria-pressed'), 'true');
  assert.strictEqual(await page.locator('#tm-live').textContent(), '5 minutes left');
  assert.strictEqual(await page.locator('#tm-bd').getAttribute('href'), 'https://www.focusmate.com');
  assert(await page.locator('#tm-bd').isVisible(), 'body-double link shown');
  assert(await page.locator('#tm-tick').isVisible(), 'tick offered for the open step');
  assert(await page.locator('#cap').evaluate(el => el.inert), 'floating + is not usable behind the timer');

  await page.clock.fastForward('02:00');
  assert.strictEqual(await time.textContent(), '03:00');
  assert.strictEqual(await page.locator('#tm-live').textContent(), '3 minutes left');
  await page.waitForTimeout(400); // let the ring's short transition settle
  await shot('running');

  // pause holds the time, resume carries on
  await page.locator('#timer [data-tm="pause"]').click();
  await page.clock.fastForward('01:00');
  assert.strictEqual(await time.textContent(), '03:00', 'paused');
  await page.locator('#timer [data-tm="pause"]').click();

  // run to zero: prompt shows and the session is logged
  await page.clock.fastForward('03:00');
  await page.locator('#tm-msg').waitFor();
  assert.strictEqual(await time.textContent(), '00:00');
  await page.waitForFunction(() => /focused 5 min/.test(document.querySelector('.wins') && document.querySelector('.wins').textContent));
  await page.waitForTimeout(400);
  await shot('finished');
  await page.locator('#tm-tick').click();
  await page.waitForFunction(() => /^✓ deploy/.test(document.querySelector('#tm-step').textContent));
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Step ticked. Nice.');
  await page.locator('#timer [data-tm="done"]').click();
  await dlg.waitFor({ state: 'hidden' });
  assert(!(await state()).Projects.find(p => p.key === 'gh:breadcrumbs').nextStep, 'step ticked from the timer');
  assert(/focused 5 min/.test(await page.locator('.wins').textContent()), 'Done card shows the session');
  const acts = (await state()).Activity.filter(a => a.source === 'timer');
  assert.deepStrictEqual(acts.map(a => [a.key, a.detail]), [['gh:breadcrumbs', 'focused 5 min']], 'logged once');

  // leaving mid-session offers to resume on the next load
  await page.locator('.focus').nth(1).locator('.start').click();
  await page.clock.fastForward('01:00');
  await page.reload();
  await page.waitForSelector('.resume');
  await page.locator('[data-timer="resume"]').click();
  assert.strictEqual(await page.locator('#tm-name').textContent(), 'Guitar practice app');
  assert.strictEqual(await time.textContent(), '04:00');
  assert.strictEqual(await page.locator('.resume').count(), 0, 'resume card goes away');

  // Esc needs a second press; stop logs nothing
  await page.keyboard.press('Escape');
  await page.waitForSelector('#toast.show');
  assert(await dlg.isVisible(), 'first Esc only warns');
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden' });
  assert.strictEqual((await state()).Activity.filter(a => a.source === 'timer').length, 1, 'stop does not log');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('bc.timer')), null, 'saved session cleared');
}, { bothThemes: true });
