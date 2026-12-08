// "Help me start" through the real UI: node dev/e2e/helpstart.js
const assert = require('assert');
const { run } = require('./_lib');

run('helpstart', async ({ page, shot, state }) => {
  await page.waitForSelector('.focus');
  const card = page.locator('.focus', { hasText: 'Guitar practice app' });
  await card.locator('[data-help]').click();
  await page.waitForSelector('.help .idea');
  await shot('ideas');
  assert(/Some ideas/.test(await card.locator('.help').innerText()), 'built-in ideas say so');
  const pick = await card.locator('.help .idea').nth(1).innerText();
  await card.locator('.help .idea').nth(1).click();
  await page.waitForSelector('#toast.show:has-text("Added")');
  const p = (await state()).Projects.find(x => x.key === 'pc:guitar');
  assert.strictEqual('+ ' + p.nextStep, pick, 'the picked idea becomes the next step');
  assert.strictEqual(await page.locator('.focus', { hasText: 'Guitar practice app' }).locator('[data-help]').count(), 0, 'with a next step, no Help button');
  // Not these: nothing saved
  const other = page.locator('.focus', { hasText: 'Taxes' });
  await other.locator('[data-help]').click();
  await other.locator('.help [data-cancel]').click();
  assert.strictEqual(await page.locator('.help').count(), 0);
  assert.strictEqual((await state()).Projects.find(x => x.key === 'drive:taxes').steps || '', '');
}, { bothThemes: true });
