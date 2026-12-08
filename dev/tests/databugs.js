// Activity is never dropped or logged twice: late GitHub events, overlapping runs, busy hours. node dev/tests/databugs.js
const assert = require('assert');
const { load, rows } = require('../gas');

const T0 = new Date('2026-12-08T15:00:00Z'), H = 3600000, at = ms => new Date(+T0 + ms);
const G = load({ now: T0 }); G.setup();
['github', 'drive', 'gmail', 'calendar'].forEach(s => { G.__props['CURSOR_' + s] = at(-H).toISOString(); });
const acts = src => rows(G, 'Activity').filter(a => a.source === src);

// 1. a GitHub event that shows up in the feed after its cursor already passed it still counts, once
G.__props.GITHUB_USER = 'me'; G.__props.GITHUB_TOKEN = 't';
const ev = (id, ms) => ({ id, type: 'IssuesEvent', created_at: at(ms).toISOString(), repo: { name: 'me/app' }, payload: { issue: { title: 'bug ' + id } } });
G.__github = [ev('1', -30 * 60000)];
G.hourly();
assert.strictEqual(acts('github').length, 1);
G.__github = [ev('1', -30 * 60000), ev('2', -2 * H)]; // #2 happened before the last run but arrived late
G.hourly();
assert.deepStrictEqual(acts('github').map(a => a.detail).sort(), ['issue: bug 1', 'issue: bug 2'], 'late event logged, early one not repeated');

// 2. two runs reading the same window (Sunday's morning + weekly + hourly) log each thing once
G.__gmail = [{ subject: 'Re: app launch', time: at(-10 * 60000).toISOString() }];
G.__drive = [{ id: 'f1', name: 'notes', folder: 'd1', folderName: 'Garden', time: at(-5 * 60000).toISOString() }];
['github', 'drive', 'gmail', 'calendar'].forEach(s => { G.__props['CURSOR_' + s] = at(-H).toISOString(); });
G.hourly();
['github', 'drive', 'gmail', 'calendar'].forEach(s => { G.__props['CURSOR_' + s] = at(-H).toISOString(); }); // as if a second run started before the first saved
G.hourly();
assert.strictEqual(acts('drive').length, 1, 'drive edit logged once');
assert.strictEqual(acts('github').length, 2, 'github not repeated');

// 3. a busy hour: more Drive edits than one run takes are read over the next runs, none dropped
const G2 = load({ now: T0 }); G2.setup();
['github', 'drive', 'gmail', 'calendar'].forEach(s => { G2.__props['CURSOR_' + s] = at(-H).toISOString(); });
G2.__drive = Array.from({ length: 450 }, (_, i) => ({ id: 'f' + i, name: 'f' + i, folder: 'd1', folderName: 'Big', time: at(-H + (i + 1) * 7000).toISOString() }));
G2.__gmail = Array.from({ length: 120 }, (_, i) => ({ subject: 'mail ' + i, time: at(-H + (i + 1) * 25000).toISOString() }));
G2.addProject(G2.__props.SECRET, 'mail'); // sent mail only counts toward a kept project with its name
G2.hourly();
assert(+new Date(G2.__props.CURSOR_drive) < +T0, 'drive cursor stops where it stopped reading');
for (let i = 0; i < 6; i++) G2.hourly();
const d2 = rows(G2, 'Activity').filter(a => a.source === 'drive');
assert.strictEqual(new Set(d2.map(a => a.detail)).size, 450, 'all 450 drive edits arrive');
assert.strictEqual(d2.length, 450, 'none twice');
assert.strictEqual(G2.__props.CURSOR_drive, T0.toISOString(), 'cursor catches up to now');
const g2 = rows(G2, 'Activity').filter(a => a.source === 'gmail');
assert.strictEqual(new Set(g2.map(a => a.detail)).size, 120, 'all 120 sent emails arrive');
assert.strictEqual(g2.length, 120, 'no email twice');

console.log('databugs ok');
