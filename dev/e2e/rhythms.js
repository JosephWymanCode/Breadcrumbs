// Evening "Tomorrow, start with…" card opened from the push: node dev/e2e/rhythms.js
const assert = require('assert');
const { run } = require('./_lib');

run('rhythms', async ({ page, shot, state, base }) => {
  await page.goto(base + '/?plan=tomorrow');
  await page.waitForSelector('.plan');
  await page.locator('#plan-pick').selectOption('gh:blog');
  await page.locator('#plan-step').fill('reread the draft');
  await shot('plan');
  await page.locator('[data-plan=save]').click();
  await page.waitForSelector('#toast.show');
  assert.strictEqual(await page.locator('.plan').count(), 0, 'card closes after saving');
  const s = await state(), blog = s.Projects.find(p => p.key === 'gh:blog');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TZ_NAME || 'America/New_York' }).format(new Date());
  assert.strictEqual(blog.focusDate, new Date(Date.parse(today + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10), 'pinned for tomorrow');
  assert.strictEqual(blog.nextStep, 'reread the draft', 'step saved');
  await shot('saved');

  // without the param there is no card; "Not now" closes it
  await page.goto(base + '/');
  await page.waitForSelector('.focus');
  assert.strictEqual(await page.locator('.plan').count(), 0, 'no card without plan=tomorrow');
  await page.goto(base + '/?plan=tomorrow');
  await page.locator('[data-plan=skip]').click();
  assert.strictEqual(await page.locator('.plan').count(), 0, 'Not now closes it');

  // after the evening hour the card shows by itself (pushes can't carry ?plan=), until something is pinned ahead
  await fetch(base + '/dev/reset');
  const k = (await state()).props.SECRET;
  await fetch(base + '/rpc/saveSettings', { method: 'POST', body: JSON.stringify([k, { eveningHour: '0' }]) });
  await page.goto(base + '/');
  await page.waitForSelector('.plan');
  await page.locator('[data-plan=skip]').click();
  assert.strictEqual(await page.locator('.plan').count(), 0, 'Not now closes the automatic card too');
}, { bothThemes: true });
