// Core flows through the real UI + real Code.gs: node dev/e2e/smoke.js
const assert = require('assert');
const { run } = require('./_lib');

run('smoke', async ({ page, shot, state }) => {
  await page.waitForSelector('.focus');
  assert.strictEqual(await page.locator('.focus').count(), 3, 'three focus cards');
  await shot('today');

  // tiny next step on the 2nd focus card
  await page.locator('.focus').nth(1).locator('[data-edit=note]').click();
  await page.locator('input.inline').fill('tune string 3');
  await page.locator('input.inline').press('Enter');
  await page.waitForSelector('text=→ tune string 3');
  assert((await state()).Projects.find(p => p.key === 'pc:guitar').nextStep === 'tune string 3', 'next step saved to the sheet');

  // revive a quiet project
  const quiet = page.locator('.list .item', { hasText: 'blog' });
  await quiet.locator('[data-a=revive]').click();
  await page.waitForSelector('#toast.show');
  await page.waitForFunction(() => [...document.querySelectorAll('.focus .name')].some(n => n.textContent === 'blog'));
  assert((await state()).Projects.find(p => p.key === 'gh:blog').focusDate, 'revive pins for today');

  // keep a new project
  await page.locator('nav [data-tab=new]').click();
  await shot('new');
  await page.locator('[data-a=keep]').first().click();
  await page.waitForSelector('text=All caught up');
  assert.strictEqual((await state()).Projects.find(p => p.key === 'pc:resume').state, 'kept');

  // projects tab: park via expanded row
  await page.locator('nav [data-tab=projects]').click();
  const row = page.locator('details.proj', { hasText: 'Taxes 2026' });
  await row.locator('summary').click();
  await row.locator('[data-a=park]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('h2')].some(h => /Parked/.test(h.textContent)));
  await shot('projects');
  assert.strictEqual((await state()).Projects.find(p => p.key === 'drive:taxes').state, 'parked');
}, { bothThemes: true });
