// Runs every .js file in dev/<dir> in its own process; exits non-zero if any fails. Usage: node dev/run-all.js tests|e2e
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const dir = path.join(__dirname, process.argv[2]);
let failed = 0;
fs.readdirSync(dir).filter(f => f.endsWith('.js') && !f.startsWith('_')).sort().forEach(f => {
  const r = spawnSync(process.execPath, [path.join(dir, f)], { stdio: 'inherit' });
  if (r.status !== 0) { failed++; console.error('FAILED: ' + f); }
});
process.exit(failed ? 1 : 0);
