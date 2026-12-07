// Finish / reopen / "back on it?" / trail through the real Code.gs: node dev/tests/finish.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), k = G.__props.SECRET;
const proj = key => rows(G, 'Projects').find(p => p.key === key);

assert.throws(() => G.getTrail('wrong', 'gh:breadcrumbs'), /forbidden/);

// finish: leaves focus and projects, lands in finished with today's date
let s = G.act(k, 'finish', 'gh:breadcrumbs');
assert.strictEqual(proj('gh:breadcrumbs').state, 'done');
assert.strictEqual(proj('gh:breadcrumbs').doneDate, s.today);
assert(!s.focus.some(p => p.key === 'gh:breadcrumbs') && !s.projects.some(p => p.key === 'gh:breadcrumbs'), 'out of focus and projects');
assert.strictEqual(s.finished[0].key, 'gh:breadcrumbs');
assert(/FINISHED THIS WEEK\n {2}★ Breadcrumbs/.test(G.digestText(s, '').text), 'digest celebrates it');

// PC activity on a finished project: recorded, but it stays done and asks "back on it?"
const r = G.doPost({ postData: { contents: JSON.stringify({ secret: k, items: [{ name: 'Breadcrumbs', file: 'notes.md', time: new Date().toISOString() }] }) } });
assert.strictEqual(JSON.parse(r.getContent()).n, 1, r.getContent());
assert.strictEqual(proj('gh:breadcrumbs').state, 'done', 'activity does not silently reopen');
assert.strictEqual(proj('gh:breadcrumbs').stirred, 'yes');
assert.strictEqual(proj('gh:breadcrumbs').leftOff, 'edited notes.md');
s = G.getState(k);
assert.strictEqual(s.stirred[0].key, 'gh:breadcrumbs');

// trail: newest first, read from the whole sheet
const trail = G.getTrail(k, 'gh:breadcrumbs');
assert.deepStrictEqual([...trail].map(a => a.detail), ['edited notes.md', 'commit: add morning digest']);
G.appendRows_('Activity', G.ACT_COLS, Array.from({ length: 12 }, (_, i) => ({ time: '2020-01-0' + (i % 9 + 1) + 'T00:00:00Z', source: 'pc', key: 'pc:guitar', detail: 'old ' + i })));
assert.strictEqual(G.getTrail(k, 'pc:guitar').length, 10, 'trail caps at 10 and reads old rows');
assert.strictEqual(G.getTrail(k, 'nope').length, 0);

// settle keeps it done; reopen brings it back
s = G.act(k, 'settle', 'gh:breadcrumbs');
assert.strictEqual(s.stirred.length, 0);
assert.strictEqual(proj('gh:breadcrumbs').state, 'done');

// ticking a step on a finished project is activity like any other: it stirs, it doesn't reopen
s = G.act(k, 'step-done', 'gh:breadcrumbs', { id: '1', done: true }); // seed's nextStep migrates to step 1
assert.strictEqual(proj('gh:breadcrumbs').state, 'done');
assert.strictEqual(s.stirred[0].key, 'gh:breadcrumbs');
assert(!s.projects.some(p => p.key === 'gh:breadcrumbs'), 'finished stays out of the project list (and the Add to / merge selects)');
s = G.act(k, 'reopen', 'gh:breadcrumbs');
assert.strictEqual(proj('gh:breadcrumbs').state, 'kept');
assert.strictEqual(proj('gh:breadcrumbs').doneDate, '');
assert(s.focus.some(p => p.key === 'gh:breadcrumbs') && !s.finished.length, 'reopened project is back in focus');

console.log('finish ok');
