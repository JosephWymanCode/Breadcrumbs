// Settings, triggers and source status on the real Code.gs: node dev/tests/settings.js
const assert = require('assert'), path = require('path');
const { load, seeded } = require('../gas');
const SEED = path.join(__dirname, '..', 'seed.json');

// defaults, and the token / secret never go to the page
let G = load(); G.setup();
const k = G.__props.SECRET;
assert.throws(() => G.getSettings('wrong'), /forbidden/);
assert.throws(() => G.saveSettings('wrong', {}), /forbidden/);
let s = G.getSettings(k);
assert.deepStrictEqual([s.focusTimes.join(), s.focusMinutes, s.morningHour, s.email, s.push, s.blocks, s.activeDays, s.dormantDays],
  ['10:00,14:00,16:00', 45, 7, true, true, true, 3, 14], 'defaults');
assert.strictEqual(s.ntfyTopic, G.__props.NTFY_TOPIC);
assert(/\/exec$/.test(s.execUrl), 'exec url');
G.saveSettings(k, { githubUser: 'me', githubToken: 'ghp_secret123' });
s = G.getSettings(k);
assert.strictEqual(G.__props.GITHUB_TOKEN, 'ghp_secret123', 'token saved');
assert.strictEqual(s.hasToken, true);
const json = JSON.stringify(s);
assert(json.indexOf('ghp_secret123') < 0 && json.indexOf(k) < 0, 'token and secret never returned');
G.saveSettings(k, { githubToken: '' });
assert.strictEqual(G.__props.GITHUB_TOKEN, 'ghp_secret123', 'empty token keeps the saved one');
G.saveSettings(k, { clearToken: true });
assert.strictEqual(G.getSettings(k).hasToken, false, 'token can be removed');

// validation happens on the server and saves nothing on error
assert.throws(() => G.saveSettings(k, { focusMinutes: 5 }), /15 to 120/);
assert.throws(() => G.saveSettings(k, { activeDays: 20 }), /shorter/);
assert.throws(() => G.saveSettings(k, { focusTimes: ['1:00', '2:00', '3:00', '4:00'] }));
assert.strictEqual(G.getSettings(k).focusMinutes, 45, 'bad save changed nothing');

// triggers: re-created only when the morning hour changes
const morningAt = () => G.__triggers.filter(t => t.fn === 'morning').map(t => t.opts.atHour);
let before = G.__triggers.slice();
G.saveSettings(k, { focusMinutes: 60 });
assert.deepStrictEqual(G.__triggers, before, 'same hour keeps triggers');
G.saveSettings(k, { morningHour: 0 });
assert.deepStrictEqual(morningAt(), [0], 'morning trigger moved to the new hour');
assert.deepStrictEqual(G.__triggers.map(t => t.fn).sort(), ['evening', 'hourly', 'morning', 'weekly'], 'no duplicate triggers');
G.setup();
assert.deepStrictEqual(morningAt(), [0], 'setup keeps the saved morning hour');

// morning respects the switches and the block length
G = seeded(SEED, { now: new Date('2026-12-08T07:00:00-05:00') }); const k2 = G.__props.SECRET; // a morning, so blocks are due
G.saveSettings(k2, { email: false, push: false, blocks: false });
G.morning();
assert.strictEqual(G.__sent.length, 0, 'no email when off');
assert(!G.__fetched.some(f => /ntfy\.sh/.test(f.url)), 'no push when off');
assert.strictEqual(G.__events.length, 0, 'no blocks when off');
G.saveSettings(k2, { email: true, push: true, blocks: true, focusTimes: ['09:00'], focusMinutes: 30 });
G.morning();
assert.strictEqual(G.__sent.length, 1, 'email when on');
assert(G.__fetched.some(f => /ntfy\.sh/.test(f.url)), 'push when on');
assert.strictEqual(G.__events.length, 1, 'one block per focus time');
assert.strictEqual(G.__events[0].end - G.__events[0].start, 30 * 60000, 'block length from settings');

// thresholds reach the view
assert.strictEqual(G.getState(k2).projects.find(p => p.key === 'drive:taxes').status, 'cooling');
G.saveSettings(k2, { activeDays: 2, dormantDays: 5 });
assert.strictEqual(G.getState(k2).projects.find(p => p.key === 'drive:taxes').status, 'dormant', 'dormant threshold applied');

// status: hourly records each collector, doPost records the PC
G = seeded(SEED); const k3 = G.__props.SECRET;
G.GmailApp.search = () => { throw new Error('Gmail is down'); };
G.hourly();
let st = G.getSettings(k3).status;
assert(st.drive.ok && st.calendar.ok && st.github.ok && st.drive.at, 'working sources ok');
assert(!st.gmail.ok && /Gmail is down/.test(st.gmail.error), 'broken source keeps its error');
assert(!st.pc, 'pc not set up until it posts');
G.doPost({ postData: { contents: JSON.stringify({ secret: k3, items: [{ name: 'Robot', file: 'a.py', time: new Date().toISOString() }] }) } });
st = G.getSettings(k3).status;
assert(st.pc && st.pc.ok, 'doPost records pc status');
assert(!st.gmail.ok, 'doPost keeps other sources');

console.log('settings ok');
