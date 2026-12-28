// Focus timer, calendar, insights (with goals) and journal.
import { startTimer, stopTimer, timerElapsed } from '../actions.js';
import {
  achievements, addDays, consistency, duration, fromIso, iso, lastDays, nice, pad, summarize, weekStart, weekday,
} from '../logic.js';
import {
  all, get, patch, prefs, put, remove, uid,
} from '../store.js';
import {
  $, bars, closeDialog, confirmed, empty, esc, icon, openDialog, progress, toast,
} from '../ui.js';
import { data } from './dashboard.js';
import { checkinSeries, doneDates, habitsList } from './habits.js';
import { editTask } from './tasks.js';

let focusMins = 25;
let focusTask = '';
let calMonth = null;
let range = 7;
let journalDate = null;

/* ---------- focus ---------- */
export function focusView() {
  const timer = prefs().timer;
  const open = all('tasks').filter((t) => !t.completedAt);
  const recent = all('sessions').sort((a, b) => b.start - a.start).slice(0, 20);
  const running = timer ? `<p class="clock" data-countdown></p>
      <p>${timer.mode === 'break' ? 'Break' : esc(get('tasks', timer.taskId)?.title ?? 'Focus session')}</p>
      <button class="btn primary" data-act="focus-stop">${icon('stop')}${timer.mode === 'break' ? 'End break' : 'Stop and log'}</button>`
    : `<p class="clock">${pad(focusMins)}:00</p>
      <div class="seg" role="group" aria-label="Length">${[15, 25, 50, 90].map((m) => `<button data-act="focus-length" data-mins="${m}" aria-pressed="${m === focusMins}">${m} min</button>`).join('')}</div>
      <label>Working on<select id="focusTask"><option value="">No particular task</option>${open.map((t) => `<option value="${t.id}" ${t.id === focusTask ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
      <div class="row center"><button class="btn primary" data-act="focus-start">${icon('play')}Start focus</button><button class="btn" data-act="focus-break">5 min break</button></div>`;
  return `<h1>Focus</h1><div class="dash">
    <section class="panel timer">${running}</section>
    <section class="panel"><h2>Session history</h2>${recent.length ? `<ul class="log">${recent.map((s) => `<li><span class="grow">${esc(s.title || 'Focus session')}</span><small>${nice(s.date)}</small><b>${duration(s.mins)}</b><button class="icon-btn" data-act="session-delete" data-id="${s.id}" aria-label="Delete session">${icon('x')}</button></li>`).join('')}</ul>` : empty('No sessions yet', 'Finish a focus session and it lands here.')}</section></div>`;
}

/* ---------- calendar ---------- */
export function calendarView() {
  const today = iso();
  const shown = calMonth ?? today.slice(0, 7);
  const first = `${shown}-01`;
  const start = weekStart(first);
  const last = `${shown}-${pad(new Date(Number(shown.slice(0, 4)), Number(shown.slice(5)), 0).getDate())}`;
  const days = [];
  for (let d = start; d <= last || weekday(d) !== 1; d = addDays(d, 1)) days.push(d);
  const tasks = all('tasks').filter((t) => t.due);
  return `<div class="page-head"><h1>Calendar</h1><div class="row">
    <button class="icon-btn" data-act="cal-step" data-step="-1" aria-label="Previous month">${icon('left')}</button><b>${nice(first, { month: 'long', year: 'numeric' })}</b>
    <button class="icon-btn" data-act="cal-step" data-step="1" aria-label="Next month">${icon('right')}</button></div></div>
    <div class="calendar">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<small>${d}</small>`).join('')}
    ${days.map((d) => `<div class="day ${d.startsWith(shown) ? '' : 'out'} ${d === today ? 'today' : ''}">
      <button class="num" data-act="cal-add" data-date="${d}" aria-label="Add a task on ${nice(d)}">${Number(d.slice(8))}</button>
      ${tasks.filter((t) => t.due === d).map((t) => `<button class="event p-${t.priority} ${t.completedAt ? 'is-done' : ''}" data-act="edit-task" data-id="${t.id}" title="${esc(t.title)}">${esc(t.title)}</button>`).join('')}</div>`).join('')}</div>`;
}

/* ---------- insights ---------- */
function insightLines(s, today) {
  const lines = [];
  const sum = (from, key) => lastDays(from, 7).reduce((a, d) => a + (s.totals.get(d)?.[key] ?? 0), 0);
  const now = sum(today, 'tasks');
  const before = sum(addDays(today, -7), 'tasks');
  if (now || before) lines.push(`You completed ${now} task${now === 1 ? '' : 's'} in the last 7 days, ${now === before ? 'the same as' : now > before ? `${now - before} more than` : `${before - now} fewer than`} the 7 days before.`);
  const byWeekday = Array(7).fill(0);
  for (const [date, d] of s.totals) byWeekday[weekday(date)] += d.tasks;
  if (s.done >= 5) lines.push(`${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][byWeekday.indexOf(Math.max(...byWeekday))]} is your most productive weekday so far.`);
  const rated = habitsList().map((h) => ({ h, r: consistency(h, doneDates(h.id), today, 30) })).filter((x) => x.r !== null).sort((a, b) => b.r - a.r);
  if (rated.length) lines.push(`Your steadiest habit is “${rated[0].h.name}” at ${Math.round(rated[0].r * 100)}% over 30 days.`);
  const overdue = all('tasks').filter((t) => !t.completedAt && t.due && t.due < today).length;
  if (overdue) lines.push(`${overdue} task${overdue === 1 ? ' is' : 's are'} overdue. Reschedule or finish the smallest one first.`);
  return lines;
}

function heatmap(s, today) {
  const start = addDays(weekStart(today), -7 * 25);
  const cells = [];
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const t = s.totals.get(d);
    const score = t ? t.tasks + t.habits + Math.ceil(t.focus / 30) : 0;
    cells.push(`<i class="h${score === 0 ? 0 : score < 3 ? 1 : score < 6 ? 2 : 3}" title="${nice(d)}: ${t?.tasks ?? 0} tasks, ${t?.habits ?? 0} habits, ${duration(t?.focus ?? 0)} focus"></i>`);
  }
  return `<div class="heatmap" role="img" aria-label="Activity over the last 26 weeks">${cells.join('')}</div>`;
}

export function insightsView() {
  const today = iso();
  const s = summarize(data(), today);
  const days = lastDays(today, range);
  const series = (key) => days.map((d, i) => ({ value: s.totals.get(d)?.[key] ?? 0, title: nice(d), label: range === 7 ? nice(d, { weekday: 'short' }) : i % 5 === 0 ? String(Number(d.slice(8))) : '' }));
  const tasks = all('tasks');
  const inRange = tasks.filter((t) => t.completedOn >= days[0] || (!t.completedAt && t.due && t.due <= today && t.due >= days[0]));
  const rate = inRange.length ? Math.round((inRange.filter((t) => t.completedAt).length / inRange.length) * 100) : null;
  const goalDays = days.filter((d) => (s.totals.get(d)?.tasks ?? 0) >= prefs().goalTasks).length;
  const focusDays = days.filter((d) => (s.totals.get(d)?.focus ?? 0) >= prefs().goalMins).length;
  const lines = insightLines(s, today);
  const goals = all('goals');
  return `<div class="page-head"><h1>Insights</h1><div class="seg" role="group" aria-label="Range">${[[7, '7 days'], [30, '30 days']].map(([n, l]) => `<button data-act="range" data-n="${n}" aria-pressed="${range === n}">${l}</button>`).join('')}</div></div>
  <div class="dash">
    <section class="panel wide"><div class="stats">
      <div><b>${days.reduce((a, d) => a + (s.totals.get(d)?.tasks ?? 0), 0)}</b><span>tasks done</span></div>
      <div><b>${rate === null ? '–' : `${rate}%`}</b><span>completion rate</span></div>
      <div><b>${duration(days.reduce((a, d) => a + (s.totals.get(d)?.focus ?? 0), 0))}</b><span>focus time</span></div>
      <div><b>${goalDays}/${range}</b><span>task goal days</span></div>
      <div><b>${focusDays}/${range}</b><span>focus goal days</span></div></div>
      <small>Completion rate: of tasks finished or due in this period, the share that is finished.</small></section>
    <section class="panel"><h2>Tasks completed</h2>${bars(series('tasks'), (v) => `${v} tasks`)}</section>
    <section class="panel"><h2>Focus time</h2>${bars(series('focus'), duration)}</section>
    <section class="panel"><h2>Habit check-ins</h2>${bars(checkinSeries(range).map((value, i) => ({ ...series('tasks')[i], value })), (v) => `${v} check-ins`)}</section>
    <section class="panel"><h2>What your data says</h2>${lines.length ? `<ul class="insights">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : empty('Not enough data yet', 'Complete a few tasks and insights appear.')}</section>
    <section class="panel wide"><h2>Activity heatmap</h2>${heatmap(s, today)}</section>
    <section class="panel"><h2>Personal records</h2><div class="stats col"><div><b>${s.records.tasks}</b><span>most tasks in a day</span></div><div><b>${duration(s.records.focus)}</b><span>most focus in a day</span></div><div><b>${s.streak.best}</b><span>longest streak (days)</span></div></div></section>
    <section class="panel"><div class="page-head"><h2>Personal goals</h2><button class="btn" data-act="goal-edit" data-id="">${icon('plus')}Goal</button></div>
      ${goals.map((g) => `<div class="challenge"><div class="row"><b class="grow">${g.current >= g.target ? '🎉 ' : ''}${esc(g.title)}</b><button class="btn" data-act="goal-add" data-id="${g.id}" aria-label="Add one to ${esc(g.title)}">+1</button><button class="icon-btn" data-act="goal-edit" data-id="${g.id}" aria-label="Edit goal">${icon('dots')}</button></div>
      <small>${g.current} / ${g.target} ${esc(g.unit)}${g.due ? ` · by ${nice(g.due)}` : ''}</small>${progress(g.current / g.target)}</div>`).join('') || empty('No goals yet', 'For example: read 12 books.')}</section>
    ${prefs().gamification ? `<section class="panel wide"><h2>Achievements</h2><div class="badges">${achievements(s).map((a) => `<div class="badge ${a.earned ? 'earned' : ''}"><span>${a.icon}</span><b>${a.name}</b><small>${a.about}</small>${a.earned ? '<small>Earned</small>' : progress(a.value / a.target)}</div>`).join('')}</div></section>` : ''}
  </div>`;
}

/* ---------- journal ---------- */
export function journalView() {
  const date = journalDate ?? iso();
  const entries = all('journal').sort((a, b) => b.date.localeCompare(a.date));
  return `<h1>Journal</h1><div class="dash">
    <section class="panel"><form data-form="journal"><label>Date<input type="date" id="journalDate" name="date" value="${date}" required></label>
      <label>Notes<textarea id="journalText" name="text" rows="12" maxlength="10000" placeholder="What went well? What’s on your mind?">${esc(get('journal', date)?.text ?? '')}</textarea></label>
      <button class="btn primary">Save entry</button></form></section>
    <section class="panel"><h2>Past entries</h2>${entries.length ? `<ul class="log">${entries.map((e) => `<li><button class="link grow" data-act="journal-open" data-date="${e.date}"><b>${nice(e.date, { day: 'numeric', month: 'short', year: 'numeric' })}</b> ${esc(e.text.slice(0, 60))}</button></li>`).join('')}</ul>` : empty('No entries yet', 'Your saved notes appear here.')}</section></div>`;
}

function editGoal(id) {
  const g = id ? get('goals', id) : {
    title: '', target: 10, current: 0, unit: '', due: '',
  };
  openDialog(`<form data-form="goal" data-id="${id}"><h2>${id ? 'Edit goal' : 'New goal'}</h2>
    <label>Goal<input name="title" maxlength="120" value="${esc(g.title)}" placeholder="Read 12 books" required autofocus></label>
    <div class="grid2"><label>Target<input type="number" name="target" min="0.01" step="any" value="${g.target}" required></label>
    <label>Progress so far<input type="number" name="current" min="0" step="any" value="${g.current}" required></label>
    <label>Unit<input name="unit" maxlength="20" value="${esc(g.unit)}" placeholder="books"></label>
    <label>Target date<input type="date" name="due" value="${g.due}"></label></div>
    <div class="row"><button class="btn primary">Save</button><button type="button" class="btn" data-act="close">Cancel</button>${id ? `<span class="grow"></span><button type="button" class="btn danger" data-act="goal-delete" data-id="${id}">Delete</button>` : ''}</div></form>`);
}

export const moreActions = {
  'focus-length': (el, rerender) => { focusMins = Number(el.dataset.mins); rerender(); },
  'focus-start': () => {
    focusTask = $('#focusTask').value;
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    startTimer('focus', focusTask, focusMins);
  },
  'focus-break': () => startTimer('break', '', 5),
  'focus-stop': () => stopTimer(),
  'session-delete': (el) => {
    if (!confirmed(el, 'Delete?')) return;
    const s = get('sessions', el.dataset.id);
    const t = get('tasks', s.taskId);
    if (t) patch('tasks', s.taskId, { mins: Math.max(0, t.mins - s.mins) });
    remove('sessions', el.dataset.id);
  },
  'cal-step': (el, rerender) => {
    const d = fromIso(`${calMonth ?? iso().slice(0, 7)}-01`);
    d.setMonth(d.getMonth() + Number(el.dataset.step));
    calMonth = iso(d).slice(0, 7);
    rerender();
  },
  'cal-add': (el) => editTask(null, { due: el.dataset.date }),
  range: (el, rerender) => { range = Number(el.dataset.n); rerender(); },
  'goal-edit': (el) => editGoal(el.dataset.id),
  'goal-add': (el) => patch('goals', el.dataset.id, { current: get('goals', el.dataset.id).current + 1 }),
  'goal-delete': (el) => { if (confirmed(el, 'Click again to delete')) { remove('goals', el.dataset.id); closeDialog(); } },
  'journal-open': (el, rerender) => { journalDate = el.dataset.date; rerender(); },
};

export const moreForms = {
  goal: (form) => {
    const f = new FormData(form);
    const id = form.dataset.id || uid();
    const fields = {
      title: f.get('title').trim(), target: Number(f.get('target')), current: Number(f.get('current')), unit: f.get('unit').trim(), due: f.get('due'),
    };
    if (!fields.title || !(fields.target > 0) || !(fields.current >= 0)) { toast('Check the goal’s numbers.'); return; }
    put('goals', id, { createdOn: iso(), ...get('goals', id), ...fields });
    closeDialog();
  },
  journal: (form) => {
    const date = form.elements.date.value;
    const text = form.elements.text.value.trim();
    journalDate = date;
    if (text) put('journal', date, { date, text });
    else remove('journal', date);
    toast('Journal saved');
  },
};

export const pickFocusTask = (value) => { focusTask = value; };

export function journalPick(value, rerender) {
  journalDate = value || null;
  document.activeElement?.blur(); // show the chosen day's text, not what was in the box
  rerender();
}

export const focusRemaining = () => {
  const t = prefs().timer;
  if (!t) return '';
  const seconds = Math.max(0, Math.floor(t.mode === 'stopwatch' ? timerElapsed() * 60 : (t.mins - timerElapsed()) * 60));
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
};
