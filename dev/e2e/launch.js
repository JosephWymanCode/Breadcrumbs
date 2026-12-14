// Update banner and "Report a problem" through the real UI: node dev/e2e/launch.js
const assert = require('assert'), path = require('path');
const { run } = require('./_lib');

run('launch', async ({ page, shot }) => {
  // banner: links to the release, and ✕ hides it for this version on this device
  const banner = page.locator('.upd');
  await banner.waitFor();
  assert(/v1\.1\.0 is ready/.test(await banner.innerText()));
  assert.strictEqual(await banner.locator('a').getAttribute('href'), 'https://github.com/JosephWymanCode/Breadcrumbs/releases/tag/v1.1.0');
  await shot('banner');
  await banner.locator('[data-upd]').click();
  assert.strictEqual(await page.locator('.upd').count(), 0, 'hidden');
  await page.reload();
  await page.waitForSelector('.focus');
  assert.strictEqual(await page.locator('.upd').count(), 0, 'stays hidden for this version');

  // report: shows the text first, then links to a prefilled issue
  await page.locator('.gear').click();
  await page.locator('[data-set=report]').click();
  const box = page.locator('#report textarea');
  await box.waitFor();
  const text = await box.inputValue();
  assert(/^Breadcrumbs 1\.0\.0 \(newest: v1\.1\.0\)/.test(text) && /Browser: /.test(text), text);
  assert(text.indexOf('Guitar') < 0, 'no project names');
  const href = await page.locator('#report a').getAttribute('href');
  assert(href.startsWith('https://github.com/JosephWymanCode/Breadcrumbs/issues/new?title=') && decodeURIComponent(href).includes('Breadcrumbs 1.0.0'), href);
  assert(/privacy\.html$/.test(await page.locator('#settings a', { hasText: 'Privacy' }).getAttribute('href')));
  await shot('report');
}, { seed: path.join(__dirname, 'launch-seed.json'), bothThemes: true });
