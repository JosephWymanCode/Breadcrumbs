// Micro-steps through the real Code.gs act(): node dev/tests/steps.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), k = G.__props.SECRET;
const proj = key => rows(G, 'Projects').find(p => p.key === key);
const view = (s, key) => JSON.parse(JSON.stringify(s.projects.find(p => p.key === key))); // vm arrays aren't deepEqual to Node's

// old nextStep migrates into the checklist without any write
let s = G.getState(k);
assert.deepStrictEqual(view(s, 'gh:breadcrumbs').steps.map(x => x.text), ['deploy to Apps Script'], 'old nextStep shows as first step');

// add three, tick the first, reorder, edit, delete
['open tuner.ts', 'fix the needle', 'push it'].forEach(t => { s = G.act(k, 'step-add', 'pc:guitar', t); });
let st = JSON.parse(proj('pc:guitar').steps);
assert.deepStrictEqual(st.map(x => x.text), ['open tuner.ts', 'fix the needle', 'push it']);
assert.strictEqual(proj('pc:guitar').nextStep, 'open tuner.ts', 'nextStep mirrors the first open step');

const acts = rows(G, 'Activity').length;
s = G.act(k, 'step-done', 'pc:guitar', st[0].id);
assert.strictEqual(proj('pc:guitar').nextStep, 'fix the needle', 'next one up');
assert.strictEqual(proj('pc:guitar').leftOff, 'done: open tuner.ts', 'tick touches the project');
const last = rows(G, 'Activity').slice(-1)[0];
assert.strictEqual(rows(G, 'Activity').length, acts + 1);
assert.strictEqual(last.source, 'step'); assert.strictEqual(last.detail, 'done: open tuner.ts'); assert.strictEqual(last.key, 'pc:guitar');
assert(s.wins.some(w => w.name === 'Guitar practice app' && w.details.indexOf('done: open tuner.ts') >= 0), 'shows in Done wins');

s = G.act(k, 'step-done', 'pc:guitar', st[0].id); // undo: no new activity
assert.strictEqual(rows(G, 'Activity').length, acts + 1, 'untick logs nothing');
s = G.act(k, 'step-top', 'pc:guitar', st[2].id);
assert.strictEqual(proj('pc:guitar').nextStep, 'push it');
s = G.act(k, 'step-edit', 'pc:guitar', { id: st[2].id, text: 'push it today' });
assert.strictEqual(view(s, 'pc:guitar').nextStep, 'push it today');
s = G.act(k, 'step-del', 'pc:guitar', st[2].id);
assert.deepStrictEqual(view(s, 'pc:guitar').steps.map(x => x.text), ['open tuner.ts', 'fix the needle']);

// the old 'note' action still works and edits the next step; server caps length
s = G.act(k, 'note', 'pc:guitar', 'x'.repeat(500));
assert.strictEqual(proj('pc:guitar').nextStep.length, 200, 'text capped');

// garbage in the sheet doesn't break anything
const sh = G.SpreadsheetApp.openById(G.__props.SHEET_ID).getSheetByName('Projects');
const col = sh.rows[0].indexOf('steps'), row = sh.rows.findIndex(r => r[0] === 'drive:taxes');
sh.rows[row][col] = '{not json';
assert.deepStrictEqual(view(G.getState(k), 'drive:taxes').steps, [], 'bad JSON -> []');
G.act(k, 'step-add', 'drive:taxes', 'find receipts');
assert.strictEqual(proj('drive:taxes').nextStep, 'find receipts');

console.log('steps ok');
