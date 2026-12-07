// Shared e2e helper: starts dev/serve.js on a free port, opens a phone-size page, and stops everything at the end.
//   const { run } = require('./_lib');
//   run('smoke', async ({ page, shot, state, base }) => { ... });
// shot(name) saves dev/out/<unit>-<name>.png. state() returns the raw sheets. Set DARK=1 to run in dark mode.
const { chromium } = require('playwright');
const { spawn } = require('child_process'), path = require('path'), fs = require('fs'), net = require('net');

const freePort = () => new Promise(res => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

async function run(unit, fn, opts) {
  opts = opts || {};
  const port = await freePort(), base = 'http://localhost:' + port;
  const env = Object.assign({}, process.env, { PORT: String(port), EVENING_TIME: 'off' }, opts.seed ? { SEED: opts.seed } : {}, opts.fresh ? { FRESH: '1' } : {});
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'serve.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res, rej) => { srv.stdout.on('data', d => { if (/localhost/.test(d)) res(); }); srv.on('exit', c => rej(new Error('server exited ' + c))); });
  const out = path.join(__dirname, '..', 'out'); fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const scheme of opts.bothThemes ? ['light', 'dark'] : [process.env.DARK ? 'dark' : 'light']) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, hasTouch: true });
      const page = await ctx.newPage();
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      if (!opts.onboarding) await page.addInitScript(() => localStorage.setItem('bc-onboarded', '1')); // first-run cards would cover the page
      await fetch(base + '/dev/reset');
      await page.goto(base + '/');
      const shot = name => page.screenshot({ path: path.join(out, unit + '-' + name + (scheme === 'dark' ? '-dark' : '') + '.png'), fullPage: true });
      const state = () => fetch(base + '/dev/state').then(r => r.json());
      await fn({ page, shot, state, base, scheme });
      await ctx.close();
    }
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    console.log(unit + ' e2e ok');
  } catch (e) {
    console.error(unit + ' e2e FAILED:', e.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.kill();
  }
}

module.exports = { run };
