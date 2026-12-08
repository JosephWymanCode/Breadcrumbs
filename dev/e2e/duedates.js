// Optional hard dates through the real UI: node dev/e2e/duedates.js
const assert = require('assert');
const { run } = require('./_lib');

run('duedates', async ({ page, shot, state }) => {
  await page.waitForSelector('.focus');
  const soon = await page.evaluate(() => { const d = new Date(Date.now() + 3 * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  await page.locator('nav [data-tab=projects]').click();
  const row = page.locator('details.proj', { hasText: 'blog' }); // dormant: not in focus today
  await row.locator('summary.item').click();
  await row.locator('input.duepick').fill(soon);
  await page.waitForSelector('#toast.show:has-text("come up")');
  assert.strictEqual((await state()).Projects.find(p => p.key === 'gh:blog').dueDate, soon, 'date saved');
  await page.locator('nav [data-tab=today]').click();
  const card = page.locator('.focus', { hasText: 'blog' });
  await card.waitFor();
  assert(/by \w{3}/.test(await card.locator('.meta').innerText()), 'focus card shows the date gently');
  assert(!/overdue/i.test(await page.locator('#app').innerText()));
  assert.strictEqual(await card.locator('.whyf').innerText(), await card.locator('.meta .due').innerText().then(t => 'Needs to happen ' + t), 'says why it is here');
  assert.strictEqual(await page.locator('.list .item[data-key="gh:blog"]').count(), 0, 'not also in Going quiet');
  await shot('today');
  // clear it
  await page.locator('nav [data-tab=projects]').click();
  const r2 = page.locator('details.proj', { hasText: 'blog' });
  if (!(await r2.getAttribute('open'))) await r2.locator('summary.item').click();
  await r2.locator('input.duepick').fill('');
  await page.waitForSelector('#toast.show:has-text("Date cleared")');
  assert.strictEqual((await state()).Projects.find(p => p.key === 'gh:blog').dueDate, '');
});
