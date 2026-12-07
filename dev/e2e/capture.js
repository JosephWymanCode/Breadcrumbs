// Quick capture -> inbox -> project / next step, and adding a project by hand: node dev/e2e/capture.js
const assert = require('assert');
const { run } = require('./_lib');

run('capture', async ({ page, shot, state }) => {
  await page.waitForSelector('.focus');
  assert.strictEqual(await page.locator('text=Inbox').count(), 0, 'no inbox when empty');

  // two thoughts in a row; the box stays open and focused
  await page.locator('#cap').click();
  const box = page.locator('#capin');
  assert(await box.evaluate(el => el === document.activeElement), 'autofocused');
  await box.fill('learn piano');
  await box.press('Enter');
  await box.fill('buy new strings');
  await box.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.thought').length === 2);
  assert(await page.locator('#capbox').isVisible(), 'box stays open');
  assert(await box.evaluate(el => el === document.activeElement), 'still focused for the next thought');
  await shot('capturing');
  await page.locator('#capx').click();
  assert(await page.locator('#cap').isVisible(), '+ is back after closing');
  await shot('inbox');
  assert.deepStrictEqual((await state()).Inbox.map(i => i.text).sort(), ['buy new strings', 'learn piano']);

  // make one a project
  await page.locator('.thought', { hasText: 'learn piano' }).locator('[data-ia=project]').click();
  await page.waitForFunction(() => document.querySelectorAll('.thought').length === 1);
  let st = await state();
  const piano = st.Projects.find(p => p.key === 'me:learn-piano');
  assert(piano && piano.state === 'kept' && piano.name === 'learn piano', 'project created');

  // attach the other as a next step
  await page.locator('.thought select.attach').selectOption('pc:guitar');
  await page.waitForFunction(() => !document.querySelector('.thought'));
  st = await state();
  assert.strictEqual(st.Projects.find(p => p.key === 'pc:guitar').nextStep, 'buy new strings');
  assert(st.Inbox.every(i => i.state === 'done'), 'inbox cleared');
  assert.strictEqual(await page.locator('h2', { hasText: 'Inbox' }).count(), 0, 'inbox hides when empty');

  // add a project yourself in the New tab
  await page.locator('nav [data-tab=new]').click();
  await shot('new');
  await page.locator('#addproj').click();
  await page.locator('input.inline').fill('Garden beds');
  await page.locator('input.inline').press('Enter');
  await page.waitForSelector('#toast.show');
  st = await state();
  assert.strictEqual(st.Projects.find(p => p.key === 'me:garden-beds').state, 'kept');
  await page.locator('nav [data-tab=projects]').click();
  const row = page.locator('details.proj', { hasText: 'Garden beds' });
  await row.locator('summary').click();
  assert(await row.locator('text=You added').count(), 'source label');
  await shot('projects');
}, { bothThemes: true });
