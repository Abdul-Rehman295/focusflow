// Pure functions only: dates, recurrence, streaks, XP, challenges and statistics.
// Dates are local "YYYY-MM-DD" strings. Nothing here touches the DOM or the network.

export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromIso = (s) => new Date(`${s}T12:00:00`);
export const addDays = (s, n) => {
  const d = fromIso(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
export const weekday = (s) => fromIso(s).getDay(); // 0 = Sunday
export const weekStart = (s) => addDays(s, -((weekday(s) + 6) % 7)); // Monday
export const lastDays = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
export const nice = (s, opts = { day: 'numeric', month: 'short' }) => fromIso(s).toLocaleDateString('en-GB', opts);
export const duration = (mins) => {
  const m = Math.floor(mins);
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
};

/** Position between two neighbours, used for drag-and-drop ordering. */
export const between = (a, b) => {
  if (a != null && b != null) return (a + b) / 2;
  if (a != null) return a + 1000;
  if (b != null) return b - 1000;
  return 1000;
};

/** Next due date of a repeating task, never in the past. */
export function nextDue({ due, repeat, monthDay }, today) {
  const anchor = due || today;
  const wantedDay = monthDay || fromIso(anchor).getDate();
  const step = (s) => {
    if (repeat === 'daily') return addDays(s, 1);
    if (repeat === 'weekly') return addDays(s, 7);
    if (repeat === 'weekdays') {
      let n = addDays(s, 1);
      while (weekday(n) === 0 || weekday(n) === 6) n = addDays(n, 1);
      return n;
    }
    const d = fromIso(s);
    const first = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12);
    const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    first.setDate(Math.min(wantedDay, length));
    return iso(first);
  };
  let next = step(anchor);
  while (next < today) next = step(next);
  return next;
}

/* ---------- habits ---------- */
export const isScheduled = (habit, date) => habit.schedule !== 'custom' || habit.days.includes(weekday(date));

export function habitStreak(habit, done, today) {
  const earliest = [...done].sort()[0];
  if (!earliest) return { current: 0, best: 0, unit: habit.schedule === 'weekly' ? 'week' : 'day' };
  let run = 0;
  let best = 0;
  if (habit.schedule === 'weekly') {
    const thisWeek = weekStart(today);
    for (let w = weekStart(earliest); w <= thisWeek; w = addDays(w, 7)) {
      const count = Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((d) => done.has(d)).length;
      if (count >= habit.perWeek) run += 1;
      else if (w !== thisWeek) run = 0; // the current week is still open
      best = Math.max(best, run);
    }
    return { current: run, best, unit: 'week' };
  }
  for (let d = earliest; d <= today; d = addDays(d, 1)) {
    if (done.has(d)) run += 1;
    else if (isScheduled(habit, d) && d !== today) run = 0; // today is still open
    best = Math.max(best, run);
  }
  return { current: run, best, unit: 'day' };
}

/** Share of scheduled check-ins completed over the last n days (0-1), or null if none were due. */
export function consistency(habit, done, today, n) {
  const from = addDays(today, 1 - n);
  const start = habit.createdOn > from ? habit.createdOn : from;
  const days = [];
  for (let d = start; d <= today; d = addDays(d, 1)) days.push(d);
  if (habit.schedule === 'weekly') {
    const expected = Math.max(1, Math.round((days.length / 7) * habit.perWeek));
    return Math.min(1, days.filter((d) => done.has(d)).length / expected);
  }
  const due = days.filter((d) => isScheduled(habit, d) && (d !== today || done.has(d)));
  return due.length ? due.filter((d) => done.has(d)).length / due.length : null;
}

/* ---------- activity ---------- */
/** Per-day totals built from the user's real records. */
export function dailyTotals({ tasks, habitLogs, sessions }) {
  const days = new Map();
  const day = (d) => {
    if (!days.has(d)) days.set(d, { tasks: 0, habits: 0, focus: 0, urgent: 0, taskXp: 0 });
    return days.get(d);
  };
  const XP = { low: 10, medium: 15, high: 25, urgent: 30 };
  for (const t of tasks) {
    if (!t.completedOn) continue;
    const d = day(t.completedOn);
    d.tasks += 1;
    d.taskXp += XP[t.priority] ?? 15;
    if (t.priority === 'high' || t.priority === 'urgent') d.urgent += 1;
  }
  for (const l of habitLogs) day(l.date).habits += 1;
  for (const s of sessions) day(s.date).focus += s.mins;
  return days;
}

export function streaks(activeDates, today) {
  const active = new Set(activeDates);
  let current = 0;
  for (let d = active.has(today) ? today : addDays(today, -1); active.has(d); d = addDays(d, -1)) current += 1;
  let best = 0;
  let run = 0;
  let previous = '';
  for (const d of [...active].sort()) {
    run = previous && addDays(previous, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    previous = d;
  }
  return { current, best };
}

/* ---------- challenges ---------- */
const DAILY = [
  { text: 'Complete 3 tasks', key: 'tasks', target: 3 },
  { text: 'Focus for 50 minutes', key: 'focus', target: 50 },
  { text: 'Check off 2 habits', key: 'habits', target: 2 },
  { text: 'Finish a high-priority task', key: 'urgent', target: 1 },
];
const WEEKLY = [
  { text: 'Complete 15 tasks this week', key: 'tasks', target: 15 },
  { text: 'Focus for 5 hours this week', key: 'focus', target: 300 },
  { text: 'Log 12 habit check-ins this week', key: 'habits', target: 12 },
];
const pick = (list, date) => list[Math.floor(fromIso(date).getTime() / 864e5) % list.length];
export const dailyChallenge = (date) => pick(DAILY, date);
export const weeklyChallenge = (date) => WEEKLY[Math.floor(fromIso(weekStart(date)).getTime() / 6048e5) % WEEKLY.length];
export const weekTotal = (totals, start, key) => Array.from({ length: 7 }, (_, i) => totals.get(addDays(start, i))?.[key] ?? 0)
  .reduce((a, b) => a + b, 0);

/* ---------- XP, levels, badges ---------- */
export function totalXp(totals) {
  let xp = 0;
  const weeks = new Set();
  for (const [date, d] of totals) {
    xp += d.taskXp + d.habits * 10 + Math.floor(d.focus / 5);
    const c = dailyChallenge(date);
    if (d[c.key] >= c.target) xp += 25;
    weeks.add(weekStart(date));
  }
  for (const w of weeks) {
    const c = weeklyChallenge(w);
    if (weekTotal(totals, w, c.key) >= c.target) xp += 75;
  }
  return xp;
}

export function level(xp) {
  let n = 1;
  while (xp >= 50 * (n + 1) * n) n += 1;
  const floor = 50 * n * (n - 1);
  const next = 50 * (n + 1) * n;
  return { level: n, into: xp - floor, span: next - floor };
}

export function summarize(data, today) {
  const totals = dailyTotals(data);
  const sum = (key) => [...totals.values()].reduce((a, d) => a + d[key], 0);
  const max = (key) => Math.max(0, ...[...totals.values()].map((d) => d[key]));
  const xp = totalXp(totals);
  return {
    totals,
    xp,
    ...level(xp),
    streak: streaks(totals.keys(), today),
    done: sum('tasks'),
    checkins: sum('habits'),
    focusMins: sum('focus'),
    records: { tasks: max('tasks'), focus: max('focus'), habits: max('habits') },
  };
}

export function achievements(s) {
  return [
    ['🌱', 'First step', 'Complete your first task', s.done, 1],
    ['🚀', 'On a roll', 'Complete 25 tasks', s.done, 25],
    ['🏆', 'Century', 'Complete 100 tasks', s.done, 100],
    ['🔥', 'Warming up', 'Keep a 3-day streak', s.streak.best, 3],
    ['⚡', 'Full week', 'Keep a 7-day streak', s.streak.best, 7],
    ['💎', 'Unstoppable', 'Keep a 30-day streak', s.streak.best, 30],
    ['✅', 'Habit starter', 'Log 10 habit check-ins', s.checkins, 10],
    ['🧘', 'Habit builder', 'Log 100 habit check-ins', s.checkins, 100],
    ['🎯', 'Deep focus', 'Focus for 5 hours in total', s.focusMins, 300],
    ['🧠', 'Flow master', 'Focus for 50 hours in total', s.focusMins, 3000],
  ].map(([icon, name, about, value, target]) => ({
    icon, name, about, value: Math.min(value, target), target, earned: value >= target,
  }));
}

/** Split a timed stretch at local midnight so each day gets its own minutes. */
export function splitByDay(start, mins) {
  const parts = [];
  let from = start;
  const end = start + mins * 60000;
  while (from < end) {
    const d = new Date(from);
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const to = Math.min(end, midnight);
    const m = Math.round((to - from) / 60000);
    if (m > 0) parts.push({ date: iso(d), start: from, mins: m });
    from = to;
  }
  return parts;
}
