// First-run setup page: node dev/tests/setup-page.js
const assert = require('assert');
const { load } = require('../gas');

const G = load();
const page = G.doGet({ parameter: {} }).getContent();
assert(/Set up Breadcrumbs/.test(page) && /firstRunSetup/.test(page), 'not set up yet: doGet serves the Setup page without k');

const r = G.firstRunSetup();
assert(G.__props.SHEET_ID && G.__props.SECRET, 'firstRunSetup runs setup');
assert.strictEqual(r.link, 'https://script.google.com/macros/s/DEV/exec?k=' + G.__props.SECRET, 'returns the personal link');
assert.strictEqual(r.topic, G.__props.NTFY_TOPIC, 'returns the ntfy topic');
assert.deepStrictEqual(G.__triggers.map(t => t.fn).sort(), ['evening', 'hourly', 'morning', 'weekly'], 'triggers installed');

assert.throws(() => G.firstRunSetup(), /already set up/, 'second call refuses');
const noK = G.doGet({ parameter: {} }).getContent();
assert(/Home Screen/.test(noK) && noK.indexOf(G.__props.SECRET) < 0 && !/firstRunSetup/.test(noK), 'after setup, no k = a pointer page with no data');
assert.strictEqual(G.doGet({ parameter: { k: 'nope' } }).getContent(), 'Not found', 'after setup, wrong k = Not found');
assert(/<title>Breadcrumbs/.test(G.doGet({ parameter: { k: G.__props.SECRET } }).getContent()), 'right k = the app');

// a setup that failed halfway (sheet made, no SECRET yet) still shows the page and can be retried
const F = load();
const real = F.installTriggers_; F.installTriggers_ = () => { throw new Error('trigger quota'); };
assert.throws(() => F.firstRunSetup(), /trigger quota/);
assert(F.__props.SHEET_ID && !F.__props.SECRET, 'half-finished');
assert(/firstRunSetup/.test(F.doGet({ parameter: {} }).getContent()), 'setup page still shown');
F.installTriggers_ = real;
assert(/\?k=/.test(F.firstRunSetup().link), 'retry finishes setup');

// setup() from the editor still works, and the page then refuses
const H = load(); H.setup();
assert.throws(() => H.firstRunSetup(), /already set up/);
// ntfy pushes never carry the secret (topics are public to anyone who knows the name)
const { seeded } = require('../gas');
const P = seeded(require('path').join(__dirname, '..', 'seed.json'));
P.morning(); P.evening();
const ntfy = P.__fetched.filter(f => /ntfy\.sh/.test(f.url));
assert(ntfy.length >= 2, 'morning and evening both pushed');
ntfy.forEach(f => assert(JSON.stringify(f).indexOf(P.__props.SECRET) < 0, 'no secret in ntfy request: ' + JSON.stringify(f.o.headers)));

// evening plan card shows on Today by itself after the evening hour, until something is pinned ahead
P.saveSettings(P.__props.SECRET, { eveningHour: '0' });
assert.strictEqual(P.getState(P.__props.SECRET).planDue, true, 'after evening hour, nothing pinned: plan due');
const key = P.getState(P.__props.SECRET).projects[0].key;
assert.strictEqual(P.planTomorrow(P.__props.SECRET, key, '').planDue, false, 'pinned for tomorrow: no card');
P.saveSettings(P.__props.SECRET, { eveningHour: '' });
assert.strictEqual(P.getState(P.__props.SECRET).planDue, false, 'evening off: no card');
// a copy of the template Sheet: setup uses that Sheet instead of making a new one
const B = load({ bound: true });
B.firstRunSetup();
assert.strictEqual(B.__props.SHEET_ID, 'bound', 'bound copy keeps its data in its own Sheet');
assert.deepStrictEqual(B.SpreadsheetApp.openById('bound').getSheets().map(s => s.name), ['Sheet1', 'Projects', 'Activity', 'Goals'], 'tabs added, the template\'s own tab kept');
B.addProject(B.__props.SECRET, 'Learn piano');
assert.strictEqual(B.getState(B.__props.SECRET).projects[0].name, 'Learn piano', 'works end to end');

console.log('setup-page tests ok');
