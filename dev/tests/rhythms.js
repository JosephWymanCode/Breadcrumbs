// Evening wrap-up, weekly review, quiet days, plan-tomorrow: node dev/tests/rhythms.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');
const SEED = path.join(__dirname, '..', 'seed.json');
const ALL_DAYS = 'Sun,Mon,Tue,Wed,Thu,Fri,Sat';
const pushes = G => G.__fetched.filter(f => /ntfy\.sh/.test(f.url));

// setup: triggers at the right times, and they can be turned off
let G = seeded(SEED);
const ev = G.__triggers.find(t => t.fn === 'evening'), wk = G.__triggers.find(t => t.fn === 'weekly');
assert.strictEqual(ev.opts.atHour, 18, 'evening at 18 by default');
assert.strictEqual(wk.opts.onWeekDay, 'SUNDAY'); assert.strictEqual(wk.opts.atHour, 7, 'weekly Sunday 7am');
G.__props.EVENING_TIME = '20:30'; G.setup();
assert.strictEqual(G.__triggers.find(t => t.fn === 'evening').opts.atHour, 20, 'EVENING_TIME moves the trigger');
G.__props.EVENING_TIME = 'off'; G.__props.WEEKLY = 'Off'; G.setup();
assert.deepStrictEqual(G.__triggers.map(t => t.fn).sort(), ['hourly', 'morning'], 'rhythms can be switched off');

// Settings screen: evening hour and the weekly switch re-create the triggers
G = seeded(SEED);
let st = G.saveSettings(G.__props.SECRET, { eveningHour: '20', weekly: false });
assert.strictEqual(st.eveningHour, 20); assert.strictEqual(st.weekly, false);
assert.deepStrictEqual(G.__triggers.filter(t => t.fn === 'evening').map(t => t.opts.atHour), [20], 'evening moved via Settings');
assert(!G.__triggers.some(t => t.fn === 'weekly'), 'weekly off via Settings');
st = G.saveSettings(G.__props.SECRET, { eveningHour: '' });
assert.strictEqual(st.eveningHour, null); assert(!G.__triggers.some(t => t.fn === 'evening'), 'evening off via Settings');

// evening push: what moved today (this calendar day, not the last 24h); the click URL has no secret
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
G = seeded(SEED);
G.writeRows_('Activity', G.ACT_COLS, [{ time: ago(0.0005), key: 'gh:breadcrumbs', detail: 'a' }, { time: ago(0.0006), key: 'pc:guitar', detail: 'b' },
  { time: ago(1.01), key: 'drive:taxes', detail: 'yesterday' }]);
G.evening();
const p = pushes(G)[0];
assert.strictEqual(p.o.payload, "Today you moved: Breadcrumbs, Guitar practice app. Pick tomorrow's first step?");
assert.strictEqual(p.o.headers.Click, 'https://script.google.com/macros/s/DEV/exec', 'click opens the plain URL, never the secret link');
G = seeded(null); G.evening();
assert(/^Quiet day\. That's allowed/.test(pushes(G)[0].o.payload), 'nothing moved: gentle text');

// doGet passes plan through to the page (and nothing else)
G = seeded(SEED);
assert(/PLAN = 'tomorrow' === 'tomorrow'/.test(G.doGet({ parameter: { k: G.__props.SECRET, plan: 'tomorrow' } }).getContent()), 'plan reaches the page');
assert(/PLAN = '' === 'tomorrow'/.test(G.doGet({ parameter: { k: G.__props.SECRET, plan: '<x>' } }).getContent()), 'other plan values dropped');

// weekly email: wins with counts, new projects, picks; reads the whole week of Activity
G.appendRows_('Activity', G.ACT_COLS, [3, 5, 6].map(d => ({ time: ago(d), source: 'pc', key: 'pc:guitar', detail: 'x' })));
G.weekly();
const [to, subject, text] = G.__sent[0];
assert.strictEqual(to, 'me@example.com');
assert.strictEqual(subject, 'Your week: you touched 2 projects');
assert(text.indexOf('✓ Guitar practice app (4 updates)') >= 0, 'counts include activity older than 2 days:\n' + text);
assert(/NEW THIS WEEK[^\n]*\n  • resume/.test(text), 'new project listed');
assert(/IDEAS FOR NEXT WEEK/.test(text) && /\?k=/.test(text), 'picks and app link');

// quiet days: no pushes, no calendar blocks; morning email still goes unless QUIET_EMAIL=yes
G = seeded(SEED); G.__props.QUIET_DAYS = ALL_DAYS;
G.morning(); G.evening();
assert.strictEqual(pushes(G).length, 0, 'no pushes on quiet days');
assert.strictEqual(G.__events.length, 0, 'no calendar blocks on quiet days');
assert.strictEqual(G.__sent.length, 1, 'morning email still sent');
G.__props.QUIET_EMAIL = 'yes';
G.morning(); G.weekly();
assert.strictEqual(G.__sent.length, 1, 'QUIET_EMAIL=yes silences email too');

// planTomorrow: needs the secret, pins tomorrow, caps the step, and tomorrow's focus picks it
G = seeded(SEED);
assert.throws(() => G.planTomorrow('wrong', 'gh:blog', 'x'), /forbidden/);
const s = G.planTomorrow(G.__props.SECRET, 'gh:blog', 'y'.repeat(300));
const tomorrow = G.addDays(s.today, 1), blog = rows(G, 'Projects').find(r => r.key === 'gh:blog');
assert.strictEqual(blog.focusDate, tomorrow, 'pinned for tomorrow');
assert.strictEqual(blog.nextStep.length, 200, 'step capped at 200');
assert(!s.focus.some(f => f.key === 'gh:blog'), 'not in today\'s focus');
const nextNoon = new Date(tomorrow + 'T12:00:00Z');
assert.strictEqual(G.pickFocus(G.readRows_('Projects', G.PROJ_COLS), nextNoon, tomorrow)[0].key, 'gh:blog', 'tomorrow starts with it');
G.planTomorrow(G.__props.SECRET, 'gh:blog', '');
assert.strictEqual(rows(G, 'Projects').find(r => r.key === 'gh:blog').nextStep.length, 200, 'empty step keeps the old one');

// planTomorrow wakes a snoozed project and puts the step first, keeping the existing next step behind it
G = seeded(SEED);
G.act(G.__props.SECRET, 'snooze', 'gh:breadcrumbs', 7);
G.planTomorrow(G.__props.SECRET, 'gh:breadcrumbs', 'write the README');
const bc = rows(G, 'Projects').find(r => r.key === 'gh:breadcrumbs');
assert.strictEqual(bc.snoozeUntil, '', 'plan clears the snooze');
assert.strictEqual(bc.nextStep, 'write the README');
assert.strictEqual(G.stepsOf(bc).map(s => s.text).join('|'), 'write the README|deploy to Apps Script', 'old step kept after the planned one');

console.log('rhythms ok');
