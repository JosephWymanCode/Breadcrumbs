// Breadcrumbs: Apps Script backend. Deploy as a web app and open it to set up (or run setup() once from the editor). See README.
// Script Properties: SHEET_ID, SECRET, NTFY_TOPIC, TZ, LAST_RUN, CURSOR_<source>, PRUNED, STATUS, BLOCKS_MADE, UPDATE_CHECKED, LATEST (set by the script); the rest are edited in the app's Settings (see settings_),
//   except QUIET_DAYS (e.g. Sat,Sun) and QUIET_EMAIL (yes = no emails on quiet days either), which you set by hand.
//   ENERGY is set by the app's energy toggle (today's level, resets daily).

var PROJ_COLS = ['key', 'name', 'aliases', 'state', 'lastTouched', 'leftOff', 'nextStep', 'focusDate', 'link', 'steps', 'doneDate', 'stirred', 'goal', 'skipDate', 'snoozeUntil', 'snoozedAt', 'dueDate'];
var ACT_COLS = ['time', 'source', 'key', 'detail', 'link'];
var INBOX_COLS = ['id', 'time', 'text', 'state']; // state: 'open' | 'done'
var GOAL_COLS = ['id', 'name', 'why', 'emoji', 'created'];
var TAG = '#breadcrumbs'; // marks calendar blocks we create, so they don't count as activity
var VERSION = '1.0.0'; // bump with each GitHub release (tag v1.0.0); the update banner compares the two. See docs/releasing.md.
var REPO = 'JosephWymanCode/Breadcrumbs';
var SITE = 'https://josephwymancode.github.io/Breadcrumbs/'; // homepage, privacy policy and terms (docs/ on GitHub Pages)
var SUPPORT_EMAIL = ''; // shortcut: empty sends problem reports to GitHub Issues; fill in once the support address exists
var HOURLY_BUDGET_MS = 4 * 60000; // Apps Script stops a run at 6 minutes; leave room to save

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function low_(k) { return String(prop_(k) || '').trim().toLowerCase(); } // settings typed by hand: "Off" = "off"
function sheet_(name) { return SpreadsheetApp.openById(prop_('SHEET_ID')).getSheetByName(name); }
function tz_() { return prop_('TZ') || Session.getScriptTimeZone(); } // the user's calendar zone, not appsscript.json's
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function appUrl_() { return ScriptApp.getService().getUrl() + '?k=' + prop_('SECRET'); }

function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SHEET_ID')) {
    var bound = null;
    try { bound = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) {} // a copy of the template Sheet: use that Sheet (see docs/template.md)
    var ss = bound || SpreadsheetApp.create('Breadcrumbs');
    if (!bound) { ss.getSheets()[0].setName('Projects'); ss.insertSheet('Activity'); }
    props.setProperty('SHEET_ID', ss.getId());
  }
  [['Projects', PROJ_COLS], ['Activity', ACT_COLS], ['Goals', GOAL_COLS]].forEach(function (x) { ensureCols_(x[0], x[1]); });
  if (!props.getProperty('NTFY_TOPIC')) props.setProperty('NTFY_TOPIC', 'adhd-' + Utilities.getUuid().slice(0, 13));
  try { props.setProperty('TZ', CalendarApp.getDefaultCalendar().getTimeZone()); } catch (e) { console.error('TZ: ' + e); }
  if (props.getProperty('FOCUS_TIMES') === null) props.setProperty('FOCUS_TIMES', '10:00,14:00,16:00'); // '' = the user cleared them
  if (!props.getProperty('LAST_RUN')) props.setProperty('LAST_RUN', new Date(Date.now() - 14 * DAY_MS).toISOString()); // backfill 2 weeks
  installTriggers_();
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid()); // last: a SECRET means setup finished (see firstRunSetup)
  Logger.log('Sheet: https://docs.google.com/spreadsheets/d/' + prop_('SHEET_ID'));
  Logger.log('SECRET: ' + prop_('SECRET'));
  Logger.log('ntfy topic (subscribe in the iPhone app): ' + prop_('NTFY_TOPIC'));
}

// Run from the editor if your link leaked. The old link and the PC agent stop working until they get the new SECRET.
function rotateSecret() {
  PropertiesService.getScriptProperties().setProperty('SECRET', Utilities.getUuid());
  Logger.log('New SECRET (put it in config.json in %LOCALAPPDATA%\\breadcrumbs on your PC): ' + prop_('SECRET'));
  Logger.log('New personal link: ' + appUrl_());
}

function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hourly').timeBased().everyHours(1).create();
  var s = settings_(), tz = tz_(); // the user's zone, so 7am means their 7am
  ScriptApp.newTrigger('morning').timeBased().atHour(s.morningHour).everyDays(1).inTimezone(tz).create();
  if (s.eveningHour != null) ScriptApp.newTrigger('evening').timeBased().atHour(s.eveningHour).everyDays(1).inTimezone(tz).create();
  if (s.weekly) ScriptApp.newTrigger('weekly').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(s.morningHour).inTimezone(tz).create();
}

// ---------- settings ----------
// Stored as Script Properties. A missing switch means "on".
function settings_() {
  var p = PropertiesService.getScriptProperties().getProperties(), n = function (k, d) { return p[k] ? +p[k] : d; };
  return {
    focusTimes: String(p.FOCUS_TIMES || '').split(',').map(function (t) { return t.trim(); }).filter(String),
    focusMinutes: n('FOCUS_MINUTES', 45), morningHour: n('MORNING_HOUR', 7),
    email: p.SEND_EMAIL !== 'off', push: p.SEND_PUSH !== 'off', blocks: p.MAKE_BLOCKS !== 'off',
    activeDays: n('ACTIVE_DAYS', 3), dormantDays: n('DORMANT_DAYS', 14), githubUser: p.GITHUB_USER || '',
    bodyDoubleUrl: p.BODY_DOUBLE_URL || '', aiSteps: p.AI_STEPS === 'on', // AI is opt-in: missing = off
    eveningHour: hourFrom(p.EVENING_TIME, 18), weekly: String(p.WEEKLY || '').trim().toLowerCase() !== 'off' // null hour = evening push off
  };
}

// The token and the secret are never sent back: the page already knows the secret (it's in its URL).
function getSettings(k) {
  check_(k);
  var s = settings_();
  s.hasToken = !!prop_('GITHUB_TOKEN');
  s.hasAiKey = !!prop_('ANTHROPIC_KEY');
  s.ntfyTopic = prop_('NTFY_TOPIC') || '';
  s.execUrl = ScriptApp.getService().getUrl();
  s.status = JSON.parse(prop_('STATUS') || '{}');
  s.version = VERSION; s.site = SITE;
  return s;
}

function saveSettings(k, o) {
  check_(k);
  var before = settings_(), merged = {}, x;
  for (x in before) merged[x] = before[x];
  for (x in (o || {})) merged[x] = o[x];
  var s = cleanSettings(merged), on = function (b) { return b ? 'on' : 'off'; }, props = PropertiesService.getScriptProperties();
  if (o && o.clearAiKey) s.aiSteps = false;
  if (s.aiSteps && !s.anthropicKey && !prop_('ANTHROPIC_KEY')) throw new Error('Add your Anthropic API key to turn on AI ideas.');
  props.setProperties({
    FOCUS_TIMES: s.focusTimes.join(','), FOCUS_MINUTES: String(s.focusMinutes), MORNING_HOUR: String(s.morningHour),
    SEND_EMAIL: on(s.email), SEND_PUSH: on(s.push), MAKE_BLOCKS: on(s.blocks),
    ACTIVE_DAYS: String(s.activeDays), DORMANT_DAYS: String(s.dormantDays), GITHUB_USER: s.githubUser,
    BODY_DOUBLE_URL: s.bodyDoubleUrl, AI_STEPS: on(s.aiSteps),
    EVENING_TIME: s.eveningHour == null ? 'off' : ('0' + s.eveningHour).slice(-2) + ':00', WEEKLY: on(s.weekly)
  });
  if (s.githubToken) props.setProperty('GITHUB_TOKEN', s.githubToken);
  else if (o && o.clearToken) props.deleteProperty('GITHUB_TOKEN');
  if (s.anthropicKey) props.setProperty('ANTHROPIC_KEY', s.anthropicKey);
  else if (o && o.clearAiKey) props.deleteProperty('ANTHROPIC_KEY');
  if (s.morningHour !== before.morningHour || s.eveningHour !== before.eveningHour || s.weekly !== before.weekly) installTriggers_();
  return getSettings(k);
}

// STATUS = {source: {ok, at, error}}; merged under the lock so hourly and the PC agent don't overwrite each other.
function recordStatus_(updates) {
  withLock_(function () {
    var st = JSON.parse(prop_('STATUS') || '{}');
    for (var x in updates) st[x] = updates[x];
    PropertiesService.getScriptProperties().setProperty('STATUS', JSON.stringify(st));
  });
}

function statusOf_(e) {
  return e ? { ok: false, at: new Date().toISOString(), error: String(e.message || e).slice(0, 200) } : { ok: true, at: new Date().toISOString() };
}

// ---------- storage ----------
// Columns are found by header name, so adding a field = append it to PROJ_COLS/ACT_COLS; ensureCols_ adds the header.
function ensureCols_(name, cols) {
  var ss = SpreadsheetApp.openById(prop_('SHEET_ID')), sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var head = headers_(sh), missing = cols.filter(function (c) { return head.indexOf(c) < 0; });
  if (missing.length) sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]);
  var width = head.length + missing.length;
  sh.getRange(1, 1, sh.getMaxRows(), width).setNumberFormat('@'); // keep ISO times and dates as plain text
  sh.getRange(1, 1, 1, width).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

function headers_(sh) {
  if (!sh.getLastColumn()) return [];
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).filter(String);
}

function readRows_(name, cols) {
  var sh = sheet_(name);
  if (!sh) return []; // a sheet a newer version adds appears on first write
  var v = sh.getDataRange().getValues(), head = v.shift() || [];
  var idx = cols.map(function (c) { return head.indexOf(c); });
  return v.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var o = {};
    cols.forEach(function (c, i) { o[c] = idx[i] < 0 || r[idx[i]] === undefined ? '' : fromCell(String(r[idx[i]])); });
    return o;
  });
}

// Every write goes through here, so text that looks like a formula is stored as text (see toCell/fromCell).
function toRow_(head, o) { return head.map(function (c) { return o[c] == null ? '' : toCell(o[c]); }); }

// Sheet + its headers, adding any column a newer version introduced (so upgrades never drop a field on write).
function sheetWith_(name, cols) {
  var sh = sheet_(name), head = sh ? headers_(sh) : [];
  if (!sh || cols.some(function (c) { return head.indexOf(c) < 0; })) { sh = ensureCols_(name, cols); head = headers_(sh); }
  return { sh: sh, head: head };
}

function writeRows_(name, cols, objs) {
  var s = sheetWith_(name, cols), sh = s.sh, head = s.head;
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, head.length).clearContent();
  if (objs.length) sh.getRange(2, 1, objs.length, head.length).setValues(objs.map(function (o) { return toRow_(head, o); }));
}

function appendRows_(name, cols, objs) {
  if (!objs.length) return;
  var s = sheetWith_(name, cols), grow = s.sh.getLastRow() + objs.length - s.sh.getMaxRows();
  if (grow > 0) s.sh.insertRowsAfter(s.sh.getMaxRows(), grow); // getRange can't reach past the sheet's last row
  s.sh.getRange(s.sh.getLastRow() + 1, 1, objs.length, s.head.length).setValues(objs.map(function (o) { return toRow_(s.head, o); }));
}

function writeProjects_(projects) { writeRows_('Projects', PROJ_COLS, projects); }

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function ingest_(acts) {
  if (!acts.length) return 0;
  return withLock_(function () {
    var projects = readRows_('Projects', PROJ_COLS), rows = [];
    acts = newActs(acts, readRows_('Activity', ACT_COLS)); // overlapping runs and GitHub's re-read window must not log anything twice
    acts.sort(function (a, b) { return +new Date(a.time) - +new Date(b.time); }).forEach(function (a) {
      var p = applyActivity(projects, a);
      if (p) rows.push({ time: new Date(a.time).toISOString(), source: a.source, key: p.key, detail: a.detail || '', link: a.link || '' });
    });
    appendRows_('Activity', ACT_COLS, rows);
    writeProjects_(projects);
    return rows.length;
  });
}

// Moves Activity rows older than KEEP_ACTIVITY_DAYS to an Archive sheet, so the sheet stays fast.
function prune_() {
  withLock_(function () {
    var acts = readRows_('Activity', ACT_COLS), n = oldPrefix(acts, new Date(), KEEP_ACTIVITY_DAYS);
    if (!n) return;
    appendRows_('Archive', ACT_COLS, acts.slice(0, n)); // copy first, then delete: a run killed in between only leaves duplicates
    sheet_('Activity').deleteRows(2, n);
  });
}

// ---------- collectors ----------
// Each source keeps its own cursor (CURSOR_<name>) that only moves once that source worked and its rows were saved,
// so a broken or skipped source re-reads its window next hour. LAST_RUN is the oldest cursor.
function hourly() {
  var start = Date.now(), now = new Date(), props = PropertiesService.getScriptProperties(), acts = [], done = [], status = {};
  var sources = { github: github_, drive: drive_, gmail: gmail_, calendar: calendar_ }, prev = JSON.parse(prop_('STATUS') || '{}');
  var cursor = function (name) { return props.getProperty('CURSOR_' + name) || prop_('LAST_RUN'); };
  Object.keys(sources).forEach(function (name) {
    if (Date.now() - start > HOURLY_BUDGET_MS) return; // out of time: this source tries again next hour
    try {
      var got = sources[name](new Date(cursor(name)), now); // an array, or {acts, until} when a busy hour was read only up to `until`
      acts = acts.concat(got.acts || got);
      done.push({ name: name, until: got.until || now });
      status[name] = statusOf_();
    } catch (e) { // one broken source must not stop the rest
      console.error(name + ': ' + e);
      status[name] = statusOf_(e);
      status[name].fails = ((prev[name] || {}).fails || 0) + 1; // runs in a row; a success resets it
      var mail = sourceAlert(name, status[name].fails, status[name].error);
      try { if (mail) MailApp.sendEmail(Session.getEffectiveUser().getEmail(), mail.subject, mail.text); } catch (x) { console.error('alert mail: ' + x); }
    }
  });
  recordStatus_(status);
  ingest_(acts);
  done.forEach(function (d) { props.setProperty('CURSOR_' + d.name, d.until.toISOString()); });
  props.setProperty('LAST_RUN', new Date(Math.min.apply(null, Object.keys(sources).map(function (name) { return +new Date(cursor(name)); }))).toISOString());
  if (prop_('PRUNED') !== today_() && Date.now() - start < HOURLY_BUDGET_MS) {
    try { prune_(); props.setProperty('PRUNED', today_()); } catch (e) { console.error('prune: ' + e); } // never block the morning digest
  }
  try { syncBlocks_(); } catch (e) { console.error('blocks: ' + e); } // same: a calendar hiccup never stops the digest
  if (prop_('UPDATE_CHECKED') !== today_()) {
    try { checkUpdate_(); props.setProperty('UPDATE_CHECKED', today_()); } catch (e) { console.error('update check: ' + e); } // retried next hour
  }
}

// Once a day: the newest GitHub release, kept as LATEST = {tag, url}. Asks anonymously and sends nothing about the user.
function checkUpdate_() {
  var r = UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { muteHttpExceptions: true, headers: { Accept: 'application/vnd.github+json' } });
  if (r.getResponseCode() === 404) return; // no release yet
  if (r.getResponseCode() !== 200) throw new Error('GitHub ' + r.getResponseCode());
  var j = JSON.parse(r.getContentText());
  if (typeof j.tag_name !== 'string' || !/^https:\/\/github\.com\//.test(String(j.html_url))) return; // the page only ever links to GitHub
  PropertiesService.getScriptProperties().setProperty('LATEST', JSON.stringify({ tag: j.tag_name, url: j.html_url }));
}

function latest_() { try { return JSON.parse(prop_('LATEST') || 'null'); } catch (e) { return null; } }

function gh_(path) {
  var res = UrlFetchApp.fetch('https://api.github.com' + path, {
    headers: { Authorization: 'Bearer ' + prop_('GITHUB_TOKEN'), Accept: 'application/vnd.github+json' },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('GitHub ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText());
}

// GitHub's events feed can lag by hours, so each run re-reads a window before the cursor; ingest_ drops the repeats.
var GH_OVERLAP_MS = 6 * 3600000;
function github_(since) {
  var user = prop_('GITHUB_USER');
  if (!user || !prop_('GITHUB_TOKEN')) return [];
  var prTitles = {}; // the events feed no longer carries PR titles (GitHub trimmed its payloads, Oct 2025): one lookup per PR per run
  var prTitle = function (repo, n) {
    var k = repo + '#' + n;
    if (!(k in prTitles)) { try { prTitles[k] = gh_('/repos/' + repo + '/pulls/' + n).title || ''; } catch (x) { prTitles[k] = ''; } }
    return prTitles[k];
  };
  return gh_('/users/' + user + '/events?per_page=100').filter(function (e) {
    return +new Date(e.created_at) > +since - GH_OVERLAP_MS;
  }).map(function (e) {
    var repo = e.repo.name.split('/')[1], pl = e.payload || {}, detail = e.type.replace('Event', '');
    if (e.type === 'PushEvent') {
      var c = (pl.commits || []).slice(-1)[0];
      var msg = c ? c.message : pl.head ? (function () { try { return gh_('/repos/' + e.repo.name + '/commits/' + pl.head).commit.message; } catch (x) { return ''; } })() : '';
      detail = msg ? 'commit: ' + msg.split('\n')[0] : 'pushed to ' + String(pl.ref || '').replace('refs/heads/', '');
    } else if (pl.pull_request) {
      var n = pl.number || pl.pull_request.number;
      var title = pl.pull_request.title || (n ? prTitle(e.repo.name, n) : '');
      detail = title ? 'PR: ' + title : n ? 'PR #' + n : 'PR';
    }
    else if (pl.issue) detail = 'issue: ' + pl.issue.title;
    return { time: e.created_at, source: 'github', key: 'gh:' + repo.toLowerCase(), name: repo, detail: detail, link: 'https://github.com/' + e.repo.name };
  });
}

// A busy hour can hold more than a run can take. Then read a shorter window [since, until] and let the cursor stop at `until`,
// so the rest comes next hour instead of being skipped. read(from, to) returns up to max + 1 items.
function windowed_(since, now, max, read) {
  var to = now, items;
  for (var i = 0; i < 10; i++) {
    items = read(since, to);
    if (items.length <= max) return { acts: items, until: to };
    if (+to - +since < 2 * 60000) break; // a single busy minute: keep what fits
    to = new Date(Math.floor((+since + +to) / 2));
  }
  return { acts: items.slice(0, max), until: to };
}

function drive_(since, now) {
  return windowed_(since, now, 200, function (from, to) { return driveRead_(from, to, 201); });
}

function driveRead_(since, until, max) {
  var rootId = DriveApp.getRootFolder().getId(), out = [];
  var it = DriveApp.searchFiles("modifiedDate > '" + since.toISOString() + "' and modifiedDate <= '" + until.toISOString() + "' and 'me' in owners and trashed = false");
  while (it.hasNext() && out.length < max) {
    var f = it.next();
    if (f.getId() === prop_('SHEET_ID')) continue;
    var parents = f.getParents(), folder = parents.hasNext() ? parents.next() : null;
    var inRoot = !folder || folder.getId() === rootId; // a loose file in My Drive is its own project
    out.push({
      time: f.getLastUpdated().toISOString(), source: 'drive',
      key: 'drive:' + (inRoot ? f.getId() : folder.getId()),
      name: inRoot ? f.getName() : folder.getName(),
      detail: 'edited ' + f.getName(), link: f.getUrl()
    });
  }
  return out;
}

function gmail_(since, now) {
  return windowed_(since, now, 50, function (from, to) {
    return GmailApp.search('in:sent after:' + Math.floor(+from / 1000) + ' before:' + Math.ceil(+to / 1000), 0, 51).map(gmailAct_);
  });
}

function gmailAct_(t) {
  var subj = t.getFirstMessageSubject();
  return { time: t.getLastMessageDate().toISOString(), source: 'gmail', text: subj, detail: 'email: ' + subj, link: t.getPermalink() };
}

function calendar_(since, now) {
  return CalendarApp.getDefaultCalendar().getEvents(since, now).filter(function (ev) { // only events that ended this window: once each
    return +ev.getEndTime() > +since && +ev.getEndTime() <= +now && ev.getDescription().indexOf(TAG) < 0;
  }).map(function (ev) {
    return { time: ev.getEndTime().toISOString(), source: 'calendar', text: ev.getTitle() + ' ' + ev.getDescription(), detail: 'meeting: ' + ev.getTitle(), link: '' };
  });
}

// Windows agent: POST {secret, items:[{name, file, time}]} -> {ok:true, n, skipped} or {ok:false, error}
function doPost(e) {
  var body, n;
  try { body = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'bad json' }); }
  if (!body || !prop_('SECRET') || body.secret !== prop_('SECRET')) return json_({ ok: false, error: 'forbidden' });
  var c = cleanPcItems(body.items, new Date());
  if (c.error) return json_({ ok: false, error: c.error });
  try { n = ingest_(c.acts); } catch (err) { recordStatus_({ pc: statusOf_(err) }); throw err; }
  recordStatus_({ pc: statusOf_() });
  return json_({ ok: true, n: n, skipped: c.skipped });
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ---------- web app ----------
// shortcut: the secret in the URL is the only lock on the page (needed because the PC agent posts anonymously); move to real auth for multi-user.
function doGet(e) {
  if (!prop_('SECRET')) return HtmlService.createHtmlOutputFromFile('Setup').setTitle('Set up Breadcrumbs').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  var k = (e.parameter || {}).k;
  // A push tap lands here without k (pushes never carry the secret): point to the Home Screen link. Shows no data.
  if (!k) return HtmlService.createHtmlOutput('<meta name="color-scheme" content="light dark"><p style="font:18px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;margin:40px 20px;text-align:center">Open Breadcrumbs from your Home Screen icon or your personal link.</p>')
    .setTitle('Breadcrumbs').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  if (k !== prop_('SECRET')) return HtmlService.createHtmlOutput('Not found');
  var t = HtmlService.createTemplateFromFile('Index');
  t.k = prop_('SECRET');
  t.plan = e.parameter.plan === 'tomorrow' ? 'tomorrow' : ''; // evening push opens the "Tomorrow, start with" card
  return t.evaluate().setTitle('Breadcrumbs').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// The one page call without k: the first visitor of a brand-new deployment is the owner, because only the owner knows the URL at that point.
function firstRunSetup() {
  return withLock_(function () {
    if (prop_('SECRET')) throw new Error('already set up'); // a half-finished setup (no SECRET yet) can be retried
    setup();
    return { link: appUrl_(), topic: prop_('NTFY_TOPIC') };
  });
}

function check_(k) { if (k !== prop_('SECRET')) throw new Error('forbidden'); }

function getState(k) {
  check_(k);
  var since = Date.now() - 2 * DAY_MS;
  var acts = readRows_('Activity', ACT_COLS).filter(function (a) { return +new Date(a.time) > since; });
  var s = settings_();
  configure(s);
  var day = today_(), e = {};
  try { e = JSON.parse(prop_('ENERGY') || '{}') || {}; } catch (x) {}
  var v = buildView(readRows_('Projects', PROJ_COLS), acts, new Date(), day, readRows_('Inbox', INBOX_COLS), readRows_('Goals', GOAL_COLS),
    { energy: e.date === day ? e.level : 'normal', hour: +Utilities.formatDate(new Date(), tz_(), 'H') });
  v.bodyDoubleUrl = s.bodyDoubleUrl;
  var up = latest_();
  v.update = up && isNewer(up.tag, VERSION) ? { version: VERSION, tag: up.tag, url: up.url } : null;
  // After the evening push hour, offer "Tomorrow, start with" on Today until something is pinned ahead (the push link can't carry ?plan=).
  v.planDue = s.eveningHour != null && +Utilities.formatDate(new Date(), tz_(), 'HH') >= s.eveningHour &&
    !v.projects.some(function (p) { return p.focusDate > day; });
  return v;
}

// "Report a problem": the page shows this text before anything is sent, and the person sends it themselves.
function getDiagnostics(k) {
  check_(k);
  var up = latest_();
  return {
    text: diagnosticText({ version: VERSION, latest: up && up.tag, tz: tz_(), lastRun: prop_('LAST_RUN'), settings: settings_(),
      hasToken: !!prop_('GITHUB_TOKEN'), status: JSON.parse(prop_('STATUS') || '{}') }),
    email: SUPPORT_EMAIL, issues: 'https://github.com/' + REPO + '/issues/new', site: SITE
  };
}

// Focus timer: a finished session counts as activity, so it shows in Done and keeps the project warm.
function logSession(k, key, minutes) {
  check_(k);
  var n = sessionMinutes(minutes);
  if (n && findByKey(readRows_('Projects', PROJ_COLS), key)) // never create a project from the page
    ingest_([{ time: new Date().toISOString(), source: 'timer', key: key, detail: 'focused ' + n + ' min', link: '' }]);
  return getState(k);
}

// Today's energy ('low' | 'normal'); it resets to normal tomorrow.
function setEnergy(k, level) {
  check_(k);
  PropertiesService.getScriptProperties().setProperty('ENERGY', JSON.stringify({ date: today_(), level: level === 'low' ? 'low' : 'normal' }));
  return getState(k);
}

// add: arg = name or {name, why, emoji}. rename/why/emoji: arg = new value. delete: also unlinks its projects.
function goalAct(k, action, id, arg) {
  check_(k);
  withLock_(function () {
    var goals = readRows_('Goals', GOAL_COLS), g = goals.filter(function (x) { return x.id === id; })[0];
    var o = arg && typeof arg === 'object' ? arg : { name: arg }, s = String(o.name == null ? '' : o.name).trim();
    if (action === 'add') {
      var name = String(o.name || '').trim().slice(0, 60);
      if (name) appendRows_('Goals', GOAL_COLS, [{ id: 'g' + Utilities.getUuid().slice(0, 7) /* never all digits, which the Sheet would turn into a number */, name: name, why: String(o.why || '').trim().slice(0, 200),
        emoji: goalEmoji(o.emoji), created: new Date().toISOString() }]);
      return;
    }
    if (!g) return;
    if (action === 'rename' && s) g.name = s.slice(0, 60);
    if (action === 'why') g.why = s.slice(0, 200);
    if (action === 'emoji') g.emoji = goalEmoji(s);
    if (action === 'delete') {
      goals.splice(goals.indexOf(g), 1);
      var projects = readRows_('Projects', PROJ_COLS);
      projects.forEach(function (p) { if (p.goal === id) p.goal = ''; });
      writeProjects_(projects);
    }
    writeRows_('Goals', GOAL_COLS, goals);
  });
  return getState(k);
}

function act(k, action, key, arg) {
  check_(k);
  withLock_(function () {
    var projects = readRows_('Projects', PROJ_COLS), p = findByKey(projects, key);
    if (!p) return;
    if (action === 'keep' || action === 'revive') p.state = 'kept';
    if (action === 'ignore') p.state = 'ignored';
    if (action === 'park') p.state = 'parked';
    if (action === 'revive' || action === 'focus') { p.focusDate = p.focusDate === today_() && action === 'focus' ? '' : today_(); p.snoozeUntil = ''; p.skipDate = ''; }
    var open = p.state !== 'done'; // finished projects are never in focus, so there is nothing to set aside
    if (action === 'skip' && open) { p.skipDate = today_(); if (p.focusDate === today_()) p.focusDate = ''; }
    if (action === 'snooze' && open) { var n = parseInt(arg, 10); n = isNaN(n) ? 7 : Math.min(Math.max(n, 1), 365); p.snoozeUntil = addDays(today_(), n); p.snoozedAt = new Date().toISOString(); if (p.focusDate === today_()) p.focusDate = ''; }
    if (action === 'unsnooze') p.snoozeUntil = '';
    if (action === 'due') p.dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(arg)) ? String(arg) : ''; // '' clears it
    if (action === 'note' || String(action).indexOf('step-') === 0) {
      var now = new Date(), done = stepAction(p, action, arg, now);
      if (done) { // a ticked step is a win: touch the project and log it like any other activity
        var a = { time: now.toISOString(), source: 'step', key: p.key, detail: 'done: ' + done, link: '' };
        applyActivity(projects, a);
        appendRows_('Activity', ACT_COLS, [a]);
      }
    }
    if (action === 'rename' && arg) p.name = String(arg).slice(0, 80);
    if (action === 'merge') mergeInto(projects, key, arg);
    if (action === 'goal' && (!arg || readRows_('Goals', GOAL_COLS).some(function (g) { return g.id === arg; }))) p.goal = arg ? String(arg) : '';
    if (action === 'finish') { p.state = 'done'; p.doneDate = today_(); p.stirred = ''; }
    if (action === 'reopen') { p.state = 'kept'; p.doneDate = ''; p.stirred = ''; }
    if (action === 'settle') p.stirred = '';
    writeProjects_(projects);
  });
  return getState(k);
}

// Undo: put back client snapshots of up to 5 project rows. Overwrites by exact key, or re-inserts a row (merge removed it).
function restore(k, rows) {
  check_(k);
  if (!Array.isArray(rows) || !rows.length || rows.length > 5) throw new Error('bad restore');
  var clean = rows.map(function (r) {
    if (!r || typeof r !== 'object' || !/^[a-z]+:.+$/.test(String(r.key))) throw new Error('bad restore');
    var o = {};
    PROJ_COLS.forEach(function (c) { // only known columns; steps may arrive parsed, the sheet stores JSON
      if (c in r) o[c] = r[c] == null ? '' : (typeof r[c] === 'object' ? JSON.stringify(r[c]) : String(r[c])).slice(0, 4000);
    });
    return o;
  });
  withLock_(function () {
    var projects = readRows_('Projects', PROJ_COLS);
    clean.forEach(function (o) {
      var p = projects.filter(function (x) { return x.key === o.key; })[0]; // exact key: after a merge the old key is only an alias
      if (!p) { p = {}; PROJ_COLS.forEach(function (c) { p[c] = ''; }); projects.push(p); }
      for (var c in o) p[c] = o[c];
    });
    writeProjects_(projects);
  });
  return getState(k);
}

// Evening card: pin a project for tomorrow, optionally with its tiny first step.
function planTomorrow(k, key, step) {
  check_(k);
  withLock_(function () {
    var projects = readRows_('Projects', PROJ_COLS), p = findByKey(projects, key);
    if (!p || p.state === 'ignored' || p.state === 'done') return;
    p.state = 'kept'; // picking a parked or new project brings it back
    p.focusDate = planDay(prop_('QUIET_DAYS'), today_());
    p.snoozeUntil = ''; p.skipDate = ''; // a pin wakes it, like Pin for today
    if (step) planStep(p, String(step).slice(0, 200), new Date());
    writeProjects_(projects);
  });
  return getState(k);
}

// A project's last 10 activity rows, newest first. Reads the whole Activity sheet (getState only loads 2 days).
function getTrail(k, key) {
  check_(k);
  var p = findByKey(readRows_('Projects', PROJ_COLS), key);
  return p ? trailFor(p, readRows_('Activity', ACT_COLS), 10) : [];
}

// "Help me start": 3 to 5 tiny first steps for a project, for the page to offer. Nothing is saved until the user picks one.
// With AI on (Settings) and a key, Claude suggests them from the name and recent trail; otherwise, or if that fails, built-in ideas.
function suggestSteps(k, key) {
  check_(k);
  var p = findByKey(readRows_('Projects', PROJ_COLS), key);
  if (!p) return { steps: [], ai: false };
  if (settings_().aiSteps && prop_('ANTHROPIC_KEY')) {
    try {
      var got = aiSteps_(p, trailFor(p, readRows_('Activity', ACT_COLS), 10));
      if (got) return { steps: got, ai: true };
    } catch (e) { console.error('aiSteps: ' + e); }
    return { steps: starterSteps(p), ai: false, note: 'The AI didn\'t answer, so here are some simple ideas.' };
  }
  return { steps: starterSteps(p), ai: false };
}

// shortcut: one request per tap, no caching; fine at a few taps a day.
function aiSteps_(p, trail) {
  var open = stepsOf(p).filter(function (s) { return !s.done; }).map(function (s) { return s.text; });
  var facts = 'Project: ' + p.name + '\nWhere they left off: ' + (p.leftOff || 'unknown') +
    '\nRecent activity, newest first:\n' + (trail.map(function (a) { return '- ' + a.detail; }).join('\n') || '- none') +
    (open.length ? '\nSteps already on the list:\n- ' + open.join('\n- ') : '');
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': prop_('ANTHROPIC_KEY'), 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    payload: JSON.stringify({
      model: 'claude-opus-5-5', max_tokens: 2000, fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: {
        type: 'object', additionalProperties: false, required: ['steps'],
        properties: { steps: { type: 'array', items: { type: 'string' } } } } } },
      system: 'You help someone with ADHD get started on a project. Suggest 3 to 5 next steps they could each do in about 5 minutes. ' +
        'Each step is one short, concrete action starting with a verb, under 12 words, picking up from where they left off. ' +
        'No steps that repeat ones already on their list. Warm and plain; never mention deadlines, being behind, or guilt.',
      messages: [{ role: 'user', content: facts }]
    })
  });
  if (res.getResponseCode() !== 200) throw new Error('Anthropic ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  var body = JSON.parse(res.getContentText()), text = (body.content || []).filter(function (b) { return b.type === 'text'; })[0];
  return body.stop_reason === 'end_turn' && text ? cleanSuggestions(JSON.parse(text.text)) : null;
}

// Quick capture: a thought goes to the Inbox sheet in one step.
function capture(k, text) {
  check_(k);
  text = String(text == null ? '' : text).trim().slice(0, 300);
  if (text) withLock_(function () { appendRows_('Inbox', INBOX_COLS, [{ id: Utilities.getUuid(), time: new Date().toISOString(), text: text, state: 'open' }]); });
  return getState(k);
}

// shortcut: done thoughts stay in the sheet and each action rewrites it; prune done rows if it ever gets slow.
function inboxAct(k, id, action, arg) {
  check_(k);
  withLock_(function () {
    var items = readRows_('Inbox', INBOX_COLS), item = items.filter(function (i) { return i.id === id; })[0];
    var projects = readRows_('Projects', PROJ_COLS);
    if (!applyInbox(projects, item, action, arg, new Date())) return;
    writeProjects_(projects);
    writeRows_('Inbox', INBOX_COLS, items);
  });
  return getState(k);
}

function addProject(k, name) {
  check_(k);
  withLock_(function () {
    var projects = readRows_('Projects', PROJ_COLS);
    if (addManual(projects, name, new Date())) writeProjects_(projects);
  });
  return getState(k);
}

// ---------- nudges ----------
// ntfy topics are public to anyone who knows the name, so the tap opens the plain /exec URL, never the ?k= link.
function push_(text, tags) {
  var topic = prop_('NTFY_TOPIC');
  if (topic) UrlFetchApp.fetch('https://ntfy.sh/' + topic, {
    method: 'post', payload: text, muteHttpExceptions: true,
    headers: { Title: 'Breadcrumbs', Click: ScriptApp.getService().getUrl(), Tags: tags }
  });
}

function morning() {
  hourly(); // fresh data first
  var s = settings_(), v = getState(prop_('SECRET')), d = digestText(v, appUrl_());
  var quiet = isQuietDay(prop_('QUIET_DAYS'), today_());
  if (s.email && (!quiet || low_('QUIET_EMAIL') !== 'yes')) MailApp.sendEmail(Session.getEffectiveUser().getEmail(), d.subject, d.text);
  if (quiet) return; // quiet day: no push, no calendar blocks

  if (s.push) push_(d.push, 'dart'); // calendar blocks: hourly() above ran syncBlocks_
}

// ---------- calendar sync ----------
// Keeps today's focus blocks in step with the plan, every hour from the morning hour on (see planBlocks).
// Our blocks end with "#breadcrumbs <key>"; BLOCKS_MADE = {day, keys} remembers which projects got one today.
function syncBlocks_() {
  var s = settings_(), day = today_(), tz = tz_(), now = new Date(), props = PropertiesService.getScriptProperties();
  if (!s.blocks || isQuietDay(prop_('QUIET_DAYS'), day) || +Utilities.formatDate(now, tz, 'HH') < s.morningHour) return;
  var off = Utilities.formatDate(now, tz, 'XXX'), at = function (hm) { return new Date(day + 'T' + hm + ':00' + off); };
  var v = getState(prop_('SECRET')), url = appUrl_(), cal = CalendarApp.getDefaultCalendar(), tagged = new RegExp(TAG + ' (\\S+)\\s*$');
  var want = v.focus.slice(0, s.focusTimes.length).map(function (p, i) {
    var b = blockText(p, url, TAG); b.key = p.key; b.at = at(s.focusTimes[i]); return b;
  });
  withLock_(function () { // morning and hourly can run at once: never make a block twice
    var ours = [], busy = [], m = JSON.parse(prop_('BLOCKS_MADE') || '{}'), made = m.day === day ? m.keys : [];
    cal.getEvents(at('00:00'), new Date(+at('00:00') + DAY_MS)).forEach(function (ev) {
      if (ev.isAllDayEvent()) return; // birthdays and holidays don't fill the day
      var k = tagged.exec(ev.getDescription()); // an older untagged block is just busy time
      (k ? ours : busy).push({ key: k && k[1], start: ev.getStartTime(), end: ev.getEndTime(), title: ev.getTitle(), description: ev.getDescription(), ev: ev });
    });
    ours.forEach(function (o) { if (made.indexOf(o.key) < 0) made.push(o.key); });
    var plan = planBlocks(want, ours, busy, made, now, s.focusMinutes, at('21:00'));
    plan.remove.forEach(function (o) { o.ev.deleteEvent(); made.splice(made.indexOf(o.key), 1); }); // pinned again later = a new block
    plan.update.forEach(function (u) { u.ev.setTitle(u.title); u.ev.setDescription(u.description); });
    plan.create.forEach(function (b) { // private: the description holds the personal link, and work calendars often show details to coworkers
      cal.createEvent(b.title, b.start, b.end, { description: b.description }).setVisibility(CalendarApp.Visibility.PRIVATE); made.push(b.key);
    });
    props.setProperty('BLOCKS_MADE', JSON.stringify({ day: day, keys: made }));
  });
}

function evening() {
  var day = today_(), tz = tz_();
  if (!settings_().push || isQuietDay(prop_('QUIET_DAYS'), day)) return;
  hourly(); // fresh data first
  var acts = readRows_('Activity', ACT_COLS).filter(function (a) { // "today" = this calendar day, not the last 24h
    return +new Date(a.time) > Date.now() - DAY_MS && Utilities.formatDate(new Date(a.time), tz, 'yyyy-MM-dd') === day;
  });
  configure(settings_());
  var v = buildView(readRows_('Projects', PROJ_COLS), acts, new Date(), day);
  push_(eveningText(v), 'crescent_moon');
}

function weekly() {
  if (!settings_().weekly) return;
  if (isQuietDay(prop_('QUIET_DAYS'), today_()) && low_('QUIET_EMAIL') === 'yes') return;
  hourly(); // fresh data first
  var since = Date.now() - 8 * DAY_MS; // the week plus a day of slack; getState reads only 2
  var acts = readRows_('Activity', ACT_COLS).filter(function (a) { return +new Date(a.time) > since; });
  configure(settings_());
  var w = weeklyText(readRows_('Projects', PROJ_COLS), acts, new Date(), today_());
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), w.subject, w.text + '\n\n' + appUrl_());
}
