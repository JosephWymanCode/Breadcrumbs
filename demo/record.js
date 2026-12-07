// Records the ~40s captioned demo video: node demo/record.js  ->  demo/breadcrumbs-demo.mp4
// Needs: npm install && npx playwright install chromium, plus ffmpeg on PATH.
// Runs the real Index.html + logic.js in a phone frame with sample data; google.script.run is faked in the page.
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), OUT = __dirname, TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-demo-'));

const fakeServer = `
var now = new Date(), ago = function (d) { return new Date(+now - d * 864e5).toISOString(); };
var TODAY = now.toISOString().slice(0, 10), E = 'normal';
var P = [
  {key:'gh:breadcrumbs',name:'Breadcrumbs',state:'kept',lastTouched:ago(0.1),leftOff:'commit: add morning digest',nextStep:'deploy to Apps Script',link:''},
  {key:'pc:guitar',name:'Guitar practice app',state:'kept',lastTouched:ago(1),leftOff:'edited src/tuner.ts'},
  {key:'drive:taxes',name:'Taxes 2026',state:'kept',lastTouched:ago(9),leftOff:'edited Receipts sheet'},
  {key:'gh:blog',name:'blog',state:'kept',lastTouched:ago(23),leftOff:'commit: draft post on focus'},
  {key:'drive:book',name:'Photo book for Mom',state:'kept',lastTouched:ago(45),leftOff:'edited Layout v2'},
  {key:'drive:speech',name:'Wedding speech',state:'parked',lastTouched:ago(40)},
  {key:'pc:resume',name:'resume',state:'detected',lastTouched:ago(2),leftOff:'edited resume-v4.docx'}];
var A = [{time:ago(0.1),key:'gh:breadcrumbs',detail:'commit: add morning digest'},{time:ago(0.6),key:'pc:guitar',detail:'edited src/tuner.ts'}];
function serverAct(k, action, key, arg) { // same rules as act() in Code.gs (own name: Index.html defines a global act())
  var p = findByKey(P, key); if (!p) return;
  if (action === 'keep' || action === 'revive') p.state = 'kept';
  if (action === 'ignore') p.state = 'ignored';
  if (action === 'park') p.state = 'parked';
  if (action === 'revive' || action === 'focus') p.focusDate = TODAY;
  if (action === 'skip') { p.skipDate = TODAY; if (p.focusDate === TODAY) p.focusDate = ''; }
  if (action === 'snooze') { p.snoozeUntil = addDays(TODAY, +arg || 7); p.snoozedAt = new Date().toISOString(); if (p.focusDate === TODAY) p.focusDate = ''; }
  if (action === 'unsnooze') p.snoozeUntil = '';
  if (action === 'note') p.nextStep = arg;
  if (action === 'rename') p.name = arg;
  if (action === 'merge') mergeInto(P, key, arg);
}
window.google = { script: { run: (function () {
  var ok, o = { withSuccessHandler: function (f) { ok = f; return o; }, withFailureHandler: function () { return o; },
    getState: function () { setTimeout(function () { ok(buildView(P, A, new Date(), TODAY, null, null, { energy: E })); }, 300); },
    setEnergy: function (k, l) { E = l; setTimeout(function () { ok(buildView(P, A, new Date(), TODAY, null, null, { energy: E })); }, 300); },
    act: function () { serverAct.apply(null, arguments); setTimeout(function () { ok(buildView(P, A, new Date(), TODAY, null, null, { energy: E })); }, 350); } };
  return o; })() } };
`;
const tapCss = `<style>
  #tap { position:fixed; z-index:99; width:44px; height:44px; margin:-22px 0 0 -22px; border-radius:50%; background:rgba(196,113,43,.35); border:2px solid rgba(196,113,43,.8); pointer-events:none; opacity:0; transform:scale(.6); transition:opacity .15s, transform .15s; }
  #tap.on { opacity:1; transform:scale(1); }
  .glow { box-shadow:0 0 0 6px rgba(196,113,43,.25); border-radius:10px; background:rgba(196,113,43,.12); transition:all .3s; }
</style><div id="tap"></div>`;
const app = fs.readFileSync(path.join(ROOT, 'Index.html'), 'utf8')
  .replace('<?= k ?>', 'demo')
  .replace('<script>', '<script>' + fs.readFileSync(path.join(ROOT, 'logic.js'), 'utf8') + fakeServer + '</script>' + tapCss + '<script>');

const stage = `<!DOCTYPE html><html><head><style>
  body { margin:0; overflow:hidden; background:#faf6ef; }
  #stage { position:relative; width:540px; height:960px; transform:scale(2); transform-origin:0 0; background:#faf6ef; color:#2b2620;
    font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; -webkit-font-smoothing:antialiased; }
  #cap { position:absolute; top:52px; left:36px; right:36px; height:150px; display:flex; align-items:center; justify-content:center; text-align:center;
    font-size:31px; line-height:1.2; font-weight:700; letter-spacing:-.02em; transition:opacity .35s, transform .35s; }
  #cap.out { opacity:0; transform:translateY(8px); }
  #cap em { font-style:normal; color:#c4712b; }
  .phone { position:absolute; left:50%; top:228px; width:408px; height:688px; margin-left:-204px; border-radius:46px; background:#2b2620; padding:9px;
    box-shadow:0 30px 60px rgba(60,40,20,.18); }
  .screen { width:390px; height:670px; border-radius:38px; overflow:hidden; clip-path:inset(0 round 38px); background:#faf6ef; }
  iframe { width:390px; height:670px; border:0; display:block; }
  #card { position:absolute; inset:0; z-index:5; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px; background:#faf6ef;
    text-align:center; padding:40px; transition:opacity .6s; }
  #card.out { opacity:0; pointer-events:none; }
  #card .logo { display:flex; align-items:center; gap:14px; font-size:46px; font-weight:750; letter-spacing:-.03em; color:#8f4f19; }
  #card p { font-size:26px; line-height:1.3; margin:0; font-weight:600; }
  #card small { font-size:17px; color:#8a8075; }
</style></head><body><div id="stage">
  <div id="cap" class="out"></div>
  <div class="phone"><div class="screen"><iframe src="http://demo.local/app.html"></iframe></div></div>
  <div id="card"></div>
</div></body></html>`;
const logo = '<svg width="54" height="54" viewBox="0 0 22 22"><circle cx="4" cy="17" r="3" fill="#c4712b"/><circle cx="11" cy="11.5" r="2.3" fill="#c4712b" opacity=".7"/><circle cx="17" cy="6" r="1.7" fill="#c4712b" opacity=".45"/></svg>';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, recordVideo: { dir: TMP, size: { width: 1080, height: 1920 } } });
  await ctx.clock.setFixedTime(new Date('2026-12-07T08:30:00'));
  await ctx.route('http://demo.local/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: r.request().url().endsWith('app.html') ? app : stage }));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://demo.local/stage.html');
  const frame = page.frames().find(f => f.url().endsWith('app.html'));
  const wait = ms => page.waitForTimeout(ms);
  const caption = async (html) => {
    await page.evaluate(() => document.getElementById('cap').classList.add('out')); await wait(350);
    await page.evaluate(h => { const c = document.getElementById('cap'); c.innerHTML = '<div>' + h + '</div>'; c.classList.remove('out'); }, html);
  };
  const card = (html) => page.evaluate(h => { const c = document.getElementById('card'); c.innerHTML = h; c.classList.toggle('out', !h); }, html);
  const tap = async (locator) => {
    const b = await locator.boundingBox(); const fb = await page.locator('iframe').boundingBox();
    const s = fb.width / 390; // stage is scaled 2x: map page px back to iframe CSS px
    await frame.evaluate(([x, y]) => { const t = document.getElementById('tap'); t.style.left = x + 'px'; t.style.top = y + 'px'; t.classList.add('on'); },
      [(b.x - fb.x + b.width / 2) / s, (b.y - fb.y + b.height / 2) / s]);
    await wait(380); await locator.click({ timeout: 3000 }); await wait(200);
    await frame.evaluate(() => document.getElementById('tap').classList.remove('on'));
  };
  const scrollTo = (sel) => frame.evaluate(s => document.querySelector(s).scrollIntoView({ behavior: 'smooth', block: 'center' }), sel);

  // 1. title card
  await card(`<div class="logo">${logo}Breadcrumbs</div><p>I have ADHD.<br>I start a lot of projects…<br>and forget them.</p>`);
  await wait(3500);
  // 2. app appears
  await card('');
  await caption('It tracks them <em>for me</em>.<br>I never type anything in.');
  await frame.waitForSelector('.focus'); await wait(3600);
  // 3. where you left off
  await caption('It remembers <em>where I left off</em>.');
  await frame.evaluate(() => document.querySelectorAll('.focus .left').forEach(e => e.classList.add('glow'))); await wait(3600);
  await frame.evaluate(() => document.querySelectorAll('.glow').forEach(e => e.classList.remove('glow')));
  // 4. max 3 focus
  await caption('Each morning: <em>at most 3</em><br>things to focus on.');
  await frame.evaluate(() => document.querySelectorAll('.num').forEach(e => e.classList.add('glow'))); await wait(3600);
  await frame.evaluate(() => document.querySelectorAll('.glow').forEach(e => e.classList.remove('glow')));
  // 5. tiny next step
  await caption('A <em>tiny next step</em><br>makes starting easy.');
  await tap(frame.locator('.focus').nth(1).locator('.next'));
  await frame.locator('input.inline').pressSequentially('tune string 3', { delay: 110 });
  await wait(400); await frame.locator('input.inline').press('Enter'); await wait(2600);
  // 6. wins
  await caption('It shows what I got done.<br><em>No logging.</em>');
  await scrollTo('.wins'); await wait(3800);
  // 7. revive
  await caption('And brings back projects<br>I’d <em>forgotten</em>.');
  await scrollTo('.list'); await wait(1200);
  await tap(frame.locator('.item').first().locator('[data-a=revive]')); await wait(1200);
  await frame.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await wait(2200);
  // 8. new projects
  await caption('New projects<br><em>show up by themselves</em>.');
  await tap(frame.locator('nav [data-tab=new]')); await wait(1500);
  await tap(frame.locator('[data-a=keep]')); await wait(2400);
  // 9. end card
  await card(`<div class="logo">${logo}Breadcrumbs</div><p>Follow the trail<br>back to your work.</p><small>github.com/JosephWymanCode/Breadcrumbs</small>`);
  await page.evaluate(() => document.getElementById('cap').classList.add('out'));
  await wait(4200);

  const video = page.video(); await ctx.close(); await browser.close();
  const webm = await video.path();
  const mp4 = path.join(OUT, 'breadcrumbs-demo.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4]);
  fs.rmSync(TMP, { recursive: true, force: true });
  if (errors.length) { console.error('page errors:', errors); process.exit(1); }
  console.log('wrote', mp4);
})();
