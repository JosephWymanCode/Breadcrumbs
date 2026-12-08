// Flexible day through the real UI: not today, snooze, energy. node dev/e2e/flexday.js
const assert = require('assert');
const { run } = require('./_lib');

const focusNames = page => page.$$eval('.focus .name', ns => ns.map(n => n.textContent));

run('flexday', async ({ page, shot, state }) => {
  await page.waitForSelector('.focus');
  await shot('today');

  // not today swaps a card: revive blog (pinned first), then say not today to it
  await page.locator('.list .item', { hasText: 'blog' }).locator('[data-a=revive]').click();
  await page.waitForFunction(() => document.querySelector('.focus .name').textContent === 'blog');
  await page.locator('.focus').first().locator('.row [data-a=skip]').click();
  await page.waitForSelector('#toast.show:has-text("Swapped in something else")');
  assert.deepStrictEqual(await focusNames(page), ['Breadcrumbs', 'Guitar practice app', 'Taxes 2026'], 'blog swapped out');
  const blog = (await state()).Projects.find(p => p.key === 'gh:blog');
  assert(blog.skipDate && !blog.focusDate, 'skipDate set and pin cleared');

  // energy low: lede changes and a project with a known next step moves up
  await page.locator('.focus', { hasText: 'Taxes 2026' }).locator('[data-edit=note]').click();
  await page.locator('input.inline').fill('find one receipt');
  await page.locator('input.inline').press('Enter');
  await page.waitForSelector('text=→ find one receipt');
  await page.locator('[data-energy=low]').click();
  await page.waitForSelector('text=Low energy day. One tiny step counts.');
  assert.deepStrictEqual(await focusNames(page), ['Breadcrumbs', 'Taxes 2026', 'Guitar practice app'], 'low energy order');
  assert.strictEqual(await page.locator('[data-energy=low]').getAttribute('aria-pressed'), 'true');
  assert.strictEqual(JSON.parse((await state()).props.ENERGY).level, 'low', 'energy saved');
  await shot('low');
  await page.locator('[data-energy=normal]').click();
  await page.waitForSelector('text=Pick one. Start with five minutes.');
  assert.deepStrictEqual(await focusNames(page), ['Breadcrumbs', 'Guitar practice app', 'Taxes 2026'], 'normal order back');

  // snooze chooser from the focus card ⋯ menu, then cancel
  await page.locator('.focus').first().locator('.menu summary').click();
  await page.locator('.focus').first().locator('.pop [data-a=snooze]').click();
  await page.locator('.focus').first().locator('.snz').waitFor();
  await shot('chooser');
  await page.locator('.snz [data-cancel]').click();
  assert.strictEqual(await page.locator('.snz').count(), 0, 'cancel closes the chooser');

  // not today from the ⋯ menu
  await page.locator('.focus', { hasText: 'Taxes 2026' }).locator('.menu summary').click();
  await page.locator('.focus', { hasText: 'Taxes 2026' }).locator('.pop [data-a=skip]').click();
  await page.waitForFunction(() => document.querySelectorAll('.focus').length === 2);

  // set everything aside: Today says the deck is cleared, kindly
  await page.locator('.focus').first().locator('.row [data-a=skip]').click();
  await page.waitForFunction(() => document.querySelectorAll('.focus').length === 1);
  await page.locator('.focus').first().locator('.row [data-a=skip]').click();
  await page.waitForSelector('text=You\'ve cleared the deck for today.');
  await shot('cleared');

  // snooze 1 week on a quiet project (Projects tab): leaves Going quiet, label on the row
  assert.strictEqual(await page.locator('.list .item', { hasText: 'Photo book' }).count(), 1);
  await page.locator('nav [data-tab=projects]').click();
  const row = page.locator('details.proj', { hasText: 'Photo book for Mom' });
  await row.locator('summary').click();
  await row.locator('[data-a=snooze]').click();
  await row.locator('.snz [data-arg="7"]').click();
  await page.waitForSelector('#toast.show:has-text("Snoozed")');
  await row.locator('summary .zz').waitFor();
  assert(/💤 until/.test(await row.locator('summary').textContent()), 'snooze label on the row');
  assert(await row.locator('[data-a=unsnooze]').isVisible(), 'unsnooze button in the open row');
  assert((await state()).Projects.find(p => p.key === 'drive:book').snoozeUntil, 'snoozeUntil saved');
  await shot('projects');
  await page.locator('nav [data-tab=today]').click();
  assert.strictEqual(await page.locator('.list .item', { hasText: 'Photo book' }).count(), 0, 'snoozed is not in Going quiet');

  // unsnooze brings it back
  await page.locator('nav [data-tab=projects]').click();
  await row.locator('summary').click();
  await row.locator('[data-a=unsnooze]').click();
  await page.waitForSelector('#toast.show:has-text("Back on your list")');
  assert.strictEqual((await state()).Projects.find(p => p.key === 'drive:book').snoozeUntil, '');
}, { bothThemes: true });
