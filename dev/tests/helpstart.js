// "Help me start" step ideas: built-in by default, AI only when switched on with a key. node dev/tests/helpstart.js
const assert = require('assert'), path = require('path');
const { seeded, rows } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), k = G.__props.SECRET;
const calls = () => G.__fetched.filter(f => /anthropic/.test(f.url));

// off by default: built-in ideas, nothing sent anywhere, nothing saved
let r = G.suggestSteps(k, 'pc:guitar');
assert(!r.ai && r.steps.length >= 3 && /left off: src\/tuner\.ts/.test(r.steps[0]), 'built-in ideas from where you left off: ' + r.steps);
assert.strictEqual(calls().length, 0, 'AI is off by default');
assert.strictEqual(G.getSettings(k).aiSteps, false);
assert.strictEqual(rows(G, 'Projects').find(p => p.key === 'pc:guitar').steps || '', '', 'suggesting saves nothing');

// switching AI on needs a key; the key is never sent back to the page
assert.throws(() => G.saveSettings(k, { aiSteps: true }), /Anthropic API key/);
assert.throws(() => G.saveSettings(k, { aiSteps: true, anthropicKey: 'nope' }), /sk-ant-/);
const st = G.saveSettings(k, { aiSteps: true, anthropicKey: 'sk-ant-test' });
assert(st.aiSteps && st.hasAiKey && !JSON.stringify(st).includes('sk-ant-test'), 'key stored, not echoed');

// AI on: the request carries the project and its trail, and the reply becomes the ideas
let sent;
G.__anthropic = req => { sent = req; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ steps: ['Open tuner.ts', 'Fix the needle wobble', 'Open tuner.ts'] }) }] }; };
r = G.suggestSteps(k, 'pc:guitar');
assert.strictEqual(JSON.stringify(r), JSON.stringify({ steps: ['Open tuner.ts', 'Fix the needle wobble'], ai: true }));
assert(/Guitar practice app/.test(sent.messages[0].content) && sent.output_config.format.type === 'json_schema', 'request has the project and asks for JSON');
assert.strictEqual(calls()[0].o.headers['x-api-key'], 'sk-ant-test');

// AI down: built-in ideas with a kind note
G.__anthropic = null;
r = G.suggestSteps(k, 'pc:guitar');
assert(!r.ai && r.steps.length && /didn't answer/.test(r.note), 'falls back when AI fails');

// removing the key turns AI off again
assert.strictEqual(G.saveSettings(k, { clearAiKey: true }).aiSteps, false);
assert.strictEqual(G.__props.ANTHROPIC_KEY, undefined);
console.log('helpstart ok');
