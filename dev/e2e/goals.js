// Life goals through the real UI + real Code.gs: node dev/e2e/goals.js
const assert = require('assert');
const { run } = require('./_lib');

run('goals', async ({ page, shot, state }) => {
  await page.waitForSelector('.focus');
  await page.locator('nav [data-tab=goals]').click();
  await page.waitForSelector('text=Make music');
  await page.waitForTimeout(400); await shot('empty'); // let the card fade-in finish

  // create a goal
  await page.locator('[data-gnew]').click();
  await page.locator('input.inline').fill('Make music');
  await page.locator('input.inline').press('Enter');
  await page.waitForSelector('[data-goal] .name');
  const goal = (await state()).Goals[0];
  assert.strictEqual(goal.name, 'Make music');
  assert.strictEqual(goal.emoji, '🌱');

  // add a why
  await page.locator('[data-goal] [data-g=why]').click();
  await page.locator('input.inline').fill('It makes me feel like me');
  await page.locator('input.inline').press('Enter');
  await page.waitForSelector('.why');

  // link two projects from the Projects tab
  await page.locator('nav [data-tab=projects]').click();
  for (const name of ['Guitar practice app', 'blog']) {
    const row = page.locator('details.proj', { hasText: name });
    await row.locator('summary').click();
    await row.locator('select.goalpick').selectOption(goal.id);
    await page.waitForSelector('#toast.show');
    await page.waitForFunction(() => !document.querySelector('#app.busy'));
  }
  const P = (await state()).Projects;
  assert.strictEqual(P.find(p => p.key === 'pc:guitar').goal, goal.id);
  assert.strictEqual(P.find(p => p.key === 'gh:blog').goal, goal.id);
  await page.waitForTimeout(400); await shot('projects'); // let the card fade-in finish

  // goals tab shows them
  await page.locator('nav [data-tab=goals]').click();
  const card = page.locator('[data-goal]');
  assert.deepStrictEqual(await card.locator('.gproj .n').allTextContents(), ['Guitar practice app', 'blog']);
  assert(/Last moved/.test(await card.locator('.gstate').textContent()), 'shows last moved');
  await page.waitForTimeout(400); await shot('goals'); // let the card fade-in finish

  // rename via the ⋯ menu
  await card.locator('.menu summary').click();
  await card.locator('[data-edit=rename]').click();
  await page.locator('input.inline').fill('Play music');
  await page.locator('input.inline').press('Enter');
  await page.waitForSelector('text=Play music');
  assert.strictEqual((await state()).Goals[0].name, 'Play music');

  // delete unlinks projects
  await page.locator('[data-goal] .menu summary').click();
  await page.locator('[data-goal] [data-a=delete]').click();
  await page.waitForSelector('text=Goal removed'); // toast, no blocking dialog
  await page.waitForSelector('text=Make music'); // back to the empty state example
  const s = await state();
  assert.strictEqual(s.Goals.length, 0);
  assert(s.Projects.every(p => !p.goal), 'projects unlinked');
}, { bothThemes: true });
