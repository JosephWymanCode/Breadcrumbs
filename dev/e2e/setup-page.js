// First-run setup on a brand-new (not set up) copy: node dev/e2e/setup-page.js
const assert = require('assert');
const { run } = require('./_lib');

run('setup', async ({ page, shot, state, base }) => {
  await page.goto(base + '/exec');
  await page.waitForSelector('text=Set up Breadcrumbs');
  await shot('start');
  await page.getByRole('button', { name: 'Set up Breadcrumbs' }).click();
  await page.waitForSelector('#done:not([hidden])');
  const s = await state();
  assert.strictEqual(await page.inputValue('#link'), 'https://script.google.com/macros/s/DEV/exec?k=' + s.props.SECRET, 'shows the personal link');
  assert.strictEqual(await page.getAttribute('#sub', 'href'), 'https://ntfy.sh/' + s.props.NTFY_TOPIC, 'subscribe link');
  await shot('done');
  await page.goto(base + '/exec');
  assert(/Home Screen/.test(await page.textContent('body')), 'set up: no k = a pointer page, no data');
}, { fresh: true, bothThemes: true });
