// Pure planner logic. Runs unchanged in Google Apps Script (as a global file) and in Node (`node logic.js` runs the self-test).
// A project: {key, name, aliases, state, lastTouched, leftOff, nextStep, focusDate, link, steps, doneDate, stirred}
//   steps: JSON [{id, text, done, doneAt}]; nextStep mirrors the first open step (digest/calendar read it)
//   state: 'detected' (auto-found, waiting for keep/ignore) | 'kept' | 'parked' | 'ignored' | 'done' (finished on doneDate)
//   stirred: 'yes' when a done project gets new keyed activity, so we ask "back on it?" instead of silently reopening
//   dueDate = optional "needs to happen by" day (yyyy-mm-dd): raises it in focus as the day nears; never called overdue
//   skipDate = "not today" (yyyy-mm-dd); snoozeUntil = hidden from focus and Going quiet before that day (yyyy-mm-dd); snoozedAt = when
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
    if (!m || +m[1] > 23 || +m[2] > 59) bad('Focus times look like 9:30 AM.');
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
    bodyDoubleUrl: String(o.bodyDoubleUrl || '').trim(),
    eveningHour: o.eveningHour == null || o.eveningHour === '' || o.eveningHour === 'off' ? null : num(o.eveningHour, 0, 23, 'Pick an evening hour from 0 to 23.'),
    weekly: !!o.weekly
  };
  if (s.bodyDoubleUrl && (!/^https?:\/\/\S+$/i.test(s.bodyDoubleUrl) || s.bodyDoubleUrl.length > 500)) bad('The body-doubling link should start with https://');
  if (s.activeDays >= s.dormantDays) bad('Active needs to be shorter than quiet.');
  if (!/^[A-Za-z0-9-]{0,39}$/.test(s.githubUser)) bad('That GitHub username looks off.');
  var tok = String(o.githubToken || '').trim();
  if (tok.length > 255 || /\s/.test(tok)) bad('That GitHub token looks off.');
  if (tok) s.githubToken = tok;
  s.aiSteps = !!o.aiSteps;
  var ak = String(o.anthropicKey || '').trim();
  if (ak && (!/^sk-ant-\S+$/.test(ak) || ak.length > 300)) bad('That Anthropic key looks off. It starts with sk-ant-');
  if (ak) s.anthropicKey = ak;
  return s;
}

function daysSince(time, now) {
  if (!time) return Infinity;
  return Math.floor((+now - +new Date(time)) / DAY_MS);
}

function statusFor(p, now) {
  if (p.state === 'parked' || p.state === 'detected' || p.state === 'ignored' || p.state === 'done') return p.state;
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
  if (p.state === 'done') p.stirred = 'yes'; // finished stays finished until you say otherwise
  if (+new Date(a.time) > +new Date(p.snoozedAt || 0)) p.snoozeUntil = ''; // real activity after the snooze wakes it
  if (!p.lastTouched || +new Date(a.time) >= +new Date(p.lastTouched)) {
    p.lastTouched = new Date(a.time).toISOString();
    if (a.source !== 'timer' || !p.leftOff) p.leftOff = a.detail || p.leftOff; // a focus session isn't a place to pick up from
    p.link = a.link || p.link;
  }
  return p;
}

// Activities not already in `logged` (Activity rows). Same time, source, detail and link = the same event read twice.
function newActs(acts, logged) {
  var id = function (a) { return [new Date(a.time).toISOString(), a.source, a.detail || '', a.link || ''].join('|'); };
  var oldest = Math.min.apply(null, acts.map(function (a) { return +new Date(a.time); })), seen = {};
  logged.forEach(function (r) { if (+new Date(r.time) >= oldest) seen[id(r)] = 1; });
  return acts.filter(function (a) { var k = id(a); if (seen[k]) return false; seen[k] = 1; return true; });
}

// Focus-timer minutes from the page: whole minutes capped at 240, or 0 (don't log) for under a minute or junk.
function sessionMinutes(m) {
  var n = Math.round(Number(m));
  return n >= 1 ? Math.min(n, 240) : 0;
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
  into.goal = into.goal || from.goal || '';
  projects.splice(projects.indexOf(from), 1);
  return true;
}

// Projects you add yourself get a 'me:' key. No collector makes 'me:' keys, so they're never re-detected or recreated.
function uniqueKey(projects, name) {
  var slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '') || 'project';
  var key = 'me:' + slug, n = 1;
  while (findByKey(projects, key)) key = 'me:' + slug + '-' + (++n);
  return key;
}

// A kept project you added by hand (work with no digital trail), touched now so it shows as active. null if the name is empty.
function addManual(projects, name, now) {
  name = String(name == null ? '' : name).trim().slice(0, 80);
  if (!name) return null;
  var p = { key: uniqueKey(projects, name), name: name, aliases: '', state: 'kept', lastTouched: new Date(now).toISOString(), leftOff: '', nextStep: '', focusDate: '', link: '' };
  projects.push(p);
  return p;
}

// An inbox thought becomes a project ('project'), a project's next step ('attach', arg = key), or is cleared ('done').
// Marks it done and returns true, or returns false if nothing changed.
function applyInbox(projects, item, action, arg, now) {
  if (!item || item.state !== 'open') return false;
  if (action === 'project') { if (!addManual(projects, item.text, now)) return false; }
  else if (action === 'attach') { var p = findByKey(projects, arg); if (!p) return false; stepAction(p, 'step-add', item.text, now); }
  else if (action !== 'done') return false;
  item.state = 'done';
  return true;
}

// ---------- micro-steps ----------
var STEPS_MAX = 30, STEP_LEN = 200;
function stepText(t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, STEP_LEN); }
function newStepId(steps) { return String(steps.reduce(function (m, s) { return Math.max(m, parseInt(s.id, 10) || 0); }, 0) + 1); }
function nextOf(steps) { return steps.filter(function (s) { return !s.done; })[0] || null; }

// Parsed checklist. Bad JSON -> []. An old project's lone nextStep becomes the first step.
function stepsOf(p) {
  var raw = [], out = [];
  try { raw = JSON.parse(p.steps || '[]'); } catch (e) {}
  if (!Array.isArray(raw)) raw = [];
  raw.forEach(function (x) {
    var t = x && typeof x === 'object' ? stepText(x.text) : '';
    if (!t || out.length >= STEPS_MAX) return;
    var id = String(x.id || '');
    if (!id || out.some(function (o) { return o.id === id; })) id = newStepId(out.concat(raw.filter(function (r) { return r && typeof r === 'object'; })));
    out.push({ id: id, text: t, done: !!x.done, doneAt: x.done ? String(x.doneAt || '') : '' });
  });
  if (!String(p.steps || '').trim() && stepText(p.nextStep)) out.push({ id: '1', text: stepText(p.nextStep), done: false, doneAt: '' });
  return out;
}

function saveSteps(p, steps) {
  p.steps = JSON.stringify(steps);
  var n = nextOf(steps);
  p.nextStep = n ? n.text : '';
}

// One checklist edit on project p. arg: text (step-add, note), id (step-done/top/del) or {id, text} (step-edit).
// 'note' edits the next step (empty deletes it) or adds one. Returns the step's text when it was just ticked done, else ''.
function stepAction(p, action, arg, now) {
  var steps = stepsOf(p), obj = arg && typeof arg === 'object';
  var text = stepText(obj ? arg.text : arg), id = String(obj ? arg.id : arg), out = '';
  var s = action === 'note' ? nextOf(steps) : steps.filter(function (x) { return x.id === id; })[0];
  if (action === 'note') action = !s ? 'step-add' : text ? 'step-edit' : 'step-del';
  if (action === 'step-add' && text) {
    if (steps.length >= STEPS_MAX) { var old = steps.filter(function (x) { return x.done; })[0]; if (old) steps.splice(steps.indexOf(old), 1); }
    if (steps.length < STEPS_MAX) steps.push({ id: newStepId(steps), text: text, done: false, doneAt: '' });
  } else if (s) {
    if (action === 'step-edit' && text) s.text = text;
    if (action === 'step-del') steps.splice(steps.indexOf(s), 1);
    if (action === 'step-top') { steps.splice(steps.indexOf(s), 1); steps.unshift(s); }
    if (action === 'step-done') { // an explicit {done} beats toggling, so a stale page can't undo a step by mistake
      var want = obj && 'done' in arg ? !!arg.done : !s.done;
      if (want !== s.done) { s.done = want; s.doneAt = want ? new Date(now).toISOString() : ''; out = want ? s.text : ''; }
    }
  }
  saveSteps(p, steps);
  return out;
}

// ---------- help me start ----------
// Built-in step ideas: no AI, nothing leaves Google. Tiny, concrete, and they skip steps the project already has.
function starterSteps(p) {
  var where = { gh: 'Open the repo', drive: 'Open the folder in Drive', pc: 'Open the project folder' }[String(p.key).split(':')[0]];
  var left = String(p.leftOff || '').replace(/^(edited|commit:|email:|meeting:|done:|PR:|issue:)\s*/i, '').trim();
  var ideas = [
    left ? 'Look at where you left off: ' + left : where || 'Open whatever this project lives in',
    'Write one sentence: what does "done" look like?',
    'Do the smallest piece you can finish in 5 minutes',
    'Write down the one thing that feels stuck',
    'Tell someone you\'re starting on ' + p.name
  ];
  if (left && where) ideas.splice(1, 0, where);
  var have = stepsOf(p).map(function (s) { return s.text.toLowerCase(); });
  return ideas.map(stepText).filter(function (t, i, a) { return t && a.indexOf(t) === i && have.indexOf(t.toLowerCase()) < 0; }).slice(0, 4);
}

// AI step ideas from the model: a clean list of 3 to 5 short steps, or null if the reply isn't usable.
function cleanSuggestions(o) {
  var list = o && Array.isArray(o.steps) ? o.steps : null;
  if (!list) return null;
  list = list.map(stepText).filter(function (t, i, a) { return t && a.indexOf(t) === i; }).slice(0, 5);
  return list.length ? list : null;
}

// Snoozed until a later day; on the snoozeUntil day itself it is back.
function isSnoozed(p, today) { return !!p.snoozeUntil && p.snoozeUntil > today; }

// yyyy-mm-dd plus n days.
function addDays(day, n) { return new Date(+new Date(day + 'T12:00:00Z') + n * DAY_MS).toISOString().slice(0, 10); }

function byRecent(a, b) { return +new Date(b.lastTouched || 0) - +new Date(a.lastTouched || 0); }

// A hard date counts from this many days out.
var DUE_SOON_DAYS = 7;
function dueSoon(p, today) { return !!p.dueDate && p.dueDate <= addDays(today, DUE_SOON_DAYS); }

// "by Fri", "by today", "by Dec 20"; once the day has passed, just "date passed" (no guilt words).
function dueLabel(due, today) {
  if (!due) return '';
  if (due < today) return 'date passed';
  if (due === today) return 'by today';
  if (due === addDays(today, 1)) return 'by tomorrow';
  var d = new Date(due + 'T12:00:00Z');
  return 'by ' + (due <= addDays(today, 6) ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]
    : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate());
}

// At most 3. Today's pins come first; the rest are ranked by focusScore. Skipped-today and snoozed projects are left out.
// opts: energy ('low' favours a ready next step), hour (local, 0-23; late in the day also favours one), goals (for the why).
function pickFocus(projects, now, today, opts) {
  opts = opts || {};
  var kept = projects.filter(function (p) { return p.state === 'kept' && p.skipDate !== today && !isSnoozed(p, today); });
  var picked = kept.filter(function (p) { return p.focusDate === today; }).sort(byRecent);
  var rest = kept.filter(function (p) { return picked.indexOf(p) < 0 && focusScore(p, now, today, opts) != null; });
  var score = {};
  rest.forEach(function (p) { score[p.key] = focusScore(p, now, today, opts); });
  rest.sort(function (a, b) { return score[b.key] - score[a.key] || byRecent(a, b); });
  return picked.concat(rest).slice(0, FOCUS_MAX);
}

// How strongly a project asks for today, or null if it isn't a candidate (dormant with no date: that's Going quiet's job).
// Tiers keep the old order (hard date this week > active > cooling); goals, energy and the hour reorder within them.
var LATE_HOUR = 16;
function focusScore(p, now, today, opts) {
  var st = statusFor(p, now), d = daysSince(p.lastTouched, now), s;
  if (dueSoon(p, today)) s = 100 - Math.max(0, daysBetween(today, p.dueDate)) * 5;
  else if (st === 'active') s = 60 - d * 5;
  else if (st === 'cooling') s = 20 + 15 * d / DORMANT_DAYS; // the closer to going quiet, the sooner it gets a turn
  else return null;
  var ready = !!(p.nextStep || nextOf(stepsOf(p)));
  if (opts.energy === 'low') s += ready ? 25 : -10;
  else if (opts.hour >= LATE_HOUR && ready) s += 8; // late in the day, something easy to pick up
  if (p.goal && goalOf(p, opts.goals)) s += 6;
  return s;
}

function daysBetween(a, b) { return Math.round((+new Date(b + 'T12:00:00Z') - +new Date(a + 'T12:00:00Z')) / DAY_MS); }
function goalOf(p, goals) { return (goals || []).filter(function (g) { return g.id === p.goal; })[0] || null; }

// One short, kind line on why a project is in today's focus, or '' when the card already shows why (recent work).
function focusWhy(p, now, today, opts) {
  opts = opts || {};
  var d = daysSince(p.lastTouched, now), g = goalOf(p, opts.goals), ready = p.nextStep || nextOf(stepsOf(p));
  if (p.focusDate === today) return 'You picked this for today';
  if (dueSoon(p, today)) return p.dueDate < today ? 'Its date has passed. Still needed? Change or clear it' : 'Needs to happen ' + dueLabel(p.dueDate, today);
  if (opts.energy === 'low' && ready) return 'Low energy: it has a small step ready';
  if (opts.hour >= LATE_HOUR && ready) return 'Easy to pick up: the next step is ready';
  if (statusFor(p, now) === 'cooling') return (g ? 'Part of ' + g.emoji + ' ' + g.name + '. ' : '') + 'Hasn\'t had a turn in ' + d + ' days';
  if (g) return 'Moves ' + g.emoji + ' ' + g.name + ' forward';
  return ''; // plain recency: the card's "today" / "2d" already says it
}

// Last n activity rows (newest first) for a project, counting merged aliases. Scans from the end and stops early.
function trailFor(p, activity, n) {
  var keys = [p.key].concat(aliasesOf(p)), out = [];
  for (var i = activity.length - 1; i >= 0 && out.length < n; i--) if (keys.indexOf(activity[i].key) >= 0) out.push(activity[i]);
  return out;
}

function decorate(p, now, today) {
  var o = {};
  for (var k in p) o[k] = p[k];
  o.status = statusFor(p, now);
  o.snoozed = isSnoozed(p, today);
  o.due = dueLabel(p.dueDate, today);
  var d = daysSince(p.lastTouched, now);
  o.days = isFinite(d) ? d : null; // never touched; Infinity can't cross google.script.run
  o.steps = stepsOf(p);
  o.nextStep = nextOf(o.steps) ? nextOf(o.steps).text : '';
  return o;
}

// Goals give projects a "why". Their state is gentle on purpose: nothing here ever reads as failing.
var GOAL_MOVING_DAYS = 7, GOAL_RESTING_DAYS = 30;
function goalsView(goals, projects, now) {
  return (goals || []).map(function (g) {
    var mine = projects.filter(function (p) { return p.goal && p.goal === g.id; });
    var ps = mine.filter(function (p) { return p.state === 'kept' || p.state === 'parked'; }).sort(byRecent);
    var d = ps.length ? Math.max(0, daysSince(ps[0].lastTouched, now)) : Infinity, o = {}; // clock skew can give a future time
    for (var k in g) o[k] = g[k];
    o.projects = ps.map(function (p) { return decorate(p, now); });
    o.lastMoved = ps.length ? ps[0].lastTouched : '';
    o.days = isFinite(d) ? d : null; // google.script.run returns null for a whole response holding Infinity
    o.finished = mine.filter(function (p) { return p.state === 'done'; }).length; // finished projects are wins, never "waiting"
    o.state = d <= GOAL_MOVING_DAYS ? 'moving' : d <= GOAL_RESTING_DAYS ? 'resting' : !ps.length && o.finished ? 'finished' : 'waiting';
    return o;
  });
}

// One grapheme (an emoji with its skin tone / ZWJ parts / flag pair), or the default seedling.
function goalEmoji(s) {
  var m = String(s || '').trim().match(/^(?:\p{RI}{2}|.[\p{M}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200d.[\p{M}\p{Emoji_Modifier}]*)*)/u);
  return m && /\p{Extended_Pictographic}|\p{RI}/u.test(m[0]) ? m[0] : '🌱';
}

function buildView(projects, activity, now, today, inbox, goals, opts) {
  var energy = (opts || {}).energy === 'low' ? 'low' : 'normal';
  var fo = { energy: energy, hour: (opts || {}).hour, goals: goals }, focus = pickFocus(projects, now, today, fo);
  var live = projects.filter(function (p) { return p.state !== 'ignored'; });
  var winsByKey = {}, focused = {};
  activity.forEach(function (a) {
    if (+now - +new Date(a.time) > DAY_MS) return;
    var p = findByKey(projects, a.key);
    if (!p || p.state === 'ignored' || p.state === 'detected') return;
    var w = winsByKey[p.key] = winsByKey[p.key] || { name: p.name, details: [] };
    var m = a.source === 'timer' && /^focused (\d+) min$/.exec(a.detail), f = focused[p.key];
    if (m && (f || w.details.length < 5)) { // timer sessions add up into one "focused N min"
      f = focused[p.key] = f || { n: 0, i: w.details.push('') - 1 };
      f.n += +m[1]; w.details[f.i] = 'focused ' + f.n + ' min';
      return;
    }
    if (w.details.indexOf(a.detail) < 0 && w.details.length < 5) w.details.push(a.detail);
  });
  var d = function (p) { return decorate(p, now, today); };
  var done = live.filter(function (p) { return p.state === 'done'; });
  return {
    today: today,
    energy: energy,
    focus: focus.map(function (p) { var o = d(p); o.why = focusWhy(p, now, today, fo); return o; }),
    // everything that could be in focus was set aside today (not today / snooze): Today says so kindly
    cleared: !focus.length && projects.some(function (p) { return p.state === 'kept' && (p.skipDate === today || isSnoozed(p, today)); }),
    projects: live.filter(function (p) { return p.state !== 'detected' && p.state !== 'done'; }).sort(byRecent).map(d),
    detected: live.filter(function (p) { return p.state === 'detected'; }).sort(byRecent).map(d),
    quiet: live.filter(function (p) { return statusFor(p, now) === 'dormant' && focus.indexOf(p) < 0 && !isSnoozed(p, today); }).sort(byRecent).map(d), // revived today = not quiet
    wins: Object.keys(winsByKey).map(function (k) { return winsByKey[k]; }),
    finished: done.slice().sort(function (a, b) { return String(b.doneDate || '').localeCompare(String(a.doneDate || '')); }).map(d),
    stirred: done.filter(function (p) { return p.stirred === 'yes'; }).map(d),
    inbox: (inbox || []).filter(function (i) { return i.state === 'open'; }).reverse(), // newest first
    goals: goalsView(goals, projects, now)
  };
}

function digestText(v, url) {
  var L = [];
  L.push('TODAY\'S FOCUS (pick one and start small)');
  if (!v.focus.length) L.push('  Nothing active. Pick one from "Going quiet" below.');
  v.focus.forEach(function (p) {
    L.push('  • ' + p.name + (p.due ? ' (' + p.due + ')' : '') + (p.nextStep ? ' → next: ' + p.nextStep : p.leftOff ? ' (left off: ' + p.leftOff + ')' : ''));
  });
  if (v.wins.length) {
    L.push('', 'DONE IN THE LAST 24 HOURS');
    v.wins.forEach(function (w) { L.push('  ✓ ' + w.name + ': ' + w.details.join('; ')); });
  }
  var fin = (v.finished || []).filter(function (p) { return p.doneDate && (+new Date(v.today) - +new Date(p.doneDate)) / DAY_MS < 7; });
  if (fin.length) L.push('', 'FINISHED THIS WEEK', '  ★ ' + fin.map(function (p) { return p.name; }).join(', '));
  if (v.quiet.length) {
    L.push('', 'GOING QUIET (revive or park, no guilt either way)');
    v.quiet.slice(0, 5).forEach(function (p) {
      L.push('  • ' + p.name + ': ' + (p.days == null ? 'no activity yet' : p.days + ' days') + (p.leftOff ? ' (left off: ' + p.leftOff + ')' : ''));
    });
  }
  var waiting = (v.goals || []).filter(function (g) { return g.state === 'waiting' && g.projects.some(function (p) { return p.state === 'kept'; }); })[0];
  if (waiting) L.push('', 'A goal that\'s been resting: ' + waiting.emoji + ' ' + waiting.name);
  if (v.detected.length) L.push('', v.detected.length + (v.detected.length === 1 ? ' new project' : ' new projects') + ' spotted. Keep or ignore them in the app.');
  if (url) L.push('', url);
  return {
    subject: 'Today: ' + (v.focus.map(function (p) { return p.name; }).join(', ') || 'pick a focus'),
    text: L.join('\n'),
    push: (v.focus.length ? 'Focus: ' + v.focus.map(function (p) { return p.name; }).join(', ') : 'No focus yet') +
      (v.quiet.length ? '. Going quiet: ' + v.quiet.slice(0, 3).map(function (p) { return p.name; }).join(', ') : '')
  };
}

// ---------- calendar sync ----------
// A focus block's text. The last line tags it with the project key, so the hourly sync can find it again.
function blockText(p, url, tag) {
  var open = (p.steps || []).filter(function (s) { return !s.done; }).map(function (s) { return s.text; });
  var L = [open.length ? 'Next: ' + open[0] : 'Left off: ' + (p.leftOff || '?')];
  if (open.length > 1) L.push('Then: ' + open.slice(1, 4).join('; ') + (open.length > 4 ? ' (+' + (open.length - 4) + ' more)' : ''));
  L.push(url, tag + ' ' + p.key);
  return { title: '🎯 ' + p.name, description: L.join('\n') };
}

// What to change on today's calendar so the blocks match the plan.
//   want: [{key, title, description, at}] focus projects with their preferred start; ours: our blocks already there
//   [{key, start, end, title, description, ev}]; busy: other events [{start, end}]; made: keys that got a block today.
// Blocks keep where the user moved them; a block the user deleted (in made, not in ours) is never made again;
// a block that hasn't started is removed once its project leaves the plan. A taken slot moves to the next free
// 15 minutes before dayEnd, never into the past. Returns {create, update, remove}.
var SLOT_MS = 15 * 60000;
function planBlocks(want, ours, busy, made, now, mins, dayEnd) {
  var out = { create: [], update: [], remove: [] }, len = mins * 60000, taken = busy.slice();
  var keys = want.map(function (w) { return w.key; });
  ours.forEach(function (o) {
    var w = want[keys.indexOf(o.key)];
    if (!w) { if (+o.start > +now) out.remove.push(o); else taken.push(o); return; }
    taken.push(o);
    if (+o.end > +now && (o.title !== w.title || o.description !== w.description)) out.update.push({ ev: o.ev, title: w.title, description: w.description });
  });
  var free = function (t) { return !taken.some(function (b) { return +b.start < t + len && +b.end > t; }); };
  var soon = Math.ceil(+now / SLOT_MS) * SLOT_MS;
  want.forEach(function (w) {
    if (made.indexOf(w.key) >= 0 || ours.some(function (o) { return o.key === w.key; })) return;
    var last = Math.max(+dayEnd, +w.at + len); // a focus time the user set after dayEnd still counts
    for (var t = Math.max(+w.at, soon); t + len <= last; t += SLOT_MS) if (free(t)) {
      var b = { key: w.key, title: w.title, description: w.description, start: new Date(t), end: new Date(t + len) };
      out.create.push(b); taken.push(b); return;
    }
  });
  return out;
}

// ---------- backend hardening ----------
var PC_MAX_ITEMS = 500, CLOCK_SKEW_MS = 5 * 60000, KEEP_ACTIVITY_DAYS = 180, ALERT_AFTER_RUNS = 3;

// Windows agent items -> activities. A bad batch gets {error}; bad single items (no name, bad or future time) are skipped.
function cleanPcItems(items, now) {
  if (items == null) items = [];
  if (Object.prototype.toString.call(items) !== '[object Array]') return { error: 'items must be a list' };
  if (items.length > PC_MAX_ITEMS) return { error: 'too many items (max ' + PC_MAX_ITEMS + ' per request)' };
  var acts = [];
  items.forEach(function (i) {
    if (!i || typeof i !== 'object') return;
    var t = +new Date(i.time), raw = String(i.name == null ? '' : i.name), name = raw.trim().slice(0, 100);
    if (!name || !t || t > +now + CLOCK_SKEW_MS) return; // NaN and 0 are falsy
    // key built as before (untrimmed), so existing PC projects keep matching
    acts.push({ time: new Date(t).toISOString(), source: 'pc', key: 'pc:' + raw.toLowerCase().slice(0, 260), name: name,
      detail: 'edited ' + String(i.file == null ? '' : i.file).slice(0, 200), link: '' });
  });
  return { acts: acts, skipped: items.length - acts.length };
}

// Text that Sheets would run as a formula is stored with a leading apostrophe; fromCell undoes it on read.
function toCell(v) { return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v; }
function fromCell(s) { return /^'[=+\-@]/.test(s) ? s.slice(1) : s; }

// How many leading Activity rows (appended in time order) are older than `days`. Only a prefix, so they can be deleted in place.
function oldPrefix(rows, now, days) {
  var cut = +now - days * DAY_MS, n = 0;
  while (n < rows.length && +new Date(rows[n].time) < cut) n++;
  return n;
}

// One email when a source has not worked for ALERT_AFTER_RUNS runs in a row; null otherwise.
function sourceAlert(source, runs, err) {
  if (runs !== ALERT_AFTER_RUNS) return null;
  var hint = source === 'github' ? 'Check GITHUB_USER and GITHUB_TOKEN in Script Properties (tokens can expire).'
    : 'Open the Apps Script editor and run setup() once, so Google can ask for access again.';
  return {
    subject: 'Breadcrumbs could not read ' + source + ' lately',
    text: 'Breadcrumbs has not been able to read ' + source + ' for the last ' + runs + ' hourly runs. ' +
      'It keeps trying every hour on its own.\n\n' +
      'What it said: ' + String(err).slice(0, 500) + '\n\nTry this: ' + hint + '\n\nYou will not get this email again until it has worked once.'
  };
}

// ---------- rhythms: evening wrap-up, weekly review, quiet days ----------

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

// The evening plan's step goes on top of the project's checklist; the steps already there stay, just after it.
function planStep(p, text, now) {
  stepAction(p, 'step-add', text, now);
  var steps = stepsOf(p), s = steps[steps.length - 1];
  if (s && !s.done && s.text === stepText(text)) stepAction(p, 'step-top', s.id, now);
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
    if (p && p.state !== 'ignored' && p.state !== 'detected' && p.state !== 'done') counts[p.key] = (counts[p.key] || 0) + 1;
  });
  var wins = projects.filter(function (p) { return counts[p.key]; }).sort(function (a, b) { return counts[b.key] - counts[a.key]; });
  var finished = projects.filter(function (p) { return p.state === 'done' && p.doneDate > addDays(today, -7); });
  // shortcut: "new" = still waiting in the New tab and touched this week; a project kept the same week shows as a win instead.
  var found = projects.filter(function (p) { return p.state === 'detected' && +new Date(p.lastTouched || 0) > +weekAgo; });
  var quiet = projects.filter(function (p) { return statusFor(p, now) === 'dormant' && statusFor(p, weekAgo) !== 'dormant' && !isSnoozed(p, today); });
  var picks = pickFocus(projects, now, addDays(today, 1)); // as of tomorrow: today's "not today" doesn't count against next week
  var L = [];
  if (finished.length) {
    L.push('FINISHED THIS WEEK 🎉');
    finished.forEach(function (p) { L.push('  ★ ' + p.name); });
    L.push('');
  }
  if (wins.length) {
    L.push('WINS THIS WEEK', 'You touched ' + wins.length + (wins.length === 1 ? ' project' : ' projects') + ' this week. Nice.');
    wins.forEach(function (p) { L.push('  ✓ ' + p.name + ' (' + counts[p.key] + (counts[p.key] === 1 ? ' update' : ' updates') + ')'); });
  } else if (!finished.length) L.push('A quiet week. That\'s allowed. Rest counts too.');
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
    subject: wins.length ? 'Your week: you touched ' + wins.length + (wins.length === 1 ? ' project' : ' projects')
      : finished.length ? 'Your week: you finished ' + finished.map(function (p) { return p.name; }).join(', ') : 'Your week: a quiet one, and that\'s fine',
    text: L.join('\n')
  };
}

// Release tags like "v1.10.0" vs this copy's "1.9.2": compared number by number, so 1.10 is newer than 1.9.
function isNewer(tag, version) {
  var a = String(tag || '').replace(/^v/i, '').split('.'), b = String(version || '').replace(/^v/i, '').split('.');
  for (var i = 0; i < Math.max(a.length, b.length); i++) {
    var d = (parseInt(a[i], 10) || 0) - (parseInt(b[i], 10) || 0);
    if (d) return d > 0;
  }
  return false;
}

// "Report a problem": version, switches and source health only. No project names, steps, tokens or keys.
function diagnosticText(o) {
  var s = o.settings || {}, on = function (b) { return b ? 'on' : 'off'; };
  var lines = ['Breadcrumbs ' + o.version + (o.latest ? ' (newest: ' + o.latest + ')' : ''), 'Time zone: ' + o.tz,
    'Sources read up to: ' + (o.lastRun || 'never'),
    'Email ' + on(s.email) + ', push ' + on(s.push) + ', blocks ' + on(s.blocks) + ', AI ideas ' + on(s.aiSteps) +
      ', GitHub token ' + (o.hasToken ? 'saved' : 'none') + ', evening ' + (s.eveningHour == null ? 'off' : s.eveningHour + ':00'),
    'Sources:'];
  ['github', 'drive', 'gmail', 'calendar', 'pc'].forEach(function (id) {
    var x = (o.status || {})[id];
    lines.push('  ' + id + ': ' + (!x ? 'not run' : x.ok ? 'ok at ' + x.at : 'failing since ' + x.at + (x.fails ? ' (' + x.fails + ' runs)' : '') + ': ' + x.error));
  });
  return lines.join('\n');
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

  applyActivity(R, { time: ago(0), source: 'timer', key: 'gh:x', detail: 'focused 5 min' });
  assert(R[0].leftOff === 'edited doc' && R[0].lastTouched === ago(0), 'timer touches but keeps left-off');
  R[0].leftOff = '';
  applyActivity(R, { time: ago(0), source: 'timer', key: 'gh:x', detail: 'focused 5 min' });
  assert(R[0].leftOff === 'focused 5 min', 'timer fills an empty left-off');
  assert(sessionMinutes(5) === 5 && sessionMinutes('25') === 25 && sessionMinutes(4.6) === 5, 'session minutes');
  assert(sessionMinutes(999) === 240 && sessionMinutes(0.4) === 0 && sessionMinutes(-3) === 0 && sessionMinutes('x') === 0, 'session minutes capped, junk ignored');

  R[0].state = 'parked';
  applyActivity(R, { time: ago(0), source: 'pc', key: 'gh:x', detail: 'y' });
  assert(R[0].state === 'kept', 'touching a parked project revives it');

  var v = buildView(Q.concat(P), [{ time: ago(0.5), key: 'a', detail: 'did thing' }, { time: ago(2), key: 'b', detail: 'old' }], now, '2026-12-04');
  assert(v.wins.length === 1 && v.wins[0].name === 'a', 'wins = last 24h only');
  var tv = buildView(Q, [{ time: ago(0.3), source: 'timer', key: 'a', detail: 'focused 5 min' }, { time: ago(0.2), key: 'a', detail: 'did thing' },
    { time: ago(0.1), source: 'timer', key: 'a', detail: 'focused 5 min' }], now, '2026-12-04');
  assert(tv.wins[0].details.join() === 'focused 10 min,did thing', 'timer minutes add up per project; got ' + tv.wins[0].details);
  assert(v.quiet.length === 0, 'dormant but revived/pinned today is not quiet');
  Q[4].focusDate = '';
  var v2 = buildView(Q, [], now, '2026-12-04');
  assert(v2.quiet.length === 1 && v2.quiet[0].name === 'e', 'quiet = dormant');
  assert(v2.inbox.length === 0, 'inbox defaults to empty');

  var na = newActs([{ time: ago(1), source: 'gmail', detail: 'email: x', link: 'l' }, { time: ago(1), source: 'gmail', detail: 'email: x', link: 'l' }, { time: ago(0), source: 'drive', detail: 'd' }],
    [{ time: ago(0), source: 'drive', key: 'k', detail: 'd', link: '' }]);
  assert(na.length === 1 && na[0].source === 'gmail', 'newActs drops repeats within a batch and rows already logged');
  var pc = cleanPcItems([{ name: 'Robot', file: 'a.py', time: ago(0) }, { name: 'X', time: 'nope' }, { name: 'Y', time: new Date(+now + DAY_MS).toISOString() },
    { name: 'Z', time: new Date(+now + 60000).toISOString() }, { time: ago(0) }, null], now);
  assert(pc.acts.length === 2 && pc.skipped === 4 && pc.acts[0].key === 'pc:robot' && pc.acts[1].name === 'Z', 'pc items: bad/future skipped, small skew ok');
  assert(cleanPcItems(new Array(501), now).error && cleanPcItems('x', now).error && cleanPcItems(undefined, now).acts.length === 0, 'pc batch limits');
  assert(cleanPcItems([{ name: new Array(300).join('n'), file: new Array(900).join('f'), time: ago(0) }], now).acts[0].detail.length === 207, 'pc fields capped');
  assert(toCell('=1+1') === "'=1+1" && toCell('-x') === "'-x" && toCell('ok') === 'ok' && toCell(5) === 5, 'formula text escaped');
  ['=HYPERLINK("x")', '+1', '@a', 'plain'].forEach(function (s) { assert(fromCell(toCell(s)) === s, 'cell round trip ' + s); });
  assert(oldPrefix([{ time: ago(181) }, { time: ago(179) }, { time: ago(200) }], now, 180) === 1, 'prune takes the old prefix at 180 days');
  assert(!sourceAlert('gmail', 2, 'e') && sourceAlert('gmail', 3, 'e').text.indexOf('setup()') >= 0 && !sourceAlert('gmail', 4, 'e'), 'alert once, on run 3');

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
  W[1].snoozeUntil = addDays('2026-12-04', 3);
  W.push({ key: 'w5', name: 'Shipped', state: 'done', doneDate: '2026-12-01', lastTouched: ago(3) }, { key: 'w6', name: 'Old win', state: 'done', doneDate: '2026-11-20' });
  var wk2 = weeklyText(W, [{ time: ago(3), key: 'w5' }], now, '2026-12-04');
  assert(wk2.text.indexOf('Faded') < 0, 'weekly skips snoozed projects');
  assert(/FINISHED THIS WEEK.*\n  ★ Shipped\n/.test(wk2.text) && wk2.text.indexOf('Old win') < 0 && wk2.subject === 'Your week: you finished Shipped', 'weekly celebrates finished: ' + wk2.subject);
  var ps = { key: 'p', nextStep: '', steps: JSON.stringify([{ id: '1', text: 'old step', done: false, doneAt: '' }]) };
  planStep(ps, '  open the file ', now);
  assert(stepsOf(ps).map(function (s) { return s.text; }).join() === 'open the file,old step' && ps.nextStep === 'open the file', 'plan step goes first, old step kept');
  var M = [{ key: 'me:learn-piano', name: 'x', aliases: '', state: 'kept' }];
  assert(uniqueKey(M, 'Learn Piano!') === 'me:learn-piano-2', 'manual key is unique');
  assert(uniqueKey(M, '学习') === 'me:project', 'non-latin name still gets a key');
  var mp = addManual(M, '  Learn piano  ', now);
  assert(mp && mp.key === 'me:learn-piano-2' && mp.state === 'kept' && statusFor(mp, now) === 'active', 'manual project is kept and active');
  assert(addManual(M, '   ', now) === null && M.length === 2, 'empty name adds nothing');
  assert(addManual(M, new Array(200).join('a'), now).name.length === 80, 'name capped at 80');
  applyActivity(M, { time: ago(0), source: 'pc', key: 'pc:learn piano', name: 'Learn piano', detail: 'edited scales.txt' });
  assert(M.length === 3 && findByKey(M, 'pc:learn piano') === mp && mp.state === 'kept', 'collector with the same name joins the manual project');

  var I = [{ id: '1', text: 'call the vet', state: 'open' }, { id: '2', text: 'buy strings', state: 'open' }, { id: '3', text: 'old', state: 'done' }];
  assert(buildView(M, [], now, '2026-12-04', I).inbox.map(function (i) { return i.id; }).join() === '2,1', 'inbox = open thoughts, newest first');
  assert(applyInbox(M, I[0], 'project', '', now) && I[0].state === 'done' && findByKey(M, 'me:call-the-vet').state === 'kept', 'thought becomes a project');
  assert(!applyInbox(M, I[0], 'done', '', now), 'a done thought cannot be used twice');
  assert(!applyInbox(M, I[1], 'attach', 'nope', now) && I[1].state === 'open', 'attach to a missing project does nothing');
  assert(applyInbox(M, I[1], 'attach', mp.key, now) && mp.nextStep === 'buy strings', 'thought becomes a next step');
  assert(applyInbox(M, { id: '5', text: 'tune it', state: 'open' }, 'attach', mp.key, now) && mp.nextStep === 'buy strings' && stepsOf(mp).length === 2, 'attaching keeps the current next step and adds a step');
  assert(!applyInbox(M, { id: '4', text: 'x', state: 'open' }, 'bogus', '', now), 'unknown action does nothing');
  assert(digestText(v, 'u').text.indexOf('✓ a: did thing') >= 0, 'digest lists wins');
  assert(digestText(v, 'u').text.indexOf('FINISHED') < 0, 'no finished line when nothing finished');

  // flexible day: not today, snooze, low energy (Q: a active, b/c/d cooling, e dormant)
  var TD = '2026-12-04', names = function (ps) { return ps.map(function (p) { return p.name; }).join(); };
  Q[0].skipDate = TD;
  assert(names(pickFocus(Q, now, TD)) === 'd,c,b', 'not today swaps in the next one; got ' + names(pickFocus(Q, now, TD)));
  Q[0].skipDate = '2026-12-03';
  assert(names(pickFocus(Q, now, TD)) === 'a,d,c', 'yesterday\'s skip is forgotten');
  Q[4].focusDate = TD; Q[4].skipDate = TD; // pinned + not today (act also clears the pin)
  assert(names(pickFocus(Q, now, TD)) === 'a,d,c', 'not today beats a pin');
  Q[4].focusDate = ''; Q[4].skipDate = '';
  Q[4].snoozeUntil = addDays(TD, 7); Q[3].snoozeUntil = addDays(TD, 3);
  assert(addDays(TD, 30) === '2027-01-03', 'addDays crosses a year');
  var v3 = buildView(Q, [], now, TD);
  assert(v3.quiet.length === 0 && names(v3.focus) === 'a,c,b' && !v3.cleared, 'snooze hides from quiet and focus; got ' + names(v3.focus));
  assert(v3.projects.filter(function (p) { return p.snoozed; }).length === 2, 'snoozed projects stay on the list, flagged');
  assert(digestText(v3).text.indexOf('GOING QUIET') < 0, 'digest skips snoozed');
  assert(buildView(Q, [], now, addDays(TD, 7)).quiet.length === 1, 'snooze expires on its date');
  Q[3].snoozedAt = ago(0.5);
  applyActivity(Q, { time: ago(1), source: 'pc', key: 'd', detail: 'from before the snooze' });
  assert(Q[3].snoozeUntil !== '', 'activity from before the snooze keeps it');
  applyActivity(Q, { time: ago(0), source: 'pc', key: 'd', detail: 'woke up' });
  assert(Q[3].snoozeUntil === '', 'activity clears a snooze');
  Q[4].snoozeUntil = '';
  Q[2].nextStep = 'open the doc';
  var lo = buildView(Q, [], now, TD, null, null, { energy: 'low' });
  assert(lo.energy === 'low' && lo.focus[0].name === 'c', 'low energy puts an open next step first; got ' + names(lo.focus));
  assert(buildView(Q, [], now, TD).energy === 'normal', 'energy defaults to normal');
  var CD = [{ key: 'x', name: 'x', state: 'kept', lastTouched: ago(1), skipDate: TD }, { key: 'y', name: 'y', state: 'kept', lastTouched: ago(5), snoozeUntil: addDays(TD, 3) }];
  assert(buildView(CD, [], now, TD).cleared, 'all set aside = cleared deck');
  assert(!buildView([], [], now, TD).cleared, 'nothing kept is not a cleared deck');
  Q[2].nextStep = '';

  var DD = '2026-12-04', D = [{ key: 'a', name: 'a', state: 'kept', lastTouched: ago(0) }, { key: 'b', name: 'b', state: 'kept', lastTouched: ago(1) },
    { key: 'c', name: 'c', state: 'kept', lastTouched: ago(2) }, { key: 'r', name: 'rent', state: 'kept', lastTouched: ago(20), dueDate: '2026-12-08' },
    { key: 'f', name: 'far', state: 'kept', lastTouched: ago(20), dueDate: '2026-12-30' }];
  assert(buildView(D, [], now, DD).quiet.map(function (p) { return p.name; }).join() === 'far', 'in focus = not in Going quiet');
  assert(pickFocus(D, now, DD).map(function (p) { return p.name; }).join() === 'rent,a,b', 'a hard date this week rises; a far one does not');
  D[3].skipDate = DD;
  assert(pickFocus(D, now, DD)[0].name === 'a', 'not today still wins over a date');
  assert(dueLabel('2026-12-08', DD) === 'by Tue' && dueLabel('2026-12-04', DD) === 'by today' && dueLabel('2026-12-05', DD) === 'by tomorrow' &&
    dueLabel('2026-12-30', DD) === 'by Dec 30' && dueLabel('2026-12-01', DD) === 'date passed' && dueLabel('', DD) === '', 'due labels');
  assert(digestText(buildView([D[4]], [], now, DD)).text.indexOf('far (by Dec 30)') < 0, 'far date not in focus');
  var Z = [{ key: 'x', name: 'x', state: 'kept', lastTouched: ago(0) }, { key: 'y', name: 'y', state: 'kept', lastTouched: ago(1), goal: 'g1', nextStep: 'tune' },
    { key: 'z', name: 'z', state: 'kept', lastTouched: ago(5) }, { key: 'w', name: 'w', state: 'kept', lastTouched: ago(12), goal: 'g1' }];
  var ZG = [{ id: 'g1', name: 'Make music', emoji: '🎸' }], zn = function (o) { return pickFocus(Z, now, DD, o).map(function (p) { return p.name; }).join(); };
  assert(zn({}) === 'x,y,w', 'plain: active by recency, then the cooling one nearest quiet; got ' + zn({}));
  assert(zn({ hour: 20 }) === 'y,x,w', 'late in the day a ready step rises within its tier; got ' + zn({ hour: 20 }));
  var zv = buildView(Z, [], now, DD, null, ZG, { hour: 9 });
  assert(zv.focus.map(function (p) { return p.why; }).join('|') === 'Moves 🎸 Make music forward||Part of 🎸 Make music. Hasn\'t had a turn in 12 days', 'why lines: ' + zv.focus.map(function (p) { return p.why; }).join('|'));
  D[3].skipDate = '';
  assert(buildView(D, [], now, DD).focus[0].why === 'Needs to happen by Tue', 'why: date');
  assert(!/overdue|behind|failed|should/i.test(zv.focus.map(function (p) { return p.why; }).join()), 'why lines stay kind');
  // finishing: done leaves focus/quiet/projects, shows in finished (newest first), Gmail/Calendar never touch it
  var F = [{ key: 'gh:f', name: 'fin', aliases: 'pc:f', state: 'done', doneDate: '2026-12-02', lastTouched: ago(1), focusDate: '2026-12-04' },
           { key: 'gh:g', name: 'old', aliases: '', state: 'done', doneDate: '2026-11-01', lastTouched: ago(40) },
           { key: 'gh:h', name: 'live', aliases: '', state: 'kept', lastTouched: ago(1) }];
  assert(statusFor(F[0], now) === 'done', 'status done');
  assert(pickFocus(F, now, '2026-12-04').length === 1, 'done never in focus, even pinned');
  var vf = buildView(F, [], now, '2026-12-04');
  assert(vf.focus.length === 1 && vf.quiet.length === 0 && vf.projects.length === 1, 'done out of focus, quiet, projects');
  assert(vf.finished.map(function (p) { return p.name; }).join() === 'fin,old' && vf.stirred.length === 0, 'finished newest first');
  assert(matchProject('notes on fin and old', F) === null, 'gmail/calendar never match done');
  var dt = digestText(vf, '').text;
  assert(dt.indexOf('FINISHED THIS WEEK') >= 0 && dt.indexOf('fin') >= 0 && dt.indexOf('old') < 0, 'digest lists only this week\'s finishes');
  var fp = applyActivity(F, { time: ago(0), source: 'pc', key: 'pc:f', name: 'fin', detail: 'edited x' });
  assert(fp === F[0] && fp.state === 'done' && fp.stirred === 'yes' && fp.leftOff === 'edited x', 'activity on done stirs it but keeps it done');
  var vs = buildView(F, [], now, '2026-12-04');
  assert(vs.stirred.length === 1 && vs.stirred[0].key === 'gh:f' && vs.focus.length === 1, 'stirred listed, still not in focus');
  var T = [{ key: 'gh:f', detail: '1' }, { key: 'x', detail: 'no' }, { key: 'pc:f', detail: '2' }, { key: 'gh:f', detail: '3' }];
  assert(trailFor(F[0], T, 2).map(function (a) { return a.detail; }).join() === '3,2', 'trail newest first, aliases count, capped');

  var ss = starterSteps({ key: 'gh:x', name: 'X', leftOff: 'commit: add login', steps: JSON.stringify([{ id: '1', text: 'Open the repo', done: true }]) });
  assert(ss[0] === 'Look at where you left off: add login' && ss.indexOf('Open the repo') < 0 && ss.length === 4, 'starter steps: ' + ss);
  assert(starterSteps({ key: 'me:y', name: 'Y' })[0] === 'Open whatever this project lives in', 'starter steps, no trail');
  assert(cleanSuggestions({ steps: [' a ', 'a', '', 'b'] }).join() === 'a,b' && cleanSuggestions({}) === null && cleanSuggestions({ steps: [''] }) === null, 'clean AI suggestions');
  // micro-steps
  var S = { nextStep: 'open the file' };
  assert(stepsOf(S).length === 1 && stepsOf(S)[0].text === 'open the file', 'old nextStep migrates to first step');
  assert(stepsOf({ steps: '{bad json', nextStep: '' }).length === 0 && stepsOf({ steps: '{"a":1}' }).length === 0, 'bad steps json -> []');
  assert(stepsOf({ steps: '[]', nextStep: 'stale' }).length === 0, 'an emptied list stays empty');
  stepAction(S, 'step-add', 'write intro'); stepAction(S, 'step-add', '  send  it  ');
  assert(S.nextStep === 'open the file' && stepsOf(S).map(function (x) { return x.text; }).join('|') === 'open the file|write intro|send it', 'add appends, trims');
  assert(stepsOf(S).map(function (x) { return x.id; }).join() === '1,2,3', 'ids unique');
  assert(stepsOf({ steps: '[{"id":"1","text":"a"},{"id":"1","text":"b"},{"text":"c"}]' }).map(function (x) { return x.id; }).join() === '1,2,3', 'duplicate/missing ids repaired');
  assert(stepAction(S, 'step-done', '1', now) === 'open the file' && S.nextStep === 'write intro', 'done -> next one up');
  assert(stepsOf(S)[0].doneAt === now.toISOString(), 'doneAt set');
  stepAction(S, 'step-top', '3');
  assert(S.nextStep === 'send it' && stepsOf(S)[0].id === '3', 'do first moves to top');
  stepAction(S, 'step-edit', { id: '3', text: 'send it today' });
  assert(S.nextStep === 'send it today', 'edit');
  assert(stepAction(S, 'step-done', { id: '1', done: true }, now) === '' && stepsOf(S)[1].done, 'explicit done on a done step is a no-op, no second win');
  assert(stepAction(S, 'step-done', '1', now) === '' && !stepsOf(S)[1].done, 'ticking again undoes, no win');
  stepAction(S, 'step-del', '3');
  assert(stepsOf(S).length === 2 && S.nextStep === 'open the file', 'delete');
  stepAction(S, 'note', 'open the folder');
  assert(S.nextStep === 'open the folder' && stepsOf(S).length === 2, 'note edits the next step');
  var E = {}; stepAction(E, 'note', 'first');
  assert(E.nextStep === 'first' && stepsOf(E).length === 1, 'note on empty adds');
  stepAction(E, 'note', ''); assert(E.nextStep === '' && stepsOf(E).length === 0, 'empty note deletes it, no re-migration');
  var F = {}; for (var i = 0; i < 35; i++) stepAction(F, 'step-add', 'x' + i + new Array(300).join('y'));
  assert(stepsOf(F).length === STEPS_MAX && stepsOf(F)[0].text.length === STEP_LEN, 'capped at 30 steps, 200 chars');
  stepAction(F, 'step-done', '1', now); stepAction(F, 'step-add', 'room');
  assert(stepsOf(F).length === STEPS_MAX && stepsOf(F)[STEPS_MAX - 1].text === 'room', 'full list drops oldest done step to make room');
  assert(decorate({ nextStep: 'a' }, now).steps.length === 1, 'view carries parsed steps');

  var G = [{ id: 'g1', name: 'Make music', emoji: '🎸' }, { id: 'g2', name: 'Home', emoji: '🏡' }, { id: 'g3', name: 'Someday', emoji: '🌱' }];
  var GP = [{ key: 'm1', name: 'm1', state: 'kept', goal: 'g1', lastTouched: ago(40) }, { key: 'm2', name: 'm2', state: 'kept', goal: 'g1', lastTouched: ago(2) },
            { key: 'h1', name: 'h1', state: 'kept', goal: 'g2', lastTouched: ago(20) }, { key: 'x', name: 'x', state: 'ignored', goal: 'g3', lastTouched: ago(0) }];
  var gv = goalsView(G, GP, now);
  assert(gv[0].state === 'moving' && gv[0].days === 2 && gv[0].projects.length === 2 && gv[0].projects[0].key === 'm2', 'goal moving, newest project first');
  assert(gv[1].state === 'resting' && gv[2].state === 'waiting' && gv[2].projects.length === 0, 'resting <=30d; ignored projects do not count, no projects = waiting');
  var gd = goalsView(G, GP.concat([{ key: 'd', name: 'd', state: 'done', goal: 'g3', lastTouched: ago(90) }]), now);
  assert(gd[2].state === 'finished' && gd[2].finished === 1 && gd[2].projects.length === 0, 'done projects count as finished, not waiting');
  GP[1].lastTouched = ago(31);
  assert(goalsView(G, GP, now)[0].state === 'waiting', 'waiting > 30d');
  assert(buildView(GP, [], now, '2026-12-04').goals.length === 0, 'goals optional in buildView');
  assert(goalsView([{ id: 'g9', name: 'new' }], [], now)[0].days === null, 'a goal with no projects has days null, not Infinity (google.script.run cannot send it)');
  var dg = buildView(GP, [], now, '2026-12-04', null, G);
  assert(digestText(dg).text.indexOf('A goal that\'s been resting: 🎸 Make music') >= 0, 'digest names a waiting goal with kept projects');
  assert(digestText(dg).text.indexOf('Someday') < 0, 'goal with no projects is not mentioned');
  assert(goalEmoji('🎸 music') === '🎸' && goalEmoji('👩🏽‍💻x') === '👩🏽‍💻' && goalEmoji('🇺🇸🇨🇦') === '🇺🇸' && goalEmoji(' ') === '🌱' && goalEmoji('music') === '🌱' &&
    goalEmoji('🏴󠁧󠁢󠁥󠁮󠁧󠁿') === '🏴󠁧󠁢󠁥󠁮󠁧󠁿', 'goalEmoji keeps one emoji grapheme');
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
  assert(cleanSettings(with_({ bodyDoubleUrl: ' https://www.focusmate.com ' })).bodyDoubleUrl === 'https://www.focusmate.com' && c.bodyDoubleUrl === '', 'body-double link');
  assert(rejects({ bodyDoubleUrl: 'javascript:alert(1)' }) && rejects({ bodyDoubleUrl: 'focusmate.com' }), 'body-double link must be http(s)');
  var H = function (hm) { return new Date('2026-12-04T' + hm + ':00Z'); }, W = function (key, hm) { return { key: key, title: key, description: 'd', at: H(hm) }; };
  var O = function (key, hm, end) { return { key: key, start: H(hm), end: H(end), title: key, description: 'd', ev: key }; };
  var pb = planBlocks([W('a', '10:00'), W('b', '14:00')], [], [{ start: H('13:30'), end: H('14:20') }], [], H('07:00'), 45, H('21:00'));
  assert(pb.create.map(function (b) { return b.key + b.start.toISOString().slice(11, 16); }).join() === 'a10:00,b14:30', 'blocks go to the preferred slot or the next free one');
  pb = planBlocks([W('a', '10:00')], [], [], [], H('15:07'), 45, H('21:00'));
  assert(pb.create[0].start.toISOString().slice(11, 16) === '15:15', 'a missed slot moves to the next quarter hour, never the past');
  pb = planBlocks([W('a', '10:00')], [], [{ start: H('00:00'), end: H('23:59') }], [], H('07:00'), 45, H('21:00'));
  assert(!pb.create.length, 'no free time, no block');
  pb = planBlocks([W('a', '10:00'), W('b', '14:00')], [O('a', '11:00', '11:45'), O('c', '16:00', '16:45'), O('d', '08:00', '08:45')], [], ['b'], H('09:00'), 45, H('21:00'));
  assert(!pb.create.length, 'a moved block stays, a deleted one is not remade');
  assert(pb.remove.map(function (o) { return o.key; }).join() === 'c', 'future blocks leave with their project; past ones stay');
  pb = planBlocks([{ key: 'a', title: 'a', description: 'new', at: H('10:00') }], [O('a', '11:00', '11:45')], [], [], H('09:00'), 45, H('21:00'));
  assert(pb.update.length === 1 && pb.update[0].description === 'new', 'block text follows the steps');
  pb = planBlocks([W('a', '10:00'), W('b', '10:00')], [], [], [], H('07:00'), 60, H('21:00'));
  assert(pb.create[1].start.toISOString().slice(11, 16) === '11:00', 'new blocks never overlap each other');
  var bt = blockText({ key: 'gh:x', name: 'X', steps: [{ text: 's1', done: true }, { text: 's2' }, { text: 's3' }], leftOff: 'l' }, 'U', '#bc');
  assert(bt.title === '🎯 X' && bt.description === 'Next: s2\nThen: s3\nU\n#bc gh:x', 'block text: ' + bt.description);
  assert(blockText({ key: 'k', name: 'K', steps: [], leftOff: '' }, 'U', '#bc').description === 'Left off: ?\nU\n#bc k', 'no steps: left off');
  assert(cleanSettings(ok).eveningHour === null && cleanSettings(with_({ eveningHour: '18', weekly: true })).eveningHour === 18 && rejects({ eveningHour: 24 }), 'evening hour, blank = off');
  assert(isNewer('v1.10.0', '1.9.2') && isNewer('1.0.1', '1.0') && !isNewer('v1.0.0', '1.0.0') && !isNewer('v0.9', '1.0.0') && !isNewer('', '1.0.0'), 'version compare');
  var dg = diagnosticText({ version: '1.0.0', tz: 'Europe/Paris', settings: { email: true, eveningHour: null },
    status: { drive: { ok: false, at: 'T', error: 'Quota', fails: 2 }, gmail: { ok: true, at: 'T' } } });
  assert(/drive: failing since T \(2 runs\): Quota/.test(dg) && /gmail: ok at T/.test(dg) && /pc: not run/.test(dg) && /evening off/.test(dg), 'diagnostics: ' + dg);
  return 'selfTest ok';
}

if (typeof module !== 'undefined' && require.main === module) console.log(selfTest());
if (typeof module !== 'undefined') module.exports = { addDays: addDays, newActs: newActs, pickFocus: pickFocus, configure: configure, cleanSettings: cleanSettings, sessionMinutes: sessionMinutes, applyActivity: applyActivity, buildView: buildView, goalsView: goalsView, goalEmoji: goalEmoji, digestText: digestText, eveningText: eveningText, weeklyText: weeklyText, mergeInto: mergeInto, addManual: addManual, applyInbox: applyInbox, stepsOf: stepsOf, stepAction: stepAction, trailFor: trailFor, blockText: blockText, planBlocks: planBlocks, isNewer: isNewer, diagnosticText: diagnosticText, selfTest: selfTest };
