// Quick capture, inbox actions and manual projects through the real Code.gs: node dev/tests/capture.js
const assert = require('assert'), path = require('path');
const { rows, seeded } = require('../gas');

const G = seeded(path.join(__dirname, '..', 'seed.json')), k = G.__props.SECRET;
assert.throws(() => G.capture('wrong', 'x'), /forbidden/);
assert.throws(() => G.inboxAct('wrong', 'x', 'done'), /forbidden/);
assert.throws(() => G.addProject('wrong', 'x'), /forbidden/);

// getState works before the Inbox sheet exists
assert.strictEqual(G.getState(k).inbox.length, 0);

// capture: empty is ignored, long text is capped, newest first
let s = G.capture(k, '   ');
assert.strictEqual(rows(G, 'Inbox').length, 0, 'empty thought ignored');
G.capture(k, 'call the vet');
s = G.capture(k, 'x'.repeat(500));
assert.strictEqual(s.inbox.length, 2);
assert.strictEqual(s.inbox[0].text.length, 300, 'capped at 300 chars');
assert.strictEqual(s.inbox[1].text, 'call the vet');
assert(rows(G, 'Inbox').every(i => i.id && i.time && i.state === 'open'));

// make it a project
const vet = s.inbox[1].id;
s = G.inboxAct(k, vet, 'project');
const p = rows(G, 'Projects').find(x => x.key === 'me:call-the-vet');
assert(p && p.state === 'kept' && p.name === 'call the vet' && p.lastTouched, 'thought became a kept project');
assert(s.focus.some(x => x.key === p.key) || s.projects.find(x => x.key === p.key).status === 'active', 'it shows as active');
assert.strictEqual(rows(G, 'Inbox').find(i => i.id === vet).state, 'done');
assert.strictEqual(s.inbox.length, 1);

// using a done thought again changes nothing
const before = rows(G, 'Projects').length;
G.inboxAct(k, vet, 'project');
assert.strictEqual(rows(G, 'Projects').length, before, 'no duplicate project');

// add to project -> next step (capped at 200)
s = G.inboxAct(k, s.inbox[0].id, 'attach', 'pc:guitar');
assert.strictEqual(rows(G, 'Projects').find(x => x.key === 'pc:guitar').nextStep.length, 200);
assert.strictEqual(s.inbox.length, 0);

// done/clear
s = G.capture(k, 'random thought');
s = G.inboxAct(k, s.inbox[0].id, 'done');
assert.strictEqual(s.inbox.length, 0);
assert.strictEqual(rows(G, 'Inbox').length, 3, 'done thoughts are kept, not deleted');

// manual project: unique key, a collector run doesn't recreate or ignore it
G.addProject(k, 'Call the vet');
s = G.addProject(k, '  ');
const mine = rows(G, 'Projects').filter(x => x.key.startsWith('me:'));
assert.strictEqual(mine.map(x => x.key).sort().join(), 'me:call-the-vet,me:call-the-vet-2');
G.__drive = [{ id: 'f9', name: 'notes.txt', folder: 'v1', folderName: 'Call the vet', time: new Date().toISOString() }];
G.hourly();
const after = rows(G, 'Projects').filter(x => /call the vet/i.test(x.name));
assert.strictEqual(after.length, 2, 'no new detected copy');
assert(after.every(x => x.state === 'kept'), 'manual projects stay kept');

console.log('capture ok');
