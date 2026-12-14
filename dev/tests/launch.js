// Update check and "Report a problem" on the real Code.gs: node dev/tests/launch.js
const assert = require('assert'), path = require('path');
const { seeded } = require('../gas');
const SEED = path.join(__dirname, '..', 'seed.json');

const G = seeded(SEED), k = G.__props.SECRET, rel = /releases\/latest$/;
const releaseCalls = () => G.__fetched.filter(f => rel.test(f.url)).length;

// no release yet (GitHub 404): no banner, and checked once that day
G.__github = url => (rel.test(url) ? null : []);
G.hourly();
assert.strictEqual(G.getState(k).update, null, 'no release, no banner');
G.hourly();
assert.strictEqual(releaseCalls(), 1, 'checked at most once a day');

// a newer release shows; the same or an older one does not
const release = tag => { G.__github = url => (rel.test(url) ? { tag_name: tag, html_url: 'https://github.com/x/y/releases/tag/' + tag } : []); delete G.__props.UPDATE_CHECKED; G.hourly(); };
release('v1.1.0');
assert.deepStrictEqual(JSON.parse(JSON.stringify(G.getState(k).update)), { version: '1.0.0', tag: 'v1.1.0', url: 'https://github.com/x/y/releases/tag/v1.1.0' });
release('v1.0.0');
assert.strictEqual(G.getState(k).update, null, 'same version, no banner');

// a link that isn't GitHub is never stored
release('v9.0.0'); G.__github = url => (rel.test(url) ? { tag_name: 'v9.9.9', html_url: 'javascript:alert(1)' } : []); delete G.__props.UPDATE_CHECKED; G.hourly();
assert.strictEqual(G.getState(k).update.url, 'https://github.com/x/y/releases/tag/v9.0.0', 'only github.com links');

// GitHub down: hourly still finishes and tries again next hour
G.__github = url => { if (rel.test(url)) throw new Error('timeout'); return []; };
delete G.__props.UPDATE_CHECKED;
G.hourly();
assert(!G.__props.UPDATE_CHECKED, 'a failed check is retried');

// diagnostics: version and source health, never project names, tokens or the secret
G.saveSettings(k, { githubUser: 'me', githubToken: 'ghp_secret123' });
assert.throws(() => G.getDiagnostics('wrong'), /forbidden/);
const d = G.getDiagnostics(k);
assert(/^Breadcrumbs 1\.0\.0 \(newest: v9\.0\.0\)/.test(d.text) && /GitHub token saved/.test(d.text) && /calendar: ok at/.test(d.text), d.text);
const names = G.getState(k).projects.map(p => p.name).filter(n => n !== 'Breadcrumbs'); // the seed has a project named like the app
assert(names.length && names.every(n => d.text.indexOf(n) < 0), 'no project names');
assert(d.text.indexOf('ghp_secret123') < 0 && d.text.indexOf(k) < 0, 'no token or secret');
assert.strictEqual(d.issues, 'https://github.com/JosephWymanCode/Breadcrumbs/issues/new');
console.log('launch ok');
