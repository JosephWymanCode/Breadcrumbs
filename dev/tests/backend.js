// Runs the real Code.gs against fake Apps Script services: node dev/tests/backend.js
const assert = require('assert');
const { load, rows, seeded } = require('../gas');

// setup creates sheets, secret, triggers; re-running keeps the secret and replaces triggers
let G = load();
G.setup();
const secret = G.__props.SECRET;
assert(secret && G.__props.SHEET_ID, 'setup sets SECRET and SHEET_ID');
G.setup();
assert.strictEqual(G.__props.SECRET, secret, 'setup keeps an existing secret');
assert.deepStrictEqual(G.__triggers.map(t => t.fn).sort(), ['evening', 'hourly', 'morning', 'weekly'], 'setup replaces triggers, no duplicates');

// header-driven columns: an old sheet missing a column gets it on write, and column order doesn't matter
const sh = G.SpreadsheetApp.openById(G.__props.SHEET_ID).getSheetByName('Projects');
sh.rows.length = 0;
sh.rows.push(['name', 'key', 'state']); // old/shuffled layout
sh.rows.push(['Old one', 'gh:old', 'kept']);
let P = G.readRows_('Projects', G.PROJ_COLS);
assert.strictEqual(P[0].key, 'gh:old', 'reads by header name');
assert.strictEqual(P[0].leftOff, '', 'missing column reads as empty');
P[0].leftOff = 'kept me';
G.writeProjects_(P);
assert.strictEqual(rows(G, 'Projects')[0].leftOff, 'kept me', 'missing column is added on write, nothing dropped');
assert.strictEqual(rows(G, 'Projects')[0].name, 'Old one', 'existing columns keep their data');

// doPost: wrong secret is refused, a good post creates a detected project
G = load(); G.setup();
assert.strictEqual(G.doPost({ postData: { contents: JSON.stringify({ secret: 'nope', items: [] }) } }).getContent(), JSON.stringify({ ok: false, error: 'forbidden' }));
const now = new Date().toISOString();
const r = G.doPost({ postData: { contents: JSON.stringify({ secret: G.__props.SECRET, items: [{ name: 'Robot', file: 'main.py', time: now }] }) } });
assert.deepStrictEqual(JSON.parse(r.getContent()), { ok: true, n: 1, skipped: 0 }, 'doPost ingests: ' + r.getContent());
assert.strictEqual(rows(G, 'Projects')[0].state, 'detected');
assert.strictEqual(rows(G, 'Activity').length, 1);

// web functions check the secret
assert.throws(() => G.getState('wrong'), /forbidden/);
assert.strictEqual(G.doGet({ parameter: { k: 'wrong' } }).getContent(), 'Not found');
assert(/Breadcrumbs/.test(G.doGet({ parameter: { k: G.__props.SECRET } }).getContent()), 'doGet renders the app');

// act: keep, note, focus toggle, park, merge
let s = G.act(G.__props.SECRET, 'keep', 'pc:robot');
assert.strictEqual(s.projects[0].state, 'kept');
s = G.act(G.__props.SECRET, 'note', 'pc:robot', 'open main.py');
assert.strictEqual(s.projects[0].nextStep, 'open main.py');
s = G.act(G.__props.SECRET, 'focus', 'pc:robot');
assert.strictEqual(s.projects[0].focusDate, s.today, 'focus pins for today');
s = G.act(G.__props.SECRET, 'focus', 'pc:robot');
assert.strictEqual(s.projects[0].focusDate, '', 'focus again unpins');
s = G.act(G.__props.SECRET, 'park', 'pc:robot');
assert.strictEqual(s.projects[0].status, 'parked');

// hourly with collectors stubbed: github push + drive file + gmail matching a kept project
G = seeded(require('path').join(__dirname, '..', 'seed.json'));
G.__github = url => (/events/.test(url) ? [{ type: 'PushEvent', created_at: new Date().toISOString(), repo: { name: 'me/newthing' }, payload: { commits: [{ message: 'first commit' }] } }] : null);
G.__props.GITHUB_USER = 'me'; G.__props.GITHUB_TOKEN = 't';
G.__drive = [{ id: 'f1', name: 'Plan.doc', folder: 'fold1', folderName: 'Garden', time: new Date().toISOString() }];
G.__gmail = [{ subject: 'Re: Taxes 2026 receipts', time: new Date().toISOString() }];
G.hourly();
const proj = rows(G, 'Projects'), byKey = k => proj.find(p => p.key === k);
assert.strictEqual(byKey('gh:newthing').leftOff, 'commit: first commit', 'github push becomes a detected project');
assert.strictEqual(byKey('drive:fold1').name, 'Garden', 'drive folder becomes a project');
assert.strictEqual(byKey('drive:taxes').leftOff, 'email: Re: Taxes 2026 receipts', 'sent mail matches a kept project');

// morning: email + push + calendar blocks, never double-booked
G.morning();
assert.strictEqual(G.__sent.length, 1, 'one digest email');
assert(G.__fetched.some(f => /ntfy\.sh/.test(f.url)), 'push sent');
const blocks = G.__events.length;
assert(blocks >= 1 && blocks <= 3, 'focus blocks created: ' + blocks);
G.morning();
assert.strictEqual(G.__events.length, blocks, 'second morning does not double-book');

console.log('backend ok');
