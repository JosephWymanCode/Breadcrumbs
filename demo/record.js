// Records the ~45s customer demo video: node demo/record.js  ->  demo/breadcrumbs-demo.mp4 + demo/poster.png
// Drives the real app (Index.html + Code.gs + logic.js on dev/serve.js's fake Apps Script) with demo/seed.json,
// inside a phone frame with captions. Needs: npm install && npx playwright install chromium, plus ffmpeg on PATH.
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), OUT = __dirname, TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-demo-'));
const PORT = 8790 + Math.floor(Math.random() * 100), APP = 'http://localhost:' + PORT + '/';

const stage = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  body { margin:0; overflow:hidden; background:#faf6ef; }
  #stage { position:relative; width:540px; height:960px; transform:scale(2); transform-origin:0 0; background:#faf6ef; color:#2b2620;
    font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; -webkit-font-smoothing:antialiased; }
  #cap { position:absolute; top:52px; left:30px; right:30px; height:150px; display:flex; align-items:center; justify-content:center; text-align:center;
    font-size:31px; line-height:1.2; font-weight:700; letter-spacing:-.02em; transition:opacity .35s, transform .35s; }
  #cap.out { opacity:0; transform:translateY(8px); }
  #cap em { font-style:normal; color:#c4712b; }
  .phone { position:absolute; left:50%; top:228px; width:408px; height:688px; margin-left:-204px; border-radius:46px; background:#2b2620; padding:9px;
    box-shadow:0 30px 60px rgba(60,40,20,.18); }
  .screen { width:390px; height:670px; border-radius:38px; overflow:hidden; clip-path:inset(0 round 38px); background:#faf6ef; }
  iframe { width:390px; height:670px; border:0; display:block; }
  #card { position:absolute; inset:0; z-index:5; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:20px; background:#faf6ef;
    text-align:center; padding:40px; transition:opacity .6s; }
  #card.out { opacity:0; pointer-events:none; }
  #card .logo { display:flex; align-items:center; gap:14px; font-size:44px; font-weight:750; letter-spacing:-.03em; color:#8f4f19; }
  #card h1 { font-size:36px; line-height:1.18; margin:0; letter-spacing:-.02em; }
  #card p { font-size:21px; line-height:1.4; margin:0; color:#6b6259; }
  #card .cta { margin-top:10px; padding:14px 26px; border-radius:16px; background:#c4712b; color:#fff; font-size:22px; font-weight:700; }
  #card small { font-size:16px; color:#6b6259; }
</style></head><body><div id="stage">
  <div id="cap" class="out"></div>
  <div class="phone"><div class="screen"><iframe src="${APP}"></iframe></div></div>
  <div id="card"></div>
</div></body></html>`;
const logo = '<svg width="52" height="52" viewBox="0 0 22 22" aria-hidden="true"><circle cx="4" cy="17" r="3" fill="#c4712b"/><circle cx="11" cy="11.5" r="2.3" fill="#c4712b" opacity=".7"/><circle cx="17" cy="6" r="1.7" fill="#c4712b" opacity=".45"/></svg>';
const tapCss = `#bc-tap { position:fixed; z-index:9999; width:44px; height:44px; margin:-22px 0 0 -22px; border-radius:50%; background:rgba(196,113,43,.35);
    border:2px solid rgba(196,113,43,.8); pointer-events:none; opacity:0; transform:scale(.6); transition:opacity .15s, transform .15s; }
  #bc-tap.on { opacity:1; transform:scale(1); }
  .bc-glow { box-shadow:0 0 0 6px rgba(196,113,43,.25); border-radius:10px; background:rgba(196,113,43,.12); transition:all .3s; }`;

function waitForServer(tries = 50) {
  return new Promise((ok, fail) => {
    const go = n => http.get(APP, r => { r.resume(); ok(); }).on('error', () => n ? setTimeout(() => go(n - 1), 200) : fail(new Error('dev server did not start')));
    go(tries);
  });
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'dev', 'serve.js')], {
    env: { ...process.env, PORT: String(PORT), SEED: path.join(__dirname, 'seed.json'), TZ_NAME: 'UTC', EVENING_TIME: 'off' }, stdio: 'ignore'
  });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, timezoneId: 'UTC', recordVideo: { dir: TMP, size: { width: 1080, height: 1920 } } });
    // Show a morning: shift the page clock to 08:40 today (UTC, like the server) but keep it ticking so the focus timer runs.
    const real = new Date(), target = Date.UTC(real.getUTCFullYear(), real.getUTCMonth(), real.getUTCDate(), 8, 40);
    await ctx.addInitScript(({ off, css }) => {
      try { localStorage.setItem('bc-onboarded', '1'); } catch (e) {}
      const RD = Date;
      class D extends RD { constructor(...a) { a.length ? super(...a) : super(RD.now() + off); } static now() { return RD.now() + off; } }
      window.Date = D;
      document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
        const t = document.createElement('div'); t.id = 'bc-tap'; document.body.appendChild(t);
      });
    }, { off: target - Date.now(), css: tapCss });
    await ctx.route(APP + '__stage', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: stage }));
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(APP + '__stage');
    const frame = await (await page.waitForSelector('iframe')).contentFrame();
    const wait = ms => page.waitForTimeout(ms);
    const caption = async html => {
      await page.evaluate(() => document.getElementById('cap').classList.add('out')); await wait(350);
      await page.evaluate(h => { const c = document.getElementById('cap'); c.innerHTML = '<div>' + h + '</div>'; c.classList.remove('out'); }, html);
    };
    const card = html => page.evaluate(h => { const c = document.getElementById('card'); c.innerHTML = h; c.classList.toggle('out', !h); }, html);
    const tap = async locator => {
      await locator.scrollIntoViewIfNeeded(); await wait(250);
      const b = await locator.boundingBox(), fb = await page.locator('iframe').boundingBox(), s = fb.width / 390; // stage is scaled 2x
      await frame.evaluate(([x, y]) => { const t = document.getElementById('bc-tap'); t.style.left = x + 'px'; t.style.top = y + 'px'; t.classList.add('on'); },
        [(b.x - fb.x + b.width / 2) / s, (b.y - fb.y + b.height / 2) / s]);
      await wait(380); await locator.click(); await wait(200);
      await frame.evaluate(() => document.getElementById('bc-tap').classList.remove('on'));
    };
    const glow = (sel, on) => frame.evaluate(([s, o]) => document.querySelectorAll(s).forEach(e => e.classList.toggle('bc-glow', o)), [sel, on]);
    const scrollTo = sel => frame.evaluate(s => { const e = document.querySelector(s); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, sel);
    const top = () => frame.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    const focus = n => frame.locator('.focus').nth(n);

    // 1. hook
    await card(`<div class="logo">${logo}Breadcrumbs</div><h1>So many projects started.<br>So few remembered.</h1><p>Most planners only work if you<br>remember to use them.</p>`);
    await frame.waitForSelector('.focus'); await wait(3600);
    // 2. the promise
    await card('');
    await caption('<em>Breadcrumbs</em> is the planner<br>you never fill in.');
    await wait(3400);
    // 3. it finds projects
    await caption('It finds your projects in the<br>tools you <em>already use</em>.');
    await tap(frame.locator('nav [data-tab=new]')); await wait(1700);
    await tap(frame.locator('[data-a=keep]').first()); await wait(1700);
    await tap(frame.locator('nav [data-tab=today]')); await wait(900);
    // 4. three a day, with reasons
    await caption('Each morning: <em>just 3 things</em>,<br>and why each one.');
    await glow('.focus .num, .focus .whyf', true); await wait(1600); await frame.locator('.focus .whyf').first().scrollIntoViewIfNeeded(); await wait(2400);
    await glow('.focus .num, .focus .whyf', false); await top(); await wait(700);
    // 5. where you left off
    await caption('It remembers<br><em>where you left off</em>.');
    await glow('.focus .left', true); await wait(3200); await glow('.focus .left', false);
    // 6. help me start
    await caption('Stuck? Get a<br><em>tiny first step</em>.');
    await tap(focus(1).locator('[data-help]')); await wait(1600);
    await tap(focus(1).locator('.idea').first()); await wait(2000);
    // 7. five minutes
    await caption('Then just start.<br><em>Five minutes</em> is enough.');
    await tap(focus(1).locator('[data-timer=start]')); await wait(3800);
    await tap(frame.locator('#timer [data-tm=done]')); await wait(1600);
    // 8. wins
    await caption('Your wins show up by themselves.<br><em>No logging.</em>');
    await scrollTo('.wins'); await wait(3600);
    // 9. revive
    await caption('Forgot something?<br>Bring it back, <em>no guilt</em>.');
    await scrollTo('.item [data-a=revive]'); await wait(900);
    await tap(frame.locator('.item [data-a=revive]').first()); await wait(1500);
    await top(); await wait(1800);
    // 10. call to action
    await card(`<div class="logo">${logo}Breadcrumbs</div><h1>The planner you never<br>have to fill in.</h1><p>Free beta · Built for ADHD brains<br>Your data stays in your own Google account</p><div class="cta">Try it free</div><small>github.com/JosephWymanCode/Breadcrumbs</small>`);
    await page.evaluate(() => document.getElementById('cap').classList.add('out'));
    await wait(4800);

    const video = page.video(); await ctx.close();
    const webm = await video.path(), mp4 = path.join(OUT, 'breadcrumbs-demo.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '20.4', '-i', mp4, '-frames:v', '1', path.join(OUT, 'poster.png')]);
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    console.log('wrote', mp4);
  } finally {
    if (browser) await browser.close();
    server.kill();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
