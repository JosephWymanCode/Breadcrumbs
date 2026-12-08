// First-day and busy-day polish found in beta testing: node dev/e2e/firstday.js
const assert = require('assert');
const { run } = require('./_lib');

// a brand-new copy: Today explains the wait and lets you add a project right there
run('firstday', async ({ page, base, state }) => {
  await page.goto(base + '/exec');
  await page.getByRole('button', { name: 'Set up Breadcrumbs' }).click();
  await page.waitForSelector('#done:not([hidden])');
  await page.goto(base + '/?k=' + (await state()).props.SECRET);
  await page.waitForSelector('text=within the hour');
  await page.locator('#addproj').click();
  await page.locator('input.inline').fill('Clean the garage');
  await page.locator('input.inline').press('Enter');
  await page.waitForSelector('.focus .name:has-text("Clean the garage")');
}, { fresh: true });

// pinning says so; Today lists at most 5 quiet projects
run('busyday', async ({ page }) => {
  await page.waitForSelector('.focus');
  await page.locator('nav [data-tab=projects]').click();
  const row = page.locator('details.proj', { hasText: 'Guitar' });
  await row.locator('summary.item').click();
  await row.locator('[data-a=focus]').click();
  await page.waitForSelector('#toast.show:has-text("Pinned for today")');
  await page.locator('nav [data-tab=today]').click();
  assert.strictEqual(await page.locator('.list .item[data-key]').count(), 5, 'at most 5 quiet on Today');
  await page.locator('#app [data-tab=projects]').click();
  await page.waitForSelector('#q');
}, { seed: require('path').join(__dirname, 'busy-seed.json') });
