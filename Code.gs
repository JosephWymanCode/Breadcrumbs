// Breadcrumbs: Apps Script backend. Run setup() once, then deploy as a web app (see README).
// Script Properties: SHEET_ID, SECRET, NTFY_TOPIC, TZ, LAST_RUN, CURSOR_<source>, PRUNED, STATUS (set by the script); the rest are edited in the app's Settings (see settings_).

var PROJ_COLS = ['key', 'name', 'aliases', 'state', 'lastTouched', 'leftOff', 'nextStep', 'focusDate', 'link'];
var ACT_COLS = ['time', 'source', 'key', 'detail', 'link'];
var TAG = '#breadcrumbs'; // marks calendar blocks we create, so they don't count as activity
var HOURLY_BUDGET_MS = 4 * 60000; // Apps Script stops a run at 6 minutes; leave room to save

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function sheet_(name) { return SpreadsheetApp.openById(prop_('SHEET_ID')).getSheetByName(name); }
function tz_() { return prop_('TZ') || Session.getScriptTimeZone(); } // the user's calendar zone, not appsscript.json's
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function appUrl_() { return ScriptApp.getService().getUrl() + '?k=' + prop_('SECRET'); }

function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SHEET_ID')) {
    var ss = SpreadsheetApp.create('Breadcrumbs');
    ss.getSheets()[0].setName('Projects');
    ss.insertSheet('Activity');
    props.setProperty('SHEET_ID', ss.getId());
  }
  [['Projects', PROJ_COLS], ['Activity', ACT_COLS]].forEach(function (x) { ensureCols_(x[0], x[1]); });
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid());
  if (!props.getProperty('NTFY_TOPIC')) props.setProperty('NTFY_TOPIC', 'adhd-' + Utilities.getUuid().slice(0, 13));
  try { props.setProperty('TZ', CalendarApp.getDefaultCalendar().getTimeZone()); } catch (e) { console.error('TZ: ' + e); }
  if (props.getProperty('FOCUS_TIMES') === null) props.setProperty('FOCUS_TIMES', '10:00,14:00,16:00'); // '' = the user cleared them
  if (!props.getProperty('LAST_RUN')) props.setProperty('LAST_RUN', new Date(Date.now() - 14 * DAY_MS).toISOString()); // backfill 2 weeks
  installTriggers_();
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
  ScriptApp.newTrigger('morning').timeBased().atHour(settings_().morningHour).everyDays(1).inTimezone(tz_()).create();
}

// ---------- settings ----------
// Stored as Script Properties. A missing switch means "on".
function settings_() {
  var p = PropertiesService.getScriptProperties().getProperties(), n = function (k, d) { return p[k] ? +p[k] : d; };
  return {
    focusTimes: String(p.FOCUS_TIMES || '').split(',').map(function (t) { return t.trim(); }).filter(String),
    focusMinutes: n('FOCUS_MINUTES', 45), morningHour: n('MORNING_HOUR', 7),
    email: p.SEND_EMAIL !== 'off', push: p.SEND_PUSH !== 'off', blocks: p.MAKE_BLOCKS !== 'off',
    activeDays: n('ACTIVE_DAYS', 3), dormantDays: n('DORMANT_DAYS', 14), githubUser: p.GITHUB_USER || ''
  };
}

// The token and the secret are never sent back: the page already knows the secret (it's in its URL).
function getSettings(k) {
  check_(k);
  var s = settings_();
  s.hasToken = !!prop_('GITHUB_TOKEN');
  s.ntfyTopic = prop_('NTFY_TOPIC') || '';
  s.execUrl = ScriptApp.getService().getUrl();
  s.status = JSON.parse(prop_('STATUS') || '{}');
  return s;
}

function saveSettings(k, o) {
  check_(k);
  var before = settings_(), merged = {}, x;
  for (x in before) merged[x] = before[x];
  for (x in (o || {})) merged[x] = o[x];
  var s = cleanSettings(merged), on = function (b) { return b ? 'on' : 'off'; }, props = PropertiesService.getScriptProperties();
  props.setProperties({
    FOCUS_TIMES: s.focusTimes.join(','), FOCUS_MINUTES: String(s.focusMinutes), MORNING_HOUR: String(s.morningHour),
    SEND_EMAIL: on(s.email), SEND_PUSH: on(s.push), MAKE_BLOCKS: on(s.blocks),
    ACTIVE_DAYS: String(s.activeDays), DORMANT_DAYS: String(s.dormantDays), GITHUB_USER: s.githubUser
  });
  if (s.githubToken) props.setProperty('GITHUB_TOKEN', s.githubToken);
  else if (o && o.clearToken) props.deleteProperty('GITHUB_TOKEN');
  if (s.morningHour !== before.morningHour) installTriggers_();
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
      acts = acts.concat(sources[name](new Date(cursor(name)), now));
      done.push(name);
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
  done.forEach(function (name) { props.setProperty('CURSOR_' + name, now.toISOString()); });
  props.setProperty('LAST_RUN', new Date(Math.min.apply(null, Object.keys(sources).map(function (name) { return +new Date(cursor(name)); }))).toISOString());
  if (prop_('PRUNED') !== today_() && Date.now() - start < HOURLY_BUDGET_MS) {
    try { prune_(); props.setProperty('PRUNED', today_()); } catch (e) { console.error('prune: ' + e); } // never block the morning digest
  }
}

function gh_(path) {
  var res = UrlFetchApp.fetch('https://api.github.com' + path, {
    headers: { Authorization: 'Bearer ' + prop_('GITHUB_TOKEN'), Accept: 'application/vnd.github+json' },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('GitHub ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText());
}

function github_(since) {
  var user = prop_('GITHUB_USER');
  if (!user || !prop_('GITHUB_TOKEN')) return [];
  return gh_('/users/' + user + '/events?per_page=100').filter(function (e) {
    return new Date(e.created_at) > since;
  }).map(function (e) {
    var repo = e.repo.name.split('/')[1], pl = e.payload || {}, detail = e.type.replace('Event', '');
    if (e.type === 'PushEvent') {
      var c = (pl.commits || []).slice(-1)[0];
      var msg = c ? c.message : pl.head ? (function () { try { return gh_('/repos/' + e.repo.name + '/commits/' + pl.head).commit.message; } catch (x) { return ''; } })() : '';
      detail = msg ? 'commit: ' + msg.split('\n')[0] : 'pushed to ' + String(pl.ref || '').replace('refs/heads/', '');
    } else if (pl.pull_request) detail = 'PR: ' + pl.pull_request.title;
    else if (pl.issue) detail = 'issue: ' + pl.issue.title;
    return { time: e.created_at, source: 'github', key: 'gh:' + repo.toLowerCase(), name: repo, detail: detail, link: 'https://github.com/' + e.repo.name };
  });
}

function drive_(since) {
  var rootId = DriveApp.getRootFolder().getId(), out = [];
  var it = DriveApp.searchFiles("modifiedDate > '" + since.toISOString() + "' and 'me' in owners and trashed = false");
  while (it.hasNext() && out.length < 200) {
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

function gmail_(since) {
  return GmailApp.search('in:sent after:' + Math.floor(+since / 1000), 0, 50).map(function (t) {
    var subj = t.getFirstMessageSubject();
    return { time: t.getLastMessageDate().toISOString(), source: 'gmail', text: subj, detail: 'email: ' + subj, link: t.getPermalink() };
  });
}

function calendar_(since, now) {
  return CalendarApp.getDefaultCalendar().getEvents(since, now).filter(function (ev) {
    return ev.getDescription().indexOf(TAG) < 0;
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
  if ((e.parameter || {}).k !== prop_('SECRET')) return HtmlService.createHtmlOutput('Not found');
  var t = HtmlService.createTemplateFromFile('Index');
  t.k = prop_('SECRET');
  return t.evaluate().setTitle('Breadcrumbs').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function check_(k) { if (k !== prop_('SECRET')) throw new Error('forbidden'); }

function getState(k) {
  check_(k);
  var since = Date.now() - 2 * DAY_MS;
  var acts = readRows_('Activity', ACT_COLS).filter(function (a) { return +new Date(a.time) > since; });
  configure(settings_());
  return buildView(readRows_('Projects', PROJ_COLS), acts, new Date(), today_());
}

function act(k, action, key, arg) {
  check_(k);
  withLock_(function () {
    var projects = readRows_('Projects', PROJ_COLS), p = findByKey(projects, key);
    if (!p) return;
    if (action === 'keep' || action === 'revive') p.state = 'kept';
    if (action === 'ignore') p.state = 'ignored';
    if (action === 'park') p.state = 'parked';
    if (action === 'revive' || action === 'focus') p.focusDate = p.focusDate === today_() && action === 'focus' ? '' : today_();
    if (action === 'note') p.nextStep = String(arg || '').slice(0, 200);
    if (action === 'rename' && arg) p.name = String(arg).slice(0, 80);
    if (action === 'merge') mergeInto(projects, key, arg);
    writeProjects_(projects);
  });
  return getState(k);
}

// ---------- morning nudges ----------
function morning() {
  hourly(); // fresh data first
  var s = settings_(), v = getState(prop_('SECRET')), d = digestText(v, appUrl_());
  if (s.email) MailApp.sendEmail(Session.getEffectiveUser().getEmail(), d.subject, d.text);

  var topic = prop_('NTFY_TOPIC');
  if (s.push && topic) UrlFetchApp.fetch('https://ntfy.sh/' + topic, {
    method: 'post', payload: d.push, muteHttpExceptions: true,
    headers: { Title: 'Breadcrumbs', Click: appUrl_(), Tags: 'dart' }
  });

  if (!s.blocks) return;
  var cal = CalendarApp.getDefaultCalendar(), day = today_();
  s.focusTimes.forEach(function (hm, i) {
    var p = v.focus[i];
    if (!p) return;
    var start = new Date(day + 'T' + hm + ':00' + Utilities.formatDate(new Date(), tz_(), 'XXX'));
    var end = new Date(+start + s.focusMinutes * 60000);
    if (cal.getEvents(start, end).length) return; // never double-book
    cal.createEvent('🎯 ' + p.name, start, end, {
      description: (p.nextStep ? 'Next: ' + p.nextStep : 'Left off: ' + (p.leftOff || '?')) + '\n' + appUrl_() + '\n' + TAG
    });
  });
}
