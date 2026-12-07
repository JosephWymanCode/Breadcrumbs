// Focus timer backend: node dev/tests/timer.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), k = G.__props.SECRET;
const proj = key => rows(G, 'Projects').find(p => p.key === key);
const acts = () => rows(G, 'Activity').filter(a => a.source === 'timer');

assert.throws(() => G.logSession('wrong', 'drive:taxes', 5), /forbidden/, 'needs the secret');
assert.strictEqual(acts().length, 0);

const before = proj('drive:taxes');
let s = G.logSession(k, 'drive:taxes', 5);
assert.deepStrictEqual(acts().map(a => [a.key, a.detail]), [['drive:taxes', 'focused 5 min']], 'writes one timer activity');
assert(+new Date(proj('drive:taxes').lastTouched) > +new Date(before.lastTouched), 'touches the project');
assert.strictEqual(proj('drive:taxes').leftOff, before.leftOff, 'keeps the existing left-off');
assert(s.wins.some(w => w.name === 'Taxes 2026' && w.details.indexOf('focused 5 min') >= 0), 'shows in Done');

G.logSession(k, 'drive:taxes', 0.4);
G.logSession(k, 'drive:taxes', -5);
G.logSession(k, 'drive:taxes', 'abc');
G.logSession(k, 'nope:missing', 5);
assert.strictEqual(acts().length, 1, 'ignores under a minute, junk, and unknown projects');
assert(!proj('nope:missing'), 'never creates a project');

G.logSession(k, 'pc:guitar', 1000);
assert.strictEqual(acts()[1].detail, 'focused 240 min', 'caps at 240');

G.__props.BODY_DOUBLE_URL = 'https://www.focusmate.com';
assert.strictEqual(G.getState(k).bodyDoubleUrl, 'https://www.focusmate.com', 'getState exposes BODY_DOUBLE_URL');
console.log('timer tests ok');
