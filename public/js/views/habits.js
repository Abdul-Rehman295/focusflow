// Habit tracker: create, check off, streaks, month calendar and consistency.
import { deleteHabit, toggleHabit } from '../actions.js';
import {
  addDays, consistency, fromIso, habitStreak, iso, isScheduled, lastDays, nice, pad, weekStart, weekday,
} from '../logic.js';
import { all, get, patch, prefs, put, uid } from '../store.js';
import {
  celebrate, closeDialog, confirmed, empty, esc, icon, openDialog, progress, toast,
} from '../ui.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MILESTONES = [3, 7, 14, 30, 50, 100, 365];
let month = null; // "YYYY-MM" shown in calendars

export const habitsList = () => all('habits').filter((h) => !h.archived).sort((a, b) => a.pos - b.pos);
export const doneDates = (habitId) => new Set(all('habitLogs').filter((l) => l.habitId === habitId).map((l) => l.date));

const scheduleText = (h) => (h.schedule === 'daily' ? 'Every day'
  : h.schedule === 'weekly' ? `${h.perWeek}× a week` : h.days.map((d) => DAY_NAMES[d]).join(', '));

export function habitRow(h) {
  const today = iso();
  const done = doneDates(h.id);
  const s = habitStreak(h, done, today);
  return `<div class="habit-row">
    <button class="tick big" style="--c:${esc(h.color)}" data-act="habit-toggle" data-id="${h.id}" data-date="${today}" aria-pressed="${done.has(today)}" aria-label="Check off ${esc(h.name)} for today">${icon('check')}</button>
    <span class="emoji">${esc(h.icon)}</span><span class="grow">${esc(h.name)}</span>
    <span class="chip" title="Current streak">🔥 ${s.current} ${s.unit}${s.current === 1 ? '' : 's'}</span></div>`;
}

function calendar(h, done, shown) {
  const today = iso();
  const first = `${shown}-01`;
  const lead = (weekday(first) + 6) % 7;
  const length = new Date(Number(shown.slice(0, 4)), Number(shown.slice(5)), 0).getDate();
  const cells = Array.from({ length }, (_, i) => {
    const date = `${shown}-${pad(i + 1)}`;
    const future = date > today;
    return `<button style="--c:${esc(h.color)}" class="${isScheduled(h, date) ? '' : 'off'}" data-act="habit-toggle" data-id="${h.id}" data-date="${date}" aria-pressed="${done.has(date)}" ${future ? 'disabled' : ''} aria-label="${nice(date)}">${i + 1}</button>`;
  }).join('');
  return `<div class="mini-cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<small>${d}</small>`).join('')}${'<span></span>'.repeat(lead)}${cells}</div>`;
}

function card(h, shown) {
  const today = iso();
  const done = doneDates(h.id);
  const s = habitStreak(h, done, today);
  const monday = weekStart(today);
  const thisWeek = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => done.has(d)).length;
  const weekTarget = h.schedule === 'daily' ? 7 : h.schedule === 'weekly' ? h.perWeek : h.days.length;
  const rate = consistency(h, done, today, 30);
  return `<article class="panel habit">
    <header><span class="emoji">${esc(h.icon)}</span><div class="grow"><h2>${esc(h.name)}</h2><small>${esc(scheduleText(h))}</small></div>
      <button class="icon-btn" data-act="habit-edit" data-id="${h.id}" aria-label="Edit ${esc(h.name)}">${icon('dots')}</button></header>
    ${habitRow(h)}
    <div class="stats"><div><b>${s.best}</b><span>best ${s.unit} streak</span></div><div><b>${thisWeek}/${weekTarget}</b><span>this week</span></div><div><b>${rate === null ? '–' : `${Math.round(rate * 100)}%`}</b><span>last 30 days</span></div></div>
    ${progress(weekTarget ? thisWeek / weekTarget : 0, esc(h.color))}
    ${calendar(h, done, shown)}
  </article>`;
}

export function habitsView() {
  const shown = month ?? iso().slice(0, 7);
  const rows = habitsList();
  const add = `<button class="btn primary" data-act="habit-new">${icon('plus')}New habit</button>`;
  if (!rows.length) return `<h1>Habits</h1>${empty('Build your first habit', 'Pick something small you want to do regularly.', add)}`;
  return `<div class="page-head"><h1>Habits</h1>
    <div class="row"><button class="icon-btn" data-act="habit-month" data-step="-1" aria-label="Previous month">${icon('left')}</button>
    <b>${nice(`${shown}-01`, { month: 'long', year: 'numeric' })}</b>
    <button class="icon-btn" data-act="habit-month" data-step="1" aria-label="Next month">${icon('right')}</button>${add}</div></div>
    <div class="cards-grid">${rows.map((h) => card(h, shown)).join('')}</div>`;
}

function editHabit(id) {
  const h = id ? get('habits', id) : {
    name: '', icon: '✅', color: prefs().accent, schedule: 'daily', days: [1, 2, 3, 4, 5], perWeek: 3,
  };
  openDialog(`<form data-form="habit" data-id="${id ?? ''}"><h2>${id ? 'Edit habit' : 'New habit'}</h2>
    <label>Name<input name="name" maxlength="80" value="${esc(h.name)}" placeholder="Read 10 pages" required autofocus></label>
    <div class="grid2">
      <label>Icon (emoji)<input name="icon" maxlength="8" value="${esc(h.icon)}" required></label>
      <label>Colour<input type="color" name="color" value="${esc(h.color)}"></label>
      <label>Schedule<select name="schedule">${[['daily', 'Every day'], ['weekly', 'Times per week'], ['custom', 'Chosen weekdays']].map(([v, n]) => `<option value="${v}" ${h.schedule === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Times per week<input type="number" name="perWeek" min="1" max="7" value="${h.perWeek}"></label>
    </div>
    <fieldset><legend>Weekdays (for “Chosen weekdays”)</legend><div class="checks">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="check"><input type="checkbox" name="days" value="${d}" ${h.days.includes(d) ? 'checked' : ''}><span>${DAY_NAMES[d]}</span></label>`).join('')}</div></fieldset>
    <div class="row"><button class="btn primary">Save</button><button type="button" class="btn" data-act="close">Cancel</button>
    ${id ? `<span class="grow"></span><button type="button" class="btn danger" data-act="habit-delete" data-id="${id}">Delete habit and history</button>` : ''}</div></form>`);
}

export const habitActions = {
  'habit-new': () => editHabit(null),
  'habit-edit': (el) => editHabit(el.dataset.id),
  'habit-toggle': (el) => {
    const { id, date } = el.dataset;
    const habit = get('habits', id);
    const before = habitStreak(habit, doneDates(id), iso()).current;
    toggleHabit(id, date);
    const after = habitStreak(habit, doneDates(id), iso()).current;
    if (prefs().gamification && after > before && MILESTONES.includes(after)) {
      celebrate(true);
      toast(`Milestone: ${after} in a row for “${habit.name}” 🎉`);
    }
  },
  'habit-month': (el, rerender) => {
    const d = fromIso(`${month ?? iso().slice(0, 7)}-01`);
    d.setMonth(d.getMonth() + Number(el.dataset.step));
    month = iso(d).slice(0, 7);
    rerender();
  },
  'habit-delete': (el) => { if (confirmed(el, 'Click again to delete')) { deleteHabit(el.dataset.id); closeDialog(); } },
};

export const habitForms = {
  habit: (form) => {
    const f = new FormData(form);
    const id = form.dataset.id;
    const days = f.getAll('days').map(Number);
    if (f.get('schedule') === 'custom' && !days.length) { toast('Choose at least one weekday.'); return; }
    const fields = {
      name: f.get('name').trim(), icon: f.get('icon').trim() || '✅', color: f.get('color'), schedule: f.get('schedule'),
      perWeek: Math.min(7, Math.max(1, Math.round(Number(f.get('perWeek')) || 3))), days,
    };
    if (!fields.name) return;
    if (id) patch('habits', id, fields);
    else {
      put('habits', uid(), {
        ...fields, createdOn: iso(), archived: false, pos: Date.now(),
      });
    }
    closeDialog();
  },
};

/** Check-ins per day over the last n days, used by insights. */
export const checkinSeries = (n) => lastDays(iso(), n).map((d) => all('habitLogs').filter((l) => l.date === d).length);
