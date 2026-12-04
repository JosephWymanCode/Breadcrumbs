// Breadcrumbs: Apps Script backend. Run setup() once, then deploy as a web app (see README).
// Script Properties: SHEET_ID, SECRET, NTFY_TOPIC, LAST_RUN (set by setup), GITHUB_USER, GITHUB_TOKEN, FOCUS_TIMES (you set).

var PROJ_COLS = ['key', 'name', 'aliases', 'state', 'lastTouched', 'leftOff', 'nextStep', 'focusDate', 'link'];
var ACT_COLS = ['time', 'source', 'key', 'detail', 'link'];
var TAG = '#breadcrumbs'; // marks calendar blocks we create, so they don't count as activity

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function sheet_(name) { return SpreadsheetApp.openById(prop_('SHEET_ID')).getSheetByName(name); }
function today_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function appUrl_() { return ScriptApp.getService().getUrl() + '?k=' + prop_('SECRET'); }

function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SHEET_ID')) {
    var ss = SpreadsheetApp.create('Breadcrumbs');
    ss.getSheets()[0].setName('Projects');
    ss.insertSheet('Activity');
    props.setProperty('SHEET_ID', ss.getId());
  }
  [['Projects', PROJ_COLS], ['Activity', ACT_COLS]].forEach(function (x) {
    var sh = sheet_(x[0]);
    sh.getRange('A:Z').setNumberFormat('@'); // keep ISO times and dates as plain text
    sh.getRange(1, 1, 1, x[1].length).setValues([x[1]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid());
  if (!props.getProperty('NTFY_TOPIC')) props.setProperty('NTFY_TOPIC', 'adhd-' + Utilities.getUuid().slice(0, 13));
  if (!props.getProperty('FOCUS_TIMES')) props.setProperty('FOCUS_TIMES', '10:00,14:00,16:00');
  if (!props.getProperty('LAST_RUN')) props.setProperty('LAST_RUN', new Date(Date.now() - 14 * DAY_MS).toISOString()); // backfill 2 weeks
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hourly').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('morning').timeBased().atHour(7).everyDays(1).create();
  Logger.log('Sheet: https://docs.google.com/spreadsheets/d/' + prop_('SHEET_ID'));
  Logger.log('SECRET: ' + prop_('SECRET'));
  Logger.log('ntfy topic (subscribe in the iPhone app): ' + prop_('NTFY_TOPIC'));
}

// ---------- storage ----------
function readRows_(name, cols) {
  var v = sheet_(name).getDataRange().getValues();
  v.shift();
  return v.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var o = {};
    cols.forEach(function (c, i) { o[c] = r[i] === undefined ? '' : String(r[i]); });
    return o;
  });
}

function writeProjects_(projects) {
  var sh = sheet_('Projects');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, PROJ_COLS.length).clearContent();
  if (projects.length) sh.getRange(2, 1, projects.length, PROJ_COLS.length)
    .setValues(projects.map(function (p) { return PROJ_COLS.map(function (c) { return p[c] || ''; }); }));
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// shortcut: Activity grows forever (~20k rows/year is fine for Sheets); prune old rows if it gets slow.
function ingest_(acts) {
  if (!acts.length) return 0;
  return withLock_(function () {
    var projects = readRows_('Projects', PROJ_COLS), rows = [];
    acts.sort(function (a, b) { return +new Date(a.time) - +new Date(b.time); }).forEach(function (a) {
      var p = applyActivity(projects, a);
      if (p) rows.push([new Date(a.time).toISOString(), a.source, p.key, a.detail || '', a.link || '']);
    });
    var sh = sheet_('Activity');
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, ACT_COLS.length).setValues(rows);
    writeProjects_(projects);
    return rows.length;
  });
}

// ---------- collectors ----------
function hourly() {
  var since = new Date(prop_('LAST_RUN')), now = new Date();
  var acts = [];
  [github_, drive_, gmail_, calendar_].forEach(function (fn) {
    try { acts = acts.concat(fn(since, now)); } catch (e) { console.error(fn.name + ': ' + e); } // one broken source must not stop the rest
  });
  ingest_(acts);
  PropertiesService.getScriptProperties().setProperty('LAST_RUN', now.toISOString());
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

// Windows agent: POST {secret, items:[{name, file, time}]}
function doPost(e) {
  var body = JSON.parse(e.postData.contents);
  if (body.secret !== prop_('SECRET')) return ContentService.createTextOutput('forbidden');
  var n = ingest_((body.items || []).map(function (i) {
    return { time: i.time, source: 'pc', key: 'pc:' + String(i.name).toLowerCase(), name: i.name, detail: 'edited ' + i.file, link: '' };
  }));
  return ContentService.createTextOutput('ok ' + n);
}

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
  var v = getState(prop_('SECRET')), d = digestText(v, appUrl_());
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), d.subject, d.text);

  var topic = prop_('NTFY_TOPIC');
  if (topic) UrlFetchApp.fetch('https://ntfy.sh/' + topic, {
    method: 'post', payload: d.push, muteHttpExceptions: true,
    headers: { Title: 'Breadcrumbs', Click: appUrl_(), Tags: 'dart' }
  });

  var cal = CalendarApp.getDefaultCalendar(), day = today_();
  String(prop_('FOCUS_TIMES') || '').split(',').forEach(function (hm, i) {
    var p = v.focus[i];
    if (!p || !hm.trim()) return;
    var start = new Date(day + 'T' + hm.trim() + ':00' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'XXX'));
    var end = new Date(+start + 45 * 60000);
    if (cal.getEvents(start, end).length) return; // never double-book
    cal.createEvent('🎯 ' + p.name, start, end, {
      description: (p.nextStep ? 'Next: ' + p.nextStep : 'Left off: ' + (p.leftOff || '?')) + '\n' + appUrl_() + '\n' + TAG
    });
  });
}
