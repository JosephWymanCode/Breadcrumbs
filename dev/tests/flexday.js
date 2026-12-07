// Flexible day through the real Code.gs: not today, snooze, energy. node dev/tests/flexday.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), K = G.__props.SECRET;
const names = s => s.focus.map(p => p.key).join();
const proj = k => rows(G, 'Projects').find(p => p.key === k);

let s = G.getState(K);
assert.strictEqual(names(s), 'gh:breadcrumbs,pc:guitar,drive:taxes');
assert.strictEqual(s.energy, 'normal');

// not today: gone from focus for today, stays a kept project
s = G.act(K, 'skip', 'pc:guitar');
assert.strictEqual(proj('pc:guitar').skipDate, s.today);
assert.strictEqual(names(s), 'gh:breadcrumbs,drive:taxes', 'skipped project leaves focus');

// a pin plus not today: the pin is cleared and the next candidate fills the slot
s = G.act(K, 'focus', 'pc:guitar');
assert.strictEqual(proj('pc:guitar').skipDate, '', 'pinning undoes not today');
G.act(K, 'focus', 'pc:guitar'); // unpin again
s = G.act(K, 'revive', 'gh:blog');
assert(names(s).startsWith('gh:blog'), 'revived is first');
s = G.act(K, 'skip', 'gh:blog');
assert.strictEqual(proj('gh:blog').focusDate, '', 'not today clears the pin');
assert(!names(s).includes('gh:blog') && s.focus.length === 3, 'slot refilled: ' + names(s));
assert(s.quiet.some(p => p.key === 'gh:blog'), 'skipped dormant project is back in Going quiet');

// snooze: hidden from quiet, flagged on the list, arg clamped, cleared by unsnooze and by a pin
s = G.act(K, 'snooze', 'drive:book', '7');
assert.strictEqual(proj('drive:book').snoozeUntil, G.addDays(s.today, 7));
assert(!s.quiet.some(p => p.key === 'drive:book'), 'snoozed is not quiet');
assert(s.projects.find(p => p.key === 'drive:book').snoozed, 'flagged as snoozed');
G.act(K, 'snooze', 'drive:book', 'junk');
assert.strictEqual(proj('drive:book').snoozeUntil, G.addDays(s.today, 7), 'bad arg falls back to a week');
G.act(K, 'snooze', 'drive:book', '99999');
assert.strictEqual(proj('drive:book').snoozeUntil, G.addDays(s.today, 365), 'capped at a year');
s = G.act(K, 'unsnooze', 'drive:book');
assert.strictEqual(proj('drive:book').snoozeUntil, '');
G.act(K, 'snooze', 'drive:book', '3');
s = G.act(K, 'revive', 'drive:book');
assert.strictEqual(proj('drive:book').snoozeUntil, '', 'revive clears a snooze');
assert(names(s).startsWith('drive:book'));

// energy: low puts a project with a known next step ahead; yesterday's setting is ignored
G.act(K, 'focus', 'drive:book'); // unpin
G.act(K, 'note', 'drive:taxes', 'find one receipt');
assert.throws(() => G.setEnergy('wrong', 'low'), /forbidden/);
s = G.setEnergy(K, 'low');
assert.strictEqual(s.energy, 'low');
assert.strictEqual(names(s), 'gh:breadcrumbs,drive:taxes,pc:guitar', 'low energy order: ' + names(s));
G.__props.ENERGY = JSON.stringify({ date: '2000-01-01', level: 'low' });
assert.strictEqual(G.getState(K).energy, 'normal', 'energy resets the next day');
assert.strictEqual(G.setEnergy(K, 'bogus').energy, 'normal');

// morning: digest skips snoozed projects; calendar blocks follow the focus list
G.act(K, 'snooze', 'gh:blog', '7');
G.act(K, 'snooze', 'drive:book', '7');
G.act(K, 'skip', 'pc:guitar');
G.morning();
const text = G.__sent[0][2];
assert(!/GOING QUIET/.test(text), 'no snoozed projects in the digest');
assert(!G.__events.some(e => /Guitar/.test(e.title)), 'no calendar block for a not-today project');

// done projects ignore not today and snooze
G.act(K, 'finish', 'drive:taxes');
G.act(K, 'skip', 'drive:taxes');
G.act(K, 'snooze', 'drive:taxes', '3');
assert(!proj('drive:taxes').skipDate && !proj('drive:taxes').snoozeUntil, 'done project is not set aside');

// everything set aside: a cleared deck, said kindly
G.act(K, 'skip', 'gh:breadcrumbs');
s = G.getState(K);
assert(!s.focus.length && s.cleared, 'cleared deck: ' + names(s));

console.log('flexday ok');
