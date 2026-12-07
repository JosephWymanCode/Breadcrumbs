// Finish, celebrate, "back on it?", reopen and the breadcrumb trail through the real UI: node dev/e2e/finish.js
const assert = require('assert');
const { run } = require('./_lib');

run('finish', async ({ page, shot, state, base }) => {
  await page.waitForSelector('.focus');

  // finish the first focus card from its ⋯ menu: sparks, toast, gone from focus
  const card = page.locator('.focus', { hasText: 'Breadcrumbs' });
  await card.locator('.menu summary').click();
  await card.locator('[data-a=finish]').click();
  assert(await page.locator('.spark').count() > 0, 'celebration burst');
  await page.waitForSelector('#toast.show:has-text("Finished!")');
  await shot('celebrate');
  await page.waitForFunction(() => ![...document.querySelectorAll('.focus .name')].some(n => n.textContent === 'Breadcrumbs'));
  assert.strictEqual((await state()).Projects.find(p => p.key === 'gh:breadcrumbs').state, 'done');

  // it sits under a collapsed Finished section on Projects
  await page.locator('nav [data-tab=projects]').click();
  const fin = page.locator('details.fin');
  assert(!(await fin.evaluate(d => d.open)), 'finished starts collapsed');
  await fin.locator('summary').click();
  await fin.locator('.item', { hasText: 'Breadcrumbs' }).waitFor();

  // trail: expand a project row and see its breadcrumbs
  const row = page.locator('details.proj', { hasText: 'Guitar practice app' });
  await row.locator('summary').click();
  await row.locator('.trail li', { hasText: 'edited src/tuner.ts' }).waitFor();
  await page.waitForTimeout(1300); // let the burst and fade-ins settle
  await shot('projects');

  // new PC activity on the finished project asks "Back on it?" instead of reopening
  const secret = (await state()).props.SECRET;
  await fetch(base + '/exec', { method: 'POST', body: JSON.stringify({ secret, items: [{ name: 'Breadcrumbs', file: 'notes.md', time: new Date().toISOString() }] }) });
  await page.reload();
  await page.waitForSelector('.focus');
  assert.strictEqual(await page.locator('nav [data-tab=new] .badge').textContent(), '2', 'badge counts the stirred project');
  await page.locator('nav [data-tab=new]').click();
  const back = page.locator('.card', { hasText: 'Back on it? Breadcrumbs had new activity' });
  await back.waitFor();
  await page.waitForTimeout(400);
  await shot('back-on-it');
  assert.strictEqual((await state()).Projects.find(p => p.key === 'gh:breadcrumbs').state, 'done', 'still done until you say so');

  // reopen it: back in focus
  await back.locator('[data-a=reopen]').click();
  await page.waitForSelector('#toast.show:has-text("Reopened")');
  assert.strictEqual((await state()).Projects.find(p => p.key === 'gh:breadcrumbs').state, 'kept');
  await page.locator('nav [data-tab=today]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.focus .name')].some(n => n.textContent === 'Breadcrumbs'));
}, { bothThemes: true });
