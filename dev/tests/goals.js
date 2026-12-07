// Life goals through the real Code.gs: node dev/tests/goals.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), K = G.__props.SECRET;
assert.throws(() => G.goalAct('wrong', 'add', '', 'x'), /forbidden/);
assert.deepStrictEqual(G.getState(K).goals, [], 'no goals before the sheet exists');

let s = G.goalAct(K, 'add', '', { name: '  Make music  ' + 'x'.repeat(80), why: 'joy', emoji: '🎸🎹' });
assert.strictEqual(s.goals.length, 1);
const g = s.goals[0];
assert.strictEqual(g.name.length, 60, 'name capped at 60');
assert(g.name.startsWith('Make music'), 'name trimmed');
assert.strictEqual(g.emoji, '🎸', 'one grapheme kept');
assert.strictEqual(g.state, 'waiting', 'no projects yet');
s = G.goalAct(K, 'add', '', 'Home');
assert.strictEqual(s.goals[1].emoji, '🌱', 'default emoji');
assert.strictEqual(G.goalAct(K, 'add', '', '   ').goals.length, 2, 'blank name is ignored');

s = G.goalAct(K, 'rename', g.id, 'Make music');
s = G.goalAct(K, 'why', g.id, 'y'.repeat(300));
assert.strictEqual(s.goals[0].name, 'Make music');
assert.strictEqual(s.goals[0].why.length, 200, 'why capped at 200');
s = G.goalAct(K, 'emoji', g.id, '🎹');
assert.strictEqual(s.goals[0].emoji, '🎹');

// link via act('goal'); unknown goal ids are refused
G.act(K, 'goal', 'pc:guitar', g.id);
s = G.act(K, 'goal', 'gh:blog', g.id);
assert.deepStrictEqual(s.goals[0].projects.map(p => p.key), ['pc:guitar', 'gh:blog'], 'goal lists its projects, newest first');
assert.strictEqual(s.goals[0].state, 'moving');
s = G.act(K, 'goal', 'drive:taxes', 'nope');
assert.strictEqual(rows(G, 'Projects').find(p => p.key === 'drive:taxes').goal, '', 'unknown goal id not linked');
s = G.act(K, 'goal', 'gh:blog', '');
assert.deepStrictEqual(s.goals[0].projects.map(p => p.key), ['pc:guitar'], 'unlink');

// a finished project counts as a win for its goal, not as a project that's waiting
s = G.act(K, 'finish', 'pc:guitar');
assert.strictEqual(s.goals[0].finished, 1);
assert.strictEqual(s.goals[0].state, 'finished');
s = G.act(K, 'reopen', 'pc:guitar');

// delete unlinks projects
s = G.goalAct(K, 'delete', g.id);
assert.deepStrictEqual(s.goals.map(x => x.name), ['Home']);
assert.strictEqual(rows(G, 'Projects').find(p => p.key === 'pc:guitar').goal, '', 'delete unlinks projects');

console.log('goals ok');
