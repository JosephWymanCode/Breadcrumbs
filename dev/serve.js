// Local dev server: the real Index.html + Code.gs + logic.js on fake Apps Script services, with seeded data.
//   npm run dev              -> http://localhost:8787  (PORT=, SEED=path/to/seed.json, TZ_NAME=Area/City, FRESH=1 for a not-set-up copy)
// The page gets a google.script.run shim that POSTs to /rpc/<fn>; the server calls that Code.gs function.
// It also exposes /dev/reset (reseed) and /dev/state (raw sheets as JSON) for tests.
const http = require('http'), path = require('path');
const { load, seeded, rows } = require('./gas');

const PORT = +process.env.PORT || 8787;
const SEED = process.env.SEED || path.join(__dirname, 'seed.json');
let G;
const reset = () => {
  G = process.env.FRESH ? load({ tz: process.env.TZ_NAME }) : seeded(SEED, { tz: process.env.TZ_NAME });
  if (process.env.EVENING_TIME) G.__props.EVENING_TIME = process.env.EVENING_TIME; // e2e: 'off' so the evening plan card doesn't depend on the clock
};
reset();

const shim = `<script>
window.google = { script: { get run() {
  var ok = function () {}, fail = function (e) { console.error(e); };
  var r = new Proxy({}, { get: function (_, fn) {
    if (fn === 'withSuccessHandler') return function (f) { ok = f; return r; };
    if (fn === 'withFailureHandler') return function (f) { fail = f; return r; };
    if (fn === 'withUserObject') return function () { return r; };
    return function () {
      fetch('/rpc/' + fn, { method: 'POST', body: JSON.stringify([].slice.call(arguments)) })
        .then(function (res) { return res.json(); })
        .then(function (j) { j.error ? fail(new Error(j.error)) : ok(j.value); }, function (e) { fail(e); });
    };
  } });
  return r;
} } };
</script>`;

// Like google.script.run, refuse values it can't carry (it silently hands the page null), so tests catch them.
const strict_ = (k, v) => { if (typeof v === 'number' && !isFinite(v)) throw new Error('cannot return ' + v + ' (at ' + k + ')'); return v; };
function send(res, code, type, body) { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); }

http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/rpc/')) {
        const fn = url.pathname.slice(5);
        if (typeof G[fn] !== 'function' || fn.endsWith('_')) return send(res, 404, 'application/json', JSON.stringify({ error: 'no such function ' + fn }));
        let value;
        try { value = G[fn].apply(null, JSON.parse(body || '[]')); } catch (e) { return send(res, 200, 'application/json', JSON.stringify({ error: e.message })); }
        try { return send(res, 200, 'application/json', JSON.stringify({ value: value === undefined ? null : value }, strict_)); }
        catch (e) { console.error(fn + ': ' + e.message); return send(res, 200, 'application/json', '{"value":null}'); }
      }
      if (url.pathname === '/dev/reset') { reset(); return send(res, 200, 'text/plain', 'ok'); }
      if (url.pathname === '/dev/state') {
        const out = {};
        if (G.__props.SHEET_ID) G.SpreadsheetApp.openById(G.__props.SHEET_ID).getSheets().forEach(s => { out[s.name] = rows(G, s.name); }); // FRESH: no sheet yet
        out.props = G.__props; out.sent = G.__sent; out.fetched = G.__fetched.map(f => f.url); out.events = G.__events;
        return send(res, 200, 'application/json', JSON.stringify(out));
      }
      if (url.pathname === '/dev/run') { // /dev/run?fn=morning : run a trigger function
        const fn = url.searchParams.get('fn'); G[fn](); return send(res, 200, 'text/plain', 'ok');
      }
      if (url.pathname === '/exec' && req.method === 'POST') {
        const out = G.doPost({ postData: { contents: body } });
        return send(res, 200, out.mime === 'JSON' ? 'application/json' : 'text/plain', out.getContent());
      }
      if (url.pathname === '/' || url.pathname === '/exec') {
        const params = Object.fromEntries(url.searchParams);
        if (url.pathname === '/' && !params.k) params.k = G.__props.SECRET; // localhost convenience
        const out = G.doGet({ parameter: params });
        return send(res, 200, 'text/html', out.getContent().replace(/<head>/i, '<head>' + shim));
      }
      send(res, 404, 'text/plain', 'not found');
    } catch (e) { console.error(e); send(res, 500, 'text/plain', String(e.stack || e)); }
  });
}).listen(PORT, () => console.log('Breadcrumbs dev: http://localhost:' + PORT));
