// Backend hardening: doPost validation, formula safety, pruning, collector cursors and alerts. node dev/tests/hardening.js
const assert = require('assert');
const { load, rows } = require('../gas');

const post = (G, body) => JSON.parse(G.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).getContent());
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
let G = load({ tz: 'Europe/London' }); G.setup();
const k = G.__props.SECRET;

// setup takes the timezone from the user's calendar
assert.strictEqual(G.__props.TZ, 'Europe/London', 'TZ from calendar');
assert.strictEqual(G.__triggers.find(t => t.fn === 'morning').opts.inTimezone, 'Europe/London', 'morning runs at 7 in the user zone');

// doPost: bad JSON, wrong secret, too many items, bad and future times
assert.deepStrictEqual(post(G, '{not json'), { ok: false, error: 'bad json' });
assert.deepStrictEqual(post(G, 'null'), { ok: false, error: 'forbidden' });
assert.deepStrictEqual(post(G, { secret: 'nope', items: [] }), { ok: false, error: 'forbidden' });
const many = Array.from({ length: 501 }, (_, i) => ({ name: 'p' + i, file: 'f', time: ago(0) }));
assert(/too many/.test(post(G, { secret: k, items: many }).error), 'more than 500 items refused');
assert.strictEqual(rows(G, 'Activity').length, 0, 'nothing stored from a refused batch');
let r = post(G, { secret: k, items: [{ name: 'Later', file: 'x', time: new Date(Date.now() + 3600e3).toISOString() }, { name: 'Bad', time: 'soon' }, { name: 'Now', file: 'a.txt', time: ago(0) }] });
assert.deepStrictEqual(r, { ok: true, n: 1, skipped: 2 }, 'future and invalid times skipped');
assert.deepStrictEqual(rows(G, 'Projects').map(p => p.name), ['Now']);

// formula-looking text is stored as text and reads back unchanged
r = post(G, { secret: k, items: [{ name: '=HYPERLINK("http://evil","x")', file: '+cmd|calc', time: ago(0) }] });
assert.strictEqual(r.n, 1);
const cells = G.SpreadsheetApp.openById(G.__props.SHEET_ID).sheets.flatMap(s => s.rows.slice(1).flat());
assert(cells.every(v => !/^[=+\-@]/.test(String(v))), 'no stored cell starts with = + - @');
const evil = G.readRows_('Projects', G.PROJ_COLS).find(p => p.key.startsWith('pc:=hyperlink'));
assert.strictEqual(evil.name, '=HYPERLINK("http://evil","x")', 'reads back as the original text');
assert.strictEqual(evil.leftOff, 'edited +cmd|calc');

// capture text goes through the same safe writer
G.capture(k, '=IMPORTXML("http://evil","//a")');
assert(rows(G, 'Inbox').every(i => !/^[=+\-@]/.test(i.text)), 'inbox cell stored as text');
assert.strictEqual(G.readRows_('Inbox', G.INBOX_COLS)[0].text, '=IMPORTXML("http://evil","//a")', 'inbox reads back unchanged');

// every clock trigger runs in the user's zone
G.__props.EVENING_TIME = '18:00'; G.installTriggers_();
assert(G.__triggers.filter(t => t.fn !== 'hourly').every(t => t.opts.inTimezone === 'Europe/London') && G.__triggers.length >= 3, 'morning/evening/weekly in TZ');

// pruning: rows older than 180 days move to Archive, once a day; Inbox and Goals are never touched
G = load(); G.setup();
G.appendRows_('Inbox', G.INBOX_COLS, [{ id: 'i1', time: ago(400), text: 'old thought', state: 'open' }]);
G.appendRows_('Goals', G.GOAL_COLS, [{ id: 'g1', name: 'Old goal' }]);
G.appendRows_('Activity', G.ACT_COLS, [{ time: ago(200), source: 'pc', key: 'pc:a', detail: 'old' }, { time: ago(1), source: 'pc', key: 'pc:a', detail: 'new' }]);
G.hourly();
assert.deepStrictEqual(rows(G, 'Activity').map(a => a.detail), ['new'], 'old row left Activity');
assert.deepStrictEqual(rows(G, 'Archive').map(a => a.detail), ['old'], 'old row archived');
assert.strictEqual(rows(G, 'Inbox').length, 1, 'inbox untouched by pruning');
assert.strictEqual(rows(G, 'Goals').length, 1, 'goals untouched by pruning');
G.appendRows_('Activity', G.ACT_COLS, [{ time: ago(300), source: 'pc', key: 'pc:a', detail: 'older' }]);
G.hourly();
assert.strictEqual(rows(G, 'Archive').length, 1, 'prunes at most once a day');

// cursors: a broken source keeps its window, the others move on; LAST_RUN is the oldest point
G = load(); G.setup();
const start = G.__props.LAST_RUN;
let calls = 0;
G.GmailApp = { search: () => { calls++; throw new Error('Gmail is down'); } };
G.__drive = [{ id: 'f1', name: 'Plan.doc', folder: 'fold1', folderName: 'Garden', time: ago(0) }];
G.hourly();
assert.strictEqual(G.__props.LAST_RUN, start, 'LAST_RUN does not move past a broken source');
assert.strictEqual(G.__props.CURSOR_gmail, undefined, 'broken source keeps its window');
assert(G.__props.CURSOR_drive > start, 'working source moves on');
G.hourly(); // the drive stub returns the same file again: a duplicate Activity row is fine, lastTouched must not change
const touched = rows(G, 'Projects').find(p => p.key === 'drive:fold1').lastTouched;
G.hourly();
assert.strictEqual(rows(G, 'Projects').find(p => p.key === 'drive:fold1').lastTouched, touched, 'retries are idempotent for lastTouched');

// alert email: once, on the 3rd run in a row, not every hour; resets after it works
assert.strictEqual(calls, 3);
assert.strictEqual(JSON.parse(G.__props.STATUS).gmail.fails, 3, 'failure count lives in STATUS');
assert.strictEqual(G.__sent.length, 1, 'one email after 3 runs');
assert(/gmail/.test(G.__sent[0][1]) && /Gmail is down/.test(G.__sent[0][2]) && /setup\(\)/.test(G.__sent[0][2]), 'email says what and how to fix');
assert(!/failed|overdue|streak/i.test(G.__sent[0][1] + G.__sent[0][2]), 'kind copy');
G.hourly(); G.hourly();
assert.strictEqual(G.__sent.length, 1, 'no repeat emails');
G.GmailApp = { search: () => [] };
G.hourly();
const gst = JSON.parse(G.__props.STATUS).gmail;
assert(gst.ok && !gst.fails, 'counter resets on success (shared STATUS record)');
assert(G.__props.LAST_RUN > start, 'LAST_RUN moves once every source worked');

// time budget: out of time, no source is read and no cursor moves
G = load(); G.setup();
G.HOURLY_BUDGET_MS = -1;
G.hourly();
assert.strictEqual(G.__props.CURSOR_drive, undefined, 'skipped source keeps its window');

// rotateSecret: a new secret, the old one stops working
G = load(); G.setup();
const old = G.__props.SECRET;
G.rotateSecret();
assert(G.__props.SECRET && G.__props.SECRET !== old, 'new secret');
assert.throws(() => G.getState(old), /forbidden/);
assert.strictEqual(post(G, { secret: old, items: [] }).error, 'forbidden');

console.log('hardening ok');
