// Micro-steps through the real UI + real Code.gs: node dev/e2e/steps.js
const assert = require('assert');
const { run } = require('./_lib');

run('steps', async ({ page, shot, state }) => {
  const guitar = () => page.locator('details.proj', { hasText: 'Guitar practice app' });
  const steps = async () => JSON.parse((await state()).Projects.find(p => p.key === 'pc:guitar').steps || '[]');

  // add 3 steps in a row from the expanded project; the input stays open between them
  await page.waitForSelector('.focus');
  await page.locator('nav [data-tab=projects]').click();
  await guitar().locator('summary.item').click();
  await guitar().locator('[data-edit=step-add]').click();
  for (const t of ['open tuner.ts', 'fix the needle', 'push it']) {
    await page.locator('input.inline').fill(t);
    await page.locator('input.inline').press('Enter');
    await guitar().locator('.stxt', { hasText: t }).waitFor();
  }
  assert(await page.locator('input.inline').isVisible(), 'add input stays open for rapid entry');
  await page.locator('input.inline').press('Escape');
  assert.deepStrictEqual((await steps()).map(s => s.text), ['open tuner.ts', 'fix the needle', 'push it']);
  await shot('list');

  // tick the first one from the focus card: the next one appears, Done shows it
  await page.locator('nav [data-tab=today]').click();
  const card = page.locator('.focus', { hasText: 'Guitar practice app' });
  assert.strictEqual(await card.locator('.next').textContent(), '→ open tuner.ts');
  assert.strictEqual(await card.locator('.cnt').textContent(), '1 of 3');
  await card.locator('.tick').click();
  await card.locator('.next', { hasText: 'fix the needle' }).waitFor();
  assert.strictEqual(await card.locator('.cnt').textContent(), '2 of 3');
  await page.locator('.wins', { hasText: 'done: open tuner.ts' }).waitFor();
  const st = await state();
  assert(st.Activity.some(a => a.source === 'step' && a.key === 'pc:guitar' && a.detail === 'done: open tuner.ts'), 'activity row logged');
  assert.strictEqual(st.Projects.find(p => p.key === 'pc:guitar').nextStep, 'fix the needle', 'nextStep synced');
  await shot('today');

  // reorder and delete from the project row
  await page.locator('nav [data-tab=projects]').click();
  await guitar().locator('summary.item').click();
  assert.strictEqual(await guitar().locator('.donel summary').textContent(), '✓ 1 done');
  await guitar().locator('.step', { hasText: 'push it' }).locator('[data-a=step-top]').click();
  await guitar().locator('.step.first', { hasText: 'push it' }).waitFor();
  assert.deepStrictEqual((await steps()).map(s => s.text), ['push it', 'open tuner.ts', 'fix the needle']);
  const row = guitar().locator('.step', { hasText: 'fix the needle' });
  await row.locator('.menu summary').click();
  await shot('menu');
  await row.locator('[data-a=step-del]').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.stxt')].some(n => n.textContent === 'fix the needle'));
  assert.deepStrictEqual((await steps()).map(s => s.text), ['push it', 'open tuner.ts']);

  // tap text to edit
  await guitar().locator('.stxt', { hasText: 'push it' }).click();
  await page.locator('input.inline').fill('push it tonight');
  await page.locator('input.inline').press('Enter');
  await guitar().locator('.stxt', { hasText: 'push it tonight' }).waitFor();
  assert.strictEqual((await state()).Projects.find(p => p.key === 'pc:guitar').nextStep, 'push it tonight');
  await shot('projects');
}, { bothThemes: true });
