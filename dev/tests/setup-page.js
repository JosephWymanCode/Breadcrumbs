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
assert.deepStrictEqual(G.__triggers.map(t => t.fn).sort(), ['hourly', 'morning'], 'triggers installed');

assert.throws(() => G.firstRunSetup(), /already set up/, 'second call refuses');
assert.strictEqual(G.doGet({ parameter: {} }).getContent(), 'Not found', 'after setup, no k = Not found');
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
console.log('setup-page tests ok');
