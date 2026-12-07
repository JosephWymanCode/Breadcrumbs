// Undo: restore(k, rows) puts snapshots back. node dev/tests/restore.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), K = G.__props.SECRET;
const byKey = k => rows(G, 'Projects').find(p => p.key === k);
const snap = k => JSON.parse(JSON.stringify(Object.assign({ status: 'active', days: 1 }, byKey(k)))); // client sends decorated rows

// validation
assert.throws(() => G.restore('wrong', [snap('gh:blog')]), /forbidden/);
assert.throws(() => G.restore(K, []), /bad restore/, 'empty');
assert.throws(() => G.restore(K, 'x'), /bad restore/, 'not an array');
assert.throws(() => G.restore(K, Array(6).fill(snap('gh:blog'))), /bad restore/, 'more than 5 rows');
assert.throws(() => G.restore(K, [{ key: 'nocolon', name: 'x' }]), /bad restore/, 'key must be source:id');
assert.throws(() => G.restore(K, [null]), /bad restore/, 'row must be an object');

// park -> restore brings it back; unknown fields are dropped
let before = snap('drive:taxes');
G.act(K, 'park', 'drive:taxes');
assert.strictEqual(byKey('drive:taxes').state, 'parked');
const s = G.restore(K, [Object.assign(before, { evil: '=HACK()' })]);
assert.strictEqual(byKey('drive:taxes').state, 'kept', 'park undone');
assert(!('evil' in byKey('drive:taxes')), 'unknown field not written as a column');
assert(s.projects.some(p => p.key === 'drive:taxes'), 'returns fresh state');

// merge -> restore re-inserts "from" and puts back "into"
const from = snap('pc:resume'), into = snap('gh:blog'), n = rows(G, 'Projects').length;
G.act(K, 'merge', 'pc:resume', 'gh:blog');
assert(!byKey('pc:resume'), 'merge removed the from project');
assert(/pc:resume/.test(byKey('gh:blog').aliases), 'merge aliased it');
assert.strictEqual(byKey('gh:blog').leftOff, 'edited resume-v4.docx', 'merge took the newer leftOff');
G.restore(K, [from, into]);
assert.strictEqual(rows(G, 'Projects').length, n, 'from re-inserted, nothing duplicated');
assert.strictEqual(byKey('pc:resume').state, 'detected');
assert.strictEqual(byKey('gh:blog').aliases, '', 'into aliases restored');
assert.strictEqual(byKey('gh:blog').leftOff, 'commit: draft post on focus', 'into leftOff restored');
assert.strictEqual(byKey('gh:blog').lastTouched, into.lastTouched, 'into lastTouched restored');

// rename -> restore
G.act(K, 'rename', 'gh:blog', 'My blog');
G.restore(K, [into]);
assert.strictEqual(byKey('gh:blog').name, 'blog', 'rename undone');

// partial row (client sends only changed fields): other columns are kept; folder names may contain commas
G.act(K, 'park', 'gh:blog');
G.restore(K, [{ key: 'gh:blog', state: 'kept' }]);
assert.strictEqual(byKey('gh:blog').state, 'kept');
assert.strictEqual(byKey('gh:blog').leftOff, 'commit: draft post on focus', 'untouched fields kept');
G.restore(K, [{ key: 'pc:taxes, 2026', name: 'Taxes, 2026', state: 'kept' }]);
assert.strictEqual(byKey('pc:taxes, 2026').name, 'Taxes, 2026');

// finish, snooze and step-del undo through the columns they touch
let b = snap('gh:breadcrumbs');
G.act(K, 'finish', 'gh:breadcrumbs');
G.restore(K, [{ key: b.key, state: b.state, doneDate: b.doneDate, stirred: b.stirred }]);
assert.strictEqual(byKey('gh:breadcrumbs').state, 'kept', 'finish undone');
G.act(K, 'snooze', 'gh:breadcrumbs', 3);
G.restore(K, [{ key: b.key, snoozeUntil: '', snoozedAt: '' }]);
assert.strictEqual(byKey('gh:breadcrumbs').snoozeUntil, '', 'snooze undone');
G.act(K, 'step-add', 'gh:breadcrumbs', 'write tests');
b = snap('gh:breadcrumbs');
const id = JSON.parse(b.steps).filter(x => x.text === 'write tests')[0].id;
G.act(K, 'step-del', 'gh:breadcrumbs', id);
assert(!/write tests/.test(byKey('gh:breadcrumbs').steps));
G.restore(K, [{ key: b.key, steps: JSON.parse(b.steps), nextStep: b.nextStep }]); // parsed array is stored as JSON
assert(/write tests/.test(byKey('gh:breadcrumbs').steps), 'step-del undone');
assert.strictEqual(byKey('gh:breadcrumbs').steps, b.steps);

console.log('restore ok');
