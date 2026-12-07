// Pure planner logic. Runs unchanged in Google Apps Script (as a global file) and in Node (`node logic.js` runs the self-test).
// A project: {key, name, aliases, state, lastTouched, leftOff, nextStep, focusDate, link}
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
    githubUser: String(o.githubUser || '').trim(),
    eveningHour: o.eveningHour == null || o.eveningHour === '' || o.eveningHour === 'off' ? null : num(o.eveningHour, 0, 23, 'Pick an evening hour from 0 to 23.'),
    weekly: !!o.weekly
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

function byRecent(a, b) { return +new Date(b.lastTouched || 0) - +new Date(a.lastTouched || 0); }

// At most 3: today's hand-picked first, then active by recency, then the cooling one closest to going dormant.
function pickFocus(projects, now, today) {
  var kept = projects.filter(function (p) { return p.state === 'kept'; });
  var picked = kept.filter(function (p) { return p.focusDate === today; }).sort(byRecent);
  var active = kept.filter(function (p) { return statusFor(p, now) === 'active'; }).sort(byRecent);
  var cooling = kept.filter(function (p) { return statusFor(p, now) === 'cooling'; }).sort(byRecent).reverse();
  var out = [];
  picked.concat(active, cooling).forEach(function (p) { if (out.indexOf(p) < 0 && out.length < FOCUS_MAX) out.push(p); });
  return out;
}

function decorate(p, now) {
  var o = {};
  for (var k in p) o[k] = p[k];
  o.status = statusFor(p, now);
  o.days = daysSince(p.lastTouched, now);
  return o;
}

function buildView(projects, activity, now, today) {
  var live = projects.filter(function (p) { return p.state !== 'ignored'; });
  var winsByKey = {};
  activity.forEach(function (a) {
    if (+now - +new Date(a.time) > DAY_MS) return;
    var p = findByKey(projects, a.key);
    if (!p || p.state === 'ignored' || p.state === 'detected') return;
    var w = winsByKey[p.key] = winsByKey[p.key] || { name: p.name, details: [] };
    if (w.details.indexOf(a.detail) < 0 && w.details.length < 5) w.details.push(a.detail);
  });
  var d = function (p) { return decorate(p, now); };
  return {
    today: today,
    focus: pickFocus(projects, now, today).map(d),
    projects: live.filter(function (p) { return p.state !== 'detected'; }).sort(byRecent).map(d),
    detected: live.filter(function (p) { return p.state === 'detected'; }).sort(byRecent).map(d),
    quiet: live.filter(function (p) { return statusFor(p, now) === 'dormant' && p.focusDate !== today; }).sort(byRecent).map(d), // revived today = not quiet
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

// ---------- rhythms: evening wrap-up, weekly review, quiet days ----------
// 'yyyy-MM-dd' + n days. Works on the date alone, so time zones and DST can't shift it.
function addDays(day, n) { return new Date(+new Date(day + 'T12:00:00Z') + n * DAY_MS).toISOString().slice(0, 10); }

// QUIET_DAYS like "Sat,Sun" (case-insensitive, first 3 letters count). `day` is 'yyyy-MM-dd'.
function isQuietDay(quietDays, day) {
  var name = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(day + 'T12:00:00Z').getUTCDay()];
  return String(quietDays || '').split(',').some(function (d) { return d.trim().slice(0, 3).toLowerCase() === name; });
}

// "18:00" -> 18. Empty -> dflt. "off" (or anything unreadable) -> null, meaning the rhythm is turned off.
function hourFrom(v, dflt) {
  if (v == null || String(v).trim() === '') return dflt;
  var m = /^(\d{1,2})(:\d{2})?$/.exec(String(v).trim()), h = m ? +m[1] : -1;
  return h >= 0 && h <= 23 ? h : null;
}

// The day an evening plan is for: tomorrow, or the next day that isn't a quiet day (Friday -> Monday with Sat,Sun).
function planDay(quietDays, today) {
  for (var i = 1; i <= 7; i++) if (!isQuietDay(quietDays, addDays(today, i))) return addDays(today, i);
  return addDays(today, 1);
}

function eveningText(v) {
  var names = v.wins.map(function (w) { return w.name; });
  return names.length ? 'Today you moved: ' + names.join(', ') + '. Pick tomorrow\'s first step?'
    : 'Quiet day. That\'s allowed. Want to pick one thing for tomorrow?';
}

function weeklyText(projects, activity, now, today) {
  var weekAgo = new Date(+now - 7 * DAY_MS), counts = {};
  activity.forEach(function (a) {
    if (+new Date(a.time) <= +weekAgo) return;
    var p = findByKey(projects, a.key);
    if (p && p.state !== 'ignored' && p.state !== 'detected') counts[p.key] = (counts[p.key] || 0) + 1;
  });
  var wins = projects.filter(function (p) { return counts[p.key]; }).sort(function (a, b) { return counts[b.key] - counts[a.key]; });
  // shortcut: "new" = still waiting in the New tab and touched this week; a project kept the same week shows as a win instead.
  var found = projects.filter(function (p) { return p.state === 'detected' && +new Date(p.lastTouched || 0) > +weekAgo; });
  var quiet = projects.filter(function (p) { return statusFor(p, now) === 'dormant' && statusFor(p, weekAgo) !== 'dormant'; });
  var picks = pickFocus(projects, now, today);
  var L = [];
  if (wins.length) {
    L.push('WINS THIS WEEK', 'You touched ' + wins.length + (wins.length === 1 ? ' project' : ' projects') + ' this week. Nice.');
    wins.forEach(function (p) { L.push('  ✓ ' + p.name + ' (' + counts[p.key] + (counts[p.key] === 1 ? ' update' : ' updates') + ')'); });
  } else L.push('A quiet week. That\'s allowed. Rest counts too.');
  if (found.length) {
    L.push('', 'NEW THIS WEEK (keep or ignore them in the app)');
    found.forEach(function (p) { L.push('  • ' + p.name); });
  }
  if (quiet.length) {
    L.push('', 'WENT QUIET THIS WEEK (revive or park, no guilt either way)');
    quiet.forEach(function (p) { L.push('  • ' + p.name + (p.leftOff ? ' (left off: ' + p.leftOff + ')' : '')); });
  }
  if (picks.length) {
    L.push('', 'IDEAS FOR NEXT WEEK (pick one, start small)');
    picks.forEach(function (p) { L.push('  • ' + p.name + (p.nextStep ? ' → next: ' + p.nextStep : '')); });
  }
  return {
    subject: wins.length ? 'Your week: you touched ' + wins.length + (wins.length === 1 ? ' project' : ' projects') : 'Your week: a quiet one, and that\'s fine',
    text: L.join('\n')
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

  assert(addDays('2026-12-31', 1) === '2027-01-01' && addDays('2026-03-08', 1) === '2026-03-09', 'addDays crosses year and DST');
  assert(isQuietDay('Sat, sun', '2026-12-05') && isQuietDay('Sat,Sun', '2026-12-06'), 'weekend is quiet');
  assert(!isQuietDay('Sat,Sun', '2026-12-07') && !isQuietDay('', '2026-12-06') && !isQuietDay(null, '2026-12-06'), 'weekday / unset not quiet');
  assert(hourFrom('18:00', 18) === 18 && hourFrom('', 18) === 18 && hourFrom(null, 7) === 7 && hourFrom('20', 18) === 20, 'hourFrom');
  assert(hourFrom('off', 18) === null && hourFrom('25:00', 18) === null && hourFrom('6pm', 18) === null, 'hourFrom off');
  assert(planDay('Sat,Sun', '2026-12-04') === '2026-12-07' && planDay('', '2026-12-04') === '2026-12-05', 'plan skips quiet days');
  assert(planDay('sun,mon,tue,wed,thu,fri,sat', '2026-12-04') === '2026-12-05', 'all quiet: plain tomorrow');
  assert(eveningText(v) === 'Today you moved: a. Pick tomorrow\'s first step?', 'evening text with wins');
  assert(/^Quiet day\. That's allowed/.test(eveningText(v2)), 'evening text, nothing moved');

  var W = [{ key: 'w1', name: 'Won', state: 'kept', lastTouched: ago(1) },
           { key: 'w2', name: 'Faded', state: 'kept', lastTouched: ago(18), leftOff: 'draft' },   // crossed into dormant this week
           { key: 'w3', name: 'Long gone', state: 'kept', lastTouched: ago(40) },                 // dormant for weeks: not news
           { key: 'w4', name: 'Fresh', state: 'detected', lastTouched: ago(2) }];
  var wk = weeklyText(W, [{ time: ago(1), key: 'w1' }, { time: ago(3), key: 'w1' }, { time: ago(7.5), key: 'w1' }, { time: ago(2), key: 'w4' }], now, '2026-12-04');
  assert(wk.subject === 'Your week: you touched 1 project', 'weekly subject: ' + wk.subject);
  assert(wk.text.indexOf('✓ Won (2 updates)') >= 0, 'weekly counts only the last 7 days');
  assert(wk.text.indexOf('• Fresh') >= 0 && wk.text.indexOf('• Faded (left off: draft)') >= 0 && wk.text.indexOf('Long gone') < 0, 'weekly new + went quiet');
  assert(/IDEAS FOR NEXT WEEK.*\n  • Won$/.test(wk.text), 'weekly picks reuse pickFocus');
  assert(/quiet week/i.test(weeklyText(W, [], now, '2026-12-04').text), 'weekly with no wins is gentle');
  assert(!/only|overdue|behind|failed|streak/i.test(wk.text + weeklyText([], [], now, '2026-12-04').text + eveningText(v2)), 'no-guilt copy');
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
  assert(cleanSettings(ok).eveningHour === null && cleanSettings(with_({ eveningHour: '18', weekly: true })).eveningHour === 18 && rejects({ eveningHour: 24 }), 'evening hour, blank = off');
  return 'selfTest ok';
}

if (typeof module !== 'undefined' && require.main === module) console.log(selfTest());
if (typeof module !== 'undefined') module.exports = { configure: configure, cleanSettings: cleanSettings, applyActivity: applyActivity, buildView: buildView, digestText: digestText, eveningText: eveningText, weeklyText: weeklyText, mergeInto: mergeInto, selfTest: selfTest };
