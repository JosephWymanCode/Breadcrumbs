// Pure planner logic. Runs unchanged in Google Apps Script (as a global file) and in Node (`node logic.js` runs the self-test).
// A project: {key, name, aliases, state, lastTouched, leftOff, nextStep, focusDate, link, skipDate, snoozeUntil, snoozedAt}
//   skipDate = "not today" (yyyy-mm-dd); snoozeUntil = hidden from focus and Going quiet before that day (yyyy-mm-dd)
//   state: 'detected' (auto-found, waiting for keep/ignore) | 'kept' | 'parked' | 'ignored'
// An activity: {time, source, key?, name?, text?, detail, link}
//   key set   -> may create a project (GitHub repo, Drive folder, PC folder)
//   key unset -> only matched to existing projects by name/alias in `text` (Gmail, Calendar)

var DAY_MS = 864e5;
var ACTIVE_DAYS = 3, DORMANT_DAYS = 14, FOCUS_MAX = 3;

// Apply the user's thresholds (from Settings). Anything left out goes back to its default.
function configure(o) {
  o = o || {};
  ACTIVE_DAYS = +o.activeDays > 0 ? +o.activeDays : 3;
  DORMANT_DAYS = +o.dormantDays > 0 ? +o.dormantDays : 14;
  FOCUS_MAX = +o.focusMax > 0 ? +o.focusMax : 3;
}

// Settings from the page -> clean values, or throws a short, kind message (shown to the user).
function cleanSettings(o) {
  var bad = function (m) { throw new Error(m); };
  var num = function (v, lo, hi, m) {
    var n = Number(v);
    if (v === '' || v == null || isNaN(n) || n % 1 || n < lo || n > hi) bad(m);
    return n;
  };
  var times = (Array.isArray(o.focusTimes) ? o.focusTimes : String(o.focusTimes || '').split(','))
    .map(function (t) { return String(t).trim(); }).filter(String);
  if (times.length > 3) bad('Up to 3 focus times, please.');
  times = times.map(function (t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (!m || +m[1] > 23 || +m[2] > 59) bad('Focus times look like 09:30.');
    return ('0' + +m[1]).slice(-2) + ':' + m[2];
  });
  var s = {
    focusTimes: times,
    focusMinutes: num(o.focusMinutes, 15, 120, 'Focus blocks can be 15 to 120 minutes.'),
    morningHour: num(o.morningHour, 0, 23, 'Pick a morning hour from 0 to 23.'),
    email: !!o.email, push: !!o.push, blocks: !!o.blocks,
    activeDays: num(o.activeDays, 1, 60, 'Active can be 1 to 60 days.'),
    dormantDays: num(o.dormantDays, 2, 365, 'Quiet can be 2 to 365 days.'),
    githubUser: String(o.githubUser || '').trim()
  };
  if (s.activeDays >= s.dormantDays) bad('Active needs to be shorter than quiet.');
  if (!/^[A-Za-z0-9-]{0,39}$/.test(s.githubUser)) bad('That GitHub username looks off.');
  var tok = String(o.githubToken || '').trim();
  if (tok.length > 255 || /\s/.test(tok)) bad('That GitHub token looks off.');
  if (tok) s.githubToken = tok;
  return s;
}

function daysSince(time, now) {
  if (!time) return Infinity;
  return Math.floor((+now - +new Date(time)) / DAY_MS);
}

function statusFor(p, now) {
  if (p.state === 'parked' || p.state === 'detected' || p.state === 'ignored') return p.state;
  var d = daysSince(p.lastTouched, now);
  return d < ACTIVE_DAYS ? 'active' : d <= DORMANT_DAYS ? 'cooling' : 'dormant';
}

function aliasesOf(p) {
  return String(p.aliases || '').split(',').map(function (s) { return s.trim(); }).filter(String);
}

function findByKey(projects, key) {
  if (!key) return null;
  return projects.filter(function (p) { return p.key === key || aliasesOf(p).indexOf(key) >= 0; })[0] || null;
}

function findByName(projects, name) {
  if (!name) return null;
  var n = String(name).toLowerCase();
  return projects.filter(function (p) { return String(p.name).toLowerCase() === n && p.state !== 'ignored'; })[0] || null;
}

// Gmail/Calendar text -> a kept or parked project whose name or a non-key alias appears as a whole word.
function matchProject(text, projects) {
  if (!text) return null;
  var t = String(text).toLowerCase();
  return projects.filter(function (p) {
    if (p.state !== 'kept' && p.state !== 'parked') return false;
    var words = [p.name].concat(aliasesOf(p).filter(function (a) { return a.indexOf(':') < 0; }));
    return words.some(function (w) {
      w = String(w).toLowerCase().trim();
      if (w.length < 3) return false;
      var re = new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])');
      return re.test(t);
    });
  })[0] || null;
}

// Updates (or creates) the project an activity belongs to. Returns it, or null if the activity is dropped.
function applyActivity(projects, a) {
  var p = findByKey(projects, a.key);
  if (!p && a.key) {
    p = findByName(projects, a.name); // same name from another source (repo "x" + PC folder "x") joins automatically
    if (p) p.aliases = aliasesOf(p).concat([a.key]).join(',');
  }
  if (!p && !a.key) p = matchProject(a.text, projects);
  if (!p) {
    if (!a.key) return null;
    p = { key: a.key, name: a.name || a.key, aliases: '', state: 'detected', lastTouched: '', leftOff: '', nextStep: '', focusDate: '', link: '' };
    projects.push(p);
  }
  if (p.state === 'ignored') return null;
  if (p.state === 'parked') p.state = 'kept'; // you worked on it, so it's back
  if (+new Date(a.time) > +new Date(p.snoozedAt || 0)) p.snoozeUntil = ''; // real activity after the snooze wakes it
  if (!p.lastTouched || +new Date(a.time) >= +new Date(p.lastTouched)) {
    p.lastTouched = new Date(a.time).toISOString();
    p.leftOff = a.detail || p.leftOff;
    p.link = a.link || p.link;
  }
  return p;
}

// Merge project `fromKey` into `intoKey`: its key becomes an alias, most recent touch wins.
function mergeInto(projects, fromKey, intoKey) {
  var from = findByKey(projects, fromKey), into = findByKey(projects, intoKey);
  if (!from || !into || from === into) return false;
  into.aliases = aliasesOf(into).concat([from.key], aliasesOf(from)).join(',');
  if (+new Date(from.lastTouched || 0) > +new Date(into.lastTouched || 0)) {
    into.lastTouched = from.lastTouched; into.leftOff = from.leftOff; into.link = from.link || into.link;
  }
  if (into.state === 'detected') into.state = 'kept';
  projects.splice(projects.indexOf(from), 1);
  return true;
}

// Snoozed until a later day; on the snoozeUntil day itself it is back.
function isSnoozed(p, today) { return !!p.snoozeUntil && p.snoozeUntil > today; }

// yyyy-mm-dd plus n days.
function addDays(day, n) { return new Date(+new Date(day + 'T12:00:00Z') + n * DAY_MS).toISOString().slice(0, 10); }

function byRecent(a, b) { return +new Date(b.lastTouched || 0) - +new Date(a.lastTouched || 0); }

// At most 3: today's hand-picked first, then active by recency, then the cooling one closest to going dormant.
// Skipped-today and snoozed projects are left out. opts.energy 'low' puts ones with a known next step first.
function pickFocus(projects, now, today, opts) {
  var kept = projects.filter(function (p) { return p.state === 'kept' && p.skipDate !== today && !isSnoozed(p, today); });
  var picked = kept.filter(function (p) { return p.focusDate === today; }).sort(byRecent);
  var active = kept.filter(function (p) { return statusFor(p, now) === 'active'; }).sort(byRecent);
  var cooling = kept.filter(function (p) { return statusFor(p, now) === 'cooling'; }).sort(byRecent).reverse();
  var rest = active.concat(cooling), out = [];
  if ((opts || {}).energy === 'low') rest = rest.filter(function (p) { return p.nextStep; }).concat(rest.filter(function (p) { return !p.nextStep; }));
  picked.concat(rest).forEach(function (p) { if (out.indexOf(p) < 0 && out.length < FOCUS_MAX) out.push(p); });
  return out;
}

function decorate(p, now, today) {
  var o = {};
  for (var k in p) o[k] = p[k];
  o.status = statusFor(p, now);
  o.snoozed = isSnoozed(p, today);
  o.days = daysSince(p.lastTouched, now);
  return o;
}

function buildView(projects, activity, now, today, opts) {
  var energy = (opts || {}).energy === 'low' ? 'low' : 'normal';
  var live = projects.filter(function (p) { return p.state !== 'ignored'; });
  var winsByKey = {};
  activity.forEach(function (a) {
    if (+now - +new Date(a.time) > DAY_MS) return;
    var p = findByKey(projects, a.key);
    if (!p || p.state === 'ignored' || p.state === 'detected') return;
    var w = winsByKey[p.key] = winsByKey[p.key] || { name: p.name, details: [] };
    if (w.details.indexOf(a.detail) < 0 && w.details.length < 5) w.details.push(a.detail);
  });
  var d = function (p) { return decorate(p, now, today); };
  return {
    today: today,
    energy: energy,
    focus: pickFocus(projects, now, today, { energy: energy }).map(d),
    projects: live.filter(function (p) { return p.state !== 'detected'; }).sort(byRecent).map(d),
    detected: live.filter(function (p) { return p.state === 'detected'; }).sort(byRecent).map(d),
    quiet: live.filter(function (p) { return statusFor(p, now) === 'dormant' && p.focusDate !== today && !isSnoozed(p, today); }).sort(byRecent).map(d), // revived today = not quiet
    wins: Object.keys(winsByKey).map(function (k) { return winsByKey[k]; })
  };
}

function digestText(v, url) {
  var L = [];
  L.push('TODAY\'S FOCUS (pick one and start small)');
  if (!v.focus.length) L.push('  Nothing active. Pick one from "Going quiet" below.');
  v.focus.forEach(function (p) {
    L.push('  • ' + p.name + (p.nextStep ? ' → next: ' + p.nextStep : p.leftOff ? ' (left off: ' + p.leftOff + ')' : ''));
  });
  if (v.wins.length) {
    L.push('', 'DONE IN THE LAST 24 HOURS');
    v.wins.forEach(function (w) { L.push('  ✓ ' + w.name + ': ' + w.details.join('; ')); });
  }
  if (v.quiet.length) {
    L.push('', 'GOING QUIET (revive or park, no guilt either way)');
    v.quiet.slice(0, 5).forEach(function (p) {
      L.push('  • ' + p.name + ': ' + p.days + ' days' + (p.leftOff ? ' (left off: ' + p.leftOff + ')' : ''));
    });
  }
  if (v.detected.length) L.push('', v.detected.length + ' new project(s) detected. Keep or ignore them in the app.');
  if (url) L.push('', url);
  return {
    subject: 'Today: ' + (v.focus.map(function (p) { return p.name; }).join(', ') || 'pick a focus'),
    text: L.join('\n'),
    push: (v.focus.length ? 'Focus: ' + v.focus.map(function (p) { return p.name; }).join(', ') : 'No focus yet') +
      (v.quiet.length ? '. Going quiet: ' + v.quiet.slice(0, 3).map(function (p) { return p.name; }).join(', ') : '')
  };
}

function selfTest() {
  var assert = function (c, m) { if (!c) throw new Error('selfTest failed: ' + m); };
  var now = new Date('2026-12-04T12:00:00Z'), ago = function (d) { return new Date(+now - d * DAY_MS).toISOString(); };
  var P = [];

  var p = applyActivity(P, { time: ago(1), source: 'github', key: 'gh:planner', name: 'planner', detail: 'commit: add ui' });
  assert(p && p.state === 'detected' && P.length === 1, 'repo creates detected project');
  applyActivity(P, { time: ago(0), source: 'pc', key: 'pc:planner', name: 'Planner', detail: 'edited app.js' });
  assert(P.length === 1 && P[0].leftOff === 'edited app.js' && findByKey(P, 'pc:planner') === P[0], 'same name joins across sources');
  applyActivity(P, { time: ago(5), source: 'github', key: 'gh:planner', detail: 'older' });
  assert(P[0].leftOff === 'edited app.js', 'older activity does not overwrite left-off');

  assert(applyActivity(P, { time: ago(0), source: 'gmail', text: 'Re: planner launch', detail: 'x' }) === null, 'gmail ignores detected projects');
  P[0].state = 'kept';
  assert(applyActivity(P, { time: ago(0), source: 'gmail', text: 'Re: Planner launch', detail: 'email' }) === P[0], 'gmail matches kept by name');
  assert(matchProject('explanner notes', P) === null, 'whole-word match only');
  assert(applyActivity(P, { time: ago(0), source: 'calendar', text: 'dentist', detail: 'x' }) === null, 'unmatched text dropped');

  assert(statusFor({ state: 'kept', lastTouched: ago(2) }, now) === 'active', 'active < 3 days');
  assert(statusFor({ state: 'kept', lastTouched: ago(10) }, now) === 'cooling', 'cooling 3-14');
  assert(statusFor({ state: 'kept', lastTouched: ago(20) }, now) === 'dormant', 'dormant > 14');
  assert(statusFor({ state: 'parked', lastTouched: ago(1) }, now) === 'parked', 'parked stays parked');

  var Q = ['a', 'b', 'c', 'd', 'e'].map(function (n, i) { return { key: n, name: n, aliases: '', state: 'kept', lastTouched: ago(i * 4) }; });
  // a:0d active, b:4d cooling, c:8d cooling, d:12d cooling, e:16d dormant
  Q[4].focusDate = '2026-12-04';
  var f = pickFocus(Q, now, '2026-12-04').map(function (p) { return p.name; });
  assert(f.join() === 'e,a,d', 'focus = picked, active, oldest cooling; got ' + f);

  var R = [{ key: 'gh:x', name: 'x', aliases: '', state: 'kept', lastTouched: ago(3), leftOff: 'old' },
           { key: 'drive:1', name: 'X docs', aliases: '', state: 'detected', lastTouched: ago(1), leftOff: 'new' }];
  assert(mergeInto(R, 'drive:1', 'gh:x') && R.length === 1 && R[0].leftOff === 'new' && findByKey(R, 'drive:1') === R[0], 'merge');
  applyActivity(R, { time: ago(0), source: 'drive', key: 'drive:1', detail: 'edited doc' });
  assert(R.length === 1 && R[0].leftOff === 'edited doc', 'merged key routes to project');

  R[0].state = 'parked';
  applyActivity(R, { time: ago(0), source: 'pc', key: 'gh:x', detail: 'y' });
  assert(R[0].state === 'kept', 'touching a parked project revives it');

  var v = buildView(Q.concat(P), [{ time: ago(0.5), key: 'a', detail: 'did thing' }, { time: ago(2), key: 'b', detail: 'old' }], now, '2026-12-04');
  assert(v.wins.length === 1 && v.wins[0].name === 'a', 'wins = last 24h only');
  assert(v.quiet.length === 0, 'dormant but revived/pinned today is not quiet');
  Q[4].focusDate = '';
  var v2 = buildView(Q, [], now, '2026-12-04');
  assert(v2.quiet.length === 1 && v2.quiet[0].name === 'e', 'quiet = dormant');
  assert(digestText(v, 'u').text.indexOf('✓ a: did thing') >= 0, 'digest lists wins');

  // flexible day: not today, snooze, low energy (Q: a active, b/c/d cooling, e dormant)
  var T = '2026-12-04', names = function (ps) { return ps.map(function (p) { return p.name; }).join(); };
  Q[0].skipDate = T;
  assert(names(pickFocus(Q, now, T)) === 'd,c,b', 'not today swaps in the next one; got ' + names(pickFocus(Q, now, T)));
  Q[0].skipDate = '2026-12-03';
  assert(names(pickFocus(Q, now, T)) === 'a,d,c', 'yesterday\'s skip is forgotten');
  Q[4].focusDate = T; Q[4].skipDate = T; // pinned + not today (act also clears the pin)
  assert(names(pickFocus(Q, now, T)) === 'a,d,c', 'not today beats a pin');
  Q[4].focusDate = ''; Q[4].skipDate = '';
  Q[4].snoozeUntil = addDays(T, 7); Q[3].snoozeUntil = addDays(T, 3);
  assert(addDays(T, 30) === '2027-01-03', 'addDays crosses a year');
  var v3 = buildView(Q, [], now, T);
  assert(v3.quiet.length === 0 && names(v3.focus) === 'a,c,b', 'snooze hides from quiet and focus; got ' + names(v3.focus));
  assert(v3.projects.filter(function (p) { return p.snoozed; }).length === 2, 'snoozed projects stay on the list, flagged');
  assert(digestText(v3).text.indexOf('GOING QUIET') < 0, 'digest skips snoozed');
  assert(buildView(Q, [], now, addDays(T, 7)).quiet.length === 1, 'snooze expires on its date');
  Q[3].snoozedAt = ago(0.5);
  applyActivity(Q, { time: ago(1), source: 'pc', key: 'd', detail: 'from before the snooze' });
  assert(Q[3].snoozeUntil !== '', 'activity from before the snooze keeps it');
  applyActivity(Q, { time: ago(0), source: 'pc', key: 'd', detail: 'woke up' });
  assert(Q[3].snoozeUntil === '', 'activity clears a snooze');
  Q[4].snoozeUntil = '';
  Q[2].nextStep = 'open the doc';
  var lo = buildView(Q, [], now, T, { energy: 'low' });
  assert(lo.energy === 'low' && lo.focus[0].name === 'c', 'low energy puts a known next step first; got ' + names(lo.focus));
  assert(buildView(Q, [], now, T).energy === 'normal', 'energy defaults to normal');

  configure({ activeDays: 1, dormantDays: 5, focusMax: 1 });
  assert(statusFor({ state: 'kept', lastTouched: ago(2) }, now) === 'cooling', 'configured active days');
  assert(statusFor({ state: 'kept', lastTouched: ago(6) }, now) === 'dormant', 'configured dormant days');
  assert(pickFocus(Q, now, '2026-12-04').length === 1, 'configured focus max');
  configure({});
  assert(statusFor({ state: 'kept', lastTouched: ago(10) }, now) === 'cooling', 'configure({}) restores defaults');

  var ok = { focusTimes: [' 9:05', '14:00'], focusMinutes: '60', morningHour: 0, email: true, push: false, blocks: true, activeDays: 3, dormantDays: 14, githubUser: 'me-1' };
  var with_ = function (patch) { var o = {}, x; for (x in ok) o[x] = ok[x]; for (x in patch) o[x] = patch[x]; return o; };
  var rejects = function (patch) { try { cleanSettings(with_(patch)); return false; } catch (e) { return true; } };
  var c = cleanSettings(ok);
  assert(c.focusTimes.join() === '09:05,14:00' && c.focusMinutes === 60 && c.morningHour === 0 && c.push === false && !('githubToken' in c), 'clean settings');
  assert(rejects({ focusTimes: ['1:00', '2:00', '3:00', '4:00'] }) && rejects({ focusTimes: ['25:00'] }) && rejects({ focusTimes: ['noon'] }), 'bad focus times');
  assert(rejects({ focusMinutes: 10 }) && rejects({ focusMinutes: 121 }) && rejects({ focusMinutes: '' }) && rejects({ focusMinutes: 30.5 }), 'block length 15-120');
  assert(rejects({ morningHour: 24 }) && rejects({ morningHour: -1 }), 'morning hour 0-23');
  assert(rejects({ activeDays: 14, dormantDays: 14 }) && !rejects({ activeDays: 13 }), 'active < dormant');
  assert(rejects({ githubUser: 'a b' }) && rejects({ githubToken: 'has space' }), 'github fields');
  assert(cleanSettings(with_({ githubToken: ' ghp_x ' })).githubToken === 'ghp_x', 'token trimmed');
  return 'selfTest ok';
}

if (typeof module !== 'undefined' && require.main === module) console.log(selfTest());
if (typeof module !== 'undefined') module.exports = { addDays: addDays, pickFocus: pickFocus, configure: configure, cleanSettings: cleanSettings, applyActivity: applyActivity, buildView: buildView, digestText: digestText, mergeInto: mergeInto, selfTest: selfTest };
