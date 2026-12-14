// In-memory fake of the Apps Script services Code.gs uses. load() runs the real logic.js + Code.gs in one vm context.
// Recorders: ctx.__sent (mail), ctx.__fetched (UrlFetch), ctx.__events (calendar; allDay: true for all-day). Stubs: ctx.__gmail, ctx.__drive, ctx.__github.
const vm = require('vm'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');

function makeSheet(name) {
  const rows = []; // rows[r][c], 0-based
  const sh = {
    name, rows,
    getName: () => name,
    getLastRow: () => rows.length,
    getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
    getMaxRows: () => Math.max(rows.length, 1000),
    setName: n => { sh.name = n; return sh; },
    setFrozenRows: () => sh,
    getDataRange: () => sh.getRange(1, 1, Math.max(rows.length, 1), Math.max(sh.getLastColumn(), 1)),
    getRange(r, c, nr, nc) {
      nr = nr || 1; nc = nc || 1;
      const rng = {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
          const row = rows[r - 1 + i]; const v = row && row[c - 1 + j]; return v === undefined ? '' : v; })),
        setValues(vals) {
          if (vals.length !== nr || vals.some(v => v.length !== nc)) throw new Error('setValues: size mismatch ' + nr + 'x' + nc);
          vals.forEach((v, i) => { const ri = r - 1 + i; rows[ri] = rows[ri] || []; v.forEach((x, j) => { rows[ri][c - 1 + j] = x; }); });
          return rng;
        },
        clearContent() { for (let i = 0; i < nr; i++) { const row = rows[r - 1 + i]; if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = ''; } trim(); return rng; },
        setNumberFormat: () => rng, setFontWeight: () => rng,
      };
      return rng;
    },
    deleteRows(start, n) { rows.splice(start - 1, n); },
    insertRowsAfter: () => sh,
  };
  const trim = () => { while (rows.length && rows[rows.length - 1].every(v => v === '' || v == null)) rows.pop(); };
  return sh;
}

function makeSpreadsheet(id) {
  const sheets = [makeSheet('Sheet1')];
  return {
    sheets,
    getId: () => id,
    getSheets: () => sheets,
    getSheetByName: n => sheets.find(s => s.name === n) || null,
    insertSheet(n) { const s = makeSheet(n); sheets.push(s); return s; },
  };
}

function load(opts) {
  opts = opts || {};
  const props = Object.assign({}, opts.props || {});
  const books = {};
  // opts.now freezes the clock (new Date() and Date.now()) for code under test
  const Clock = opts.now == null ? Date : class extends Date { constructor(...a) { super(...(a.length ? a : [+opts.now])); } static now() { return +opts.now; } };
  const ctx = {
    console, JSON, Math, Date: Clock, String, Number, Object, Array, RegExp, Error, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN,
    __sent: [], __fetched: [], __events: [], __triggers: [], __gmail: [], __drive: [], __github: null, __tz: opts.tz || 'America/New_York',
  };
  const store = {
    getProperty: k => (k in props ? props[k] : null),
    setProperty: (k, v) => { props[k] = String(v); return store; },
    deleteProperty: k => { delete props[k]; return store; },
    getProperties: () => Object.assign({}, props),
    setProperties: o => { Object.keys(o).forEach(k => { props[k] = String(o[k]); }); return store; },
  };
  ctx.PropertiesService = { getScriptProperties: () => store, getUserProperties: () => store };
  ctx.SpreadsheetApp = {
    create(name) { const id = 'sheet-' + Object.keys(books).length; books[id] = makeSpreadsheet(id); return books[id]; },
    openById(id) { if (!books[id]) throw new Error('No spreadsheet ' + id); return books[id]; },
    // opts.bound: the script lives in a Sheet (the template copy); otherwise it is standalone and this returns null
    getActiveSpreadsheet: () => (opts.bound ? (books.bound = books.bound || makeSpreadsheet('bound')) : null),
  };
  ctx.LockService = { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) };
  const fmt = (d, tz, f) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'longOffset' })
      .formatToParts(d).map(p => [p.type, p.value]));
    const off = (parts.timeZoneName || 'GMT').replace('GMT', '') || '+00:00';
    return f.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day).replace('HH', parts.hour === '24' ? '00' : parts.hour)
      .replace('mm', parts.minute).replace('XXX', off === '+00:00' ? 'Z' : off).replace("'Z'", 'Z');
  };
  ctx.Utilities = {
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz, f) => fmt(d, tz, f),
    sleep() {},
  };
  ctx.Session = { getScriptTimeZone: () => ctx.__tz, getEffectiveUser: () => ({ getEmail: () => 'me@example.com' }), getActiveUser: () => ({ getEmail: () => 'me@example.com' }) };
  const builder = fn => {
    const b = { opts: {}, create() { const t = { fn, opts: b.opts, getHandlerFunction: () => fn }; ctx.__triggers.push(t); return t; } };
    ['timeBased', 'everyHours', 'everyMinutes', 'atHour', 'nearMinute', 'everyDays', 'everyWeeks', 'onWeekDay', 'inTimezone', 'after', 'at']
      .forEach(m => { b[m] = v => { b.opts[m] = v; return b; }; });
    return b;
  };
  ctx.ScriptApp = {
    getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/DEV/exec' }),
    getProjectTriggers: () => ctx.__triggers.slice(),
    deleteTrigger: t => { ctx.__triggers.splice(ctx.__triggers.indexOf(t), 1); },
    newTrigger: builder,
    WeekDay: { SUNDAY: 'SUNDAY', MONDAY: 'MONDAY', SATURDAY: 'SATURDAY' },
  };
  ctx.MailApp = { sendEmail: function () { ctx.__sent.push(Array.from(arguments)); }, getRemainingDailyQuota: () => 100 };
  ctx.UrlFetchApp = {
    fetch(url, o) {
      ctx.__fetched.push({ url, o });
      if (/api\.anthropic\.com/.test(url)) { // ctx.__anthropic: a reply body, a function(request) -> body, or null for a 500
        const body = typeof ctx.__anthropic === 'function' ? ctx.__anthropic(JSON.parse(o.payload)) : ctx.__anthropic;
        return { getResponseCode: () => (body == null ? 500 : 200), getContentText: () => JSON.stringify(body == null ? { error: 'down' } : body) };
      }
      if (/api\.github\.com/.test(url)) {
        const body = typeof ctx.__github === 'function' ? ctx.__github(url) : ctx.__github;
        return { getResponseCode: () => (body == null ? 404 : 200), getContentText: () => JSON.stringify(body == null ? {} : body) };
      }
      return { getResponseCode: () => 200, getContentText: () => 'ok' };
    },
  };
  const ev = e => ({ getTitle: () => e.title, getDescription: () => e.description || '', getStartTime: () => e.start, getEndTime: () => e.end,
    isAllDayEvent: () => !!e.allDay, setVisibility: v => { e.visibility = v; }, setTitle: t => { e.title = t; }, setDescription: d => { e.description = d; },
    deleteEvent: () => { ctx.__events.splice(ctx.__events.indexOf(e), 1); } });
  ctx.CalendarApp = {
    Visibility: { PRIVATE: 'PRIVATE', DEFAULT: 'DEFAULT' },
    getDefaultCalendar: () => ({
      getEvents: (s, e) => ctx.__events.filter(x => x.start < e && x.end > s).map(ev),
      createEvent: (title, start, end, o) => { const x = { title, start, end, description: (o || {}).description || '' }; ctx.__events.push(x); return ev(x); },
      getTimeZone: () => ctx.__tz,
    }),
  };
  // search/searchFiles honour the date window in the query (Gmail after:/before: seconds, Drive modifiedDate), newest first, like the real ones
  const between = (t, from, to) => +new Date(t) > from && +new Date(t) <= to;
  const gmailWin = q => { const a = /after:(\d+)/.exec(q), b = /before:(\d+)/.exec(q); return [a ? +a[1] * 1000 : -Infinity, b ? +b[1] * 1000 : Infinity]; };
  const driveWin = q => { const a = /modifiedDate > '([^']+)'/.exec(q), b = /modifiedDate <= '([^']+)'/.exec(q); return [a ? +new Date(a[1]) : -Infinity, b ? +new Date(b[1]) : Infinity]; };
  ctx.GmailApp = { search: (q, start, max) => ctx.__gmail.filter(t => between(t.time, ...gmailWin(q))).sort((x, y) => +new Date(y.time) - +new Date(x.time)).slice(start || 0, (start || 0) + (max || 500)).map(t => ({ getFirstMessageSubject: () => t.subject, getLastMessageDate: () => new Date(t.time), getPermalink: () => 'https://mail/' + t.subject })) };
  ctx.DriveApp = {
    getRootFolder: () => ({ getId: () => 'root' }),
    searchFiles: q => { let i = 0; const fs_ = ctx.__drive.filter(f => between(f.time, ...driveWin(q))); return { hasNext: () => i < fs_.length, next: () => { const f = fs_[i++];
      const parent = f.folder ? [{ getId: () => f.folder, getName: () => f.folderName || f.folder }] : [];
      let pi = 0; return { getId: () => f.id, getName: () => f.name, getUrl: () => 'https://drive/' + f.id, getLastUpdated: () => new Date(f.time),
        getParents: () => ({ hasNext: () => pi < parent.length, next: () => parent[pi++] }) }; } }; },
  };
  const out = text => ({ text, mime: null, setMimeType(m) { this.mime = m; return this; }, getContent() { return this.text; } });
  ctx.ContentService = { createTextOutput: t => out(t), MimeType: { JSON: 'JSON', TEXT: 'TEXT' } };
  const html = s => ({ html: s, title: '', setTitle(t) { this.title = t; return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; }, getContent() { return this.html; } });
  ctx.HtmlService = {
    createHtmlOutput: s => html(s || ''),
    createHtmlOutputFromFile: f => html(fs.readFileSync(path.join(ROOT, f + '.html'), 'utf8')),
    createTemplateFromFile: f => { const t = { evaluate() { return html(render(f, t)); } }; return t; },
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
  };
  // Minimal HtmlService templating: <?= expr ?> (escaped), <?!= expr ?> (raw). Expressions see template vars + Code.gs globals.
  function render(file, vars) {
    const src = fs.readFileSync(path.join(ROOT, file + '.html'), 'utf8');
    return src.replace(/<\?(!?)=([\s\S]*?)\?>/g, (_, raw, expr) => {
      const v = vm.runInContext('(function(){ with (__vars) { return (' + expr + '); } })()', Object.assign(ctx, { __vars: vars }));
      return raw ? String(v) : String(v).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
    });
  }
  ctx.Logger = { log: () => {} };
  vm.createContext(ctx);
  ['logic.js', 'Code.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  ctx.__props = props;
  ctx.__books = books;
  ctx.__render = render;
  return ctx;
}

// Rows of a sheet as objects (header row = keys). Handy in tests.
function rows(ctx, name) {
  const ss = ctx.SpreadsheetApp.openById(ctx.__props.SHEET_ID), sh = ss.getSheetByName(name);
  if (!sh || !sh.rows.length) return [];
  const [head, ...rest] = sh.rows;
  return rest.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
}

// A set-up instance with projects seeded from a JSON file ({projects:[...], activity:[...]}, times as "-2d" offsets or ISO).
function seeded(seedFile, opts) {
  const ctx = load(opts);
  ctx.setup();
  if (seedFile) {
    const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8')), now = opts && opts.now != null ? +opts.now : Date.now();
    const t = v => (typeof v === 'string' && /^-?\d+(\.\d+)?d$/.test(v) ? new Date(now + parseFloat(v) * 864e5).toISOString() : v);
    const fix = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'time' || k === 'lastTouched' ? t(v) : v]));
    ctx.writeProjects_((seed.projects || []).map(fix));
    ctx.appendRows_('Activity', ctx.ACT_COLS, (seed.activity || []).map(fix));
    Object.assign(ctx.__props, seed.props || {}); // e.g. LATEST, to show the update banner
  }
  return ctx;
}

module.exports = { load, rows, seeded };
