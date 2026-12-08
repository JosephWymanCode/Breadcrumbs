// Calendar sync through the real Code.gs, on a frozen clock: node dev/tests/calendar.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');
const SEED = path.join(__dirname, '..', 'seed.json');
const ny = hm => new Date('2026-12-08T' + hm + ':00-05:00'); // a Tuesday, New York time
const hm = d => new Date(d).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
const opts = { now: ny('07:00') }; // mutate opts.now to move the clock
const G = seeded(SEED, opts), K = G.__props.SECRET;
const block = name => G.__events.find(e => e.title === '🎯 ' + name);

// morning: blocks at the focus times; a taken slot moves to the next free one; all-day events don't count
G.__events.push({ title: 'Dentist', start: ny('09:45'), end: ny('10:30') }, { title: 'Holiday', start: ny('00:00'), end: ny('23:59'), allDay: true });
G.morning();
const focus = G.getState(K).focus.map(p => p.name);
assert.strictEqual(focus.length, 3, 'three in focus: ' + focus);
assert.strictEqual(focus.map(n => hm(block(n).start)).join(), '10:30,14:00,16:00', 'blocks follow the focus times, Dentist pushes the first');
const bc = block('Breadcrumbs');
assert(/^Next: deploy to Apps Script\n.*\?k=.*\n#breadcrumbs gh:breadcrumbs$/.test(bc.description), 'block text: ' + bc.description);
const n = G.__events.length;
G.hourly(); G.morning();
assert.strictEqual(G.__events.length, n, 'running again never double-books');
assert(G.__events.filter(e => /#breadcrumbs/.test(e.description)).every(e => e.visibility === 'PRIVATE'), 'focus blocks are private: their text holds the personal link');

// the plan changes during the day: block text follows the steps, a skipped project's future block goes
opts.now = ny('11:00');
G.act(K, 'step-add', 'gh:breadcrumbs', 'write the README');
const out = focus.find(x => x !== 'Breadcrumbs'), outKey = G.getState(K).focus.find(p => p.name === out).key;
G.act(K, 'skip', outKey);
G.hourly();
assert.strictEqual(block('Breadcrumbs').description.split('\n')[1], 'Then: write the README', 'steps reach the block that already happened today too');
assert(!block(out), 'skipped project loses its future block');
G.getState(K).focus.slice(0, 3).forEach(p => assert(block(p.name), 'new focus project gets a block: ' + p.name));

// the user's own edits win: a moved block stays, a deleted one is not made again
const moved = G.__events.find(e => /#breadcrumbs/.test(e.description) && e.start > ny('11:00'));
moved.start = ny('19:00'); moved.end = ny('19:45');
const gone = G.__events.find(e => /#breadcrumbs/.test(e.description) && e !== moved && e.start > ny('11:00'));
G.__events.splice(G.__events.indexOf(gone), 1);
const before = G.__events.length;
G.hourly();
assert.strictEqual(G.__events.length, before, 'deleted block not remade');
assert.strictEqual(hm(moved.start), '19:00', 'moved block left alone');

// re-pinning a project whose block the sync removed gives it a new one
G.act(K, 'focus', outKey);
G.hourly();
assert(block(out) && block(out).start >= ny('11:00'), 'pinned again: new block, not in the past');

// blocks off, quiet days, before the morning hour: hands off the calendar
for (const [props, at] of [[{ MAKE_BLOCKS: 'off' }, '08:00'], [{ QUIET_DAYS: 'Tue' }, '08:00'], [{}, '06:00']]) {
  const o = { now: ny(at) }, H = seeded(SEED, o);
  Object.assign(H.__props, props);
  H.hourly();
  assert.strictEqual(H.__events.length, 0, 'no blocks with ' + JSON.stringify(props) + ' at ' + at);
}

// reading the calendar: a meeting is logged once, after it ends, not while it runs
const ro = { now: ny('09:00') }, R = seeded(SEED, ro);
R.__props.MAKE_BLOCKS = 'off';
R.__events.push({ title: 'Taxes 2026 call', start: ny('08:30'), end: ny('09:30') });
R.__props.CURSOR_calendar = ny('08:00').toISOString();
const meetings = () => rows(R, 'Activity').filter(a => a.source === 'calendar').length;
R.hourly();
assert.strictEqual(meetings(), 0, 'in-progress meeting not logged yet');
ro.now = ny('10:00'); R.hourly();
ro.now = ny('11:00'); R.hourly();
assert.strictEqual(meetings(), 1, 'logged once, after it ended');
console.log('calendar ok');
