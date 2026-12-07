// Undo, search, keyboard and error states through the real UI: node dev/e2e/a11y.js
const assert = require('assert');
const { run } = require('./_lib');

run('a11y', async ({ page, shot, state }) => {
  await page.waitForSelector('.focus');
  const active = () => page.evaluate(() => { const a = document.activeElement; return a === document.body ? 'body' : a.outerHTML.slice(0, 80); });

  // Tab reaches the first focus card's ⋯ menu, Enter opens it, Escape closes it
  for (let i = 0; i < 20 && !(await page.evaluate(() => document.activeElement.matches('.focus .menu summary'))); i++) await page.keyboard.press('Tab');
  assert(await page.evaluate(() => document.activeElement.matches('.focus .menu summary')), 'Tab reaches the ⋯ menu');
  await page.keyboard.press('Enter');
  assert.strictEqual(await page.locator('.focus .menu[open]').count(), 1, 'Enter opens the menu');
  await shot('menu');
  const key = await page.locator('.focus .menu[open]').evaluate(m => m.closest('[data-key]').dataset.key);

  // park from the menu by keyboard -> toast with Undo; focus isn't dropped to <body>
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); // Pin, then Park it
  assert(/data-a="park"/.test(await active()), 'Tab moves into the menu: ' + await active());
  await page.keyboard.press('Enter');
  await page.waitForSelector('#toast.show button');
  assert.strictEqual((await state()).Projects.find(p => p.key === key).state, 'parked');
  assert.notStrictEqual(await active(), 'body', 'focus restored after re-render');
  await shot('undo-toast');
  await page.locator('#toast button').click();
  await page.waitForFunction(k => document.querySelector('.focus[data-key="' + k + '"]'), key);
  assert.strictEqual((await state()).Projects.find(p => p.key === key).state, 'kept', 'Undo brings it back');

  // keyboard 2 -> Projects; / focuses search; search filters live and keeps focus
  await page.locator('h1').click();
  await page.keyboard.press('2');
  await page.waitForSelector('#q');
  assert.strictEqual(await page.locator('nav [aria-current=page]').getAttribute('data-tab'), 'projects');
  await page.keyboard.press('/');
  await page.keyboard.type('rece'); // matches Taxes' leftOff "edited Receipts sheet"
  assert.strictEqual(await page.locator('details.proj').count(), 1, 'search filters by leftOff');
  assert(await page.evaluate(() => document.activeElement.id === 'q' && document.activeElement.value === 'rece'), 'search keeps focus and value');
  await shot('search');
  await page.keyboard.type('zzz');
  await page.waitForSelector('text=No match');
  await page.locator('#q').fill('');
  await page.keyboard.press('Escape');

  // ? opens the shortcuts sheet, Escape closes it
  await page.locator('h1').click();
  await page.keyboard.press('?');
  assert(await page.locator('#keys').evaluate(d => d.open), 'shortcuts sheet opens');
  await shot('keys');
  await page.keyboard.press('Escape');
  assert(!(await page.locator('#keys').evaluate(d => d.open)), 'Escape closes it');

  // gear -> settings gets focus; Escape closes it and focus returns to the gear
  await page.locator('.gear').focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('#settings h1');
  await page.waitForFunction(() => document.activeElement.matches('#settings h1'));
  await shot('settings');
  await page.keyboard.press('Escape');
  assert(!(await page.evaluate(() => document.body.classList.contains('in-settings'))), 'Escape closes settings');
  assert(await page.evaluate(() => document.activeElement.matches('.gear')), 'focus back on the gear');

  // getState fails -> friendly error card -> Try again recovers
  await page.route('**/rpc/getState', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ error: 'Sheet unavailable' }) }));
  await page.reload();
  await page.waitForSelector('text=Couldn\'t reach your Sheet');
  await shot('error');
  await page.unroute('**/rpc/getState');
  await page.locator('[data-retry]').click();
  await page.waitForSelector('.focus');

  // offline banner
  await page.context().setOffline(true);
  await page.waitForSelector('#offline:not([hidden])');
  await page.context().setOffline(false);
  await page.waitForSelector('#offline[hidden]', { state: 'attached' });
}, { bothThemes: true });
