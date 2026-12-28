import { addTask, timerElapsed } from '../actions.js';
import {
  addDays, dailyChallenge, duration, iso, lastDays, nice, isScheduled, summarize, weekStart,
  weekTotal, weeklyChallenge,
} from '../logic.js';
import { all, prefs, state } from '../store.js';
import {
  $, bars, empty, esc, icon, progress, ring,
} from '../ui.js';
import { habitRow, habitsList } from './habits.js';
import { taskCard } from './tasks.js';

const QUOTES = [
  'Small steps, taken daily, travel far.',
  'Start before you feel ready.',
  'One finished thing beats ten half-done ones.',
  'Make the next action tiny.',
  'Rest is part of the work.',
  'You only need to win today.',
  'Clarity first, then speed.',
  'Progress likes a calm mind.',
  'Show up, even for five minutes.',
  'Done is a lovely feeling. Go get some.',
];
const CHEERS = {
  none: ['A fresh page. Pick one thing.', 'Start small and build momentum.'],
  some: ['Nice momentum. Keep it going.', 'You’re on your way.'],
  all: ['Daily goal reached. Superb.', 'Goal done. Enjoy that.'],
};
let quoteOffset = 0;

export const data = () => ({ tasks: all('tasks'), habitLogs: all('habitLogs'), sessions: all('sessions') });

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function widgets(s, today) {
  const p = prefs();
  const t = s.totals.get(today) ?? { tasks: 0, focus: 0 };
  const running = p.timer && p.timer.mode !== 'break' ? Math.floor(timerElapsed()) : 0;
  const tasks = all('tasks');
  const open = tasks.filter((x) => !x.completedAt);
  const todays = open.filter((x) => x.due && x.due <= today).sort((a, b) => a.due.localeCompare(b.due));
  const upcoming = open.filter((x) => x.due > today && x.due <= addDays(today, 14)).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6);
  const habits = habitsList().filter((h) => isScheduled(h, today));
  const week = lastDays(today, 7);
  const ratio = t.tasks / p.goalTasks;
  const cheer = CHEERS[ratio >= 1 ? 'all' : t.tasks ? 'some' : 'none'][Number(today.slice(8)) % 2];

  return {
    overview: `<section class="panel overview wide">
      ${ring(ratio, `${t.tasks}/${p.goalTasks}`, 'tasks today')}
      ${ring((t.focus + running) / p.goalMins, duration(t.focus + running), `of ${duration(p.goalMins)} focus`)}
      <div class="stats col"><div><b>${p.gamification ? '🔥 ' : ''}${s.streak.current}</b><span>day streak (best ${s.streak.best})</span></div>
      <div><b>${duration(week.reduce((a, d) => a + (s.totals.get(d)?.focus ?? 0), 0) + running)}</b><span>focus, last 7 days</span></div></div>
      ${p.gamification ? `<div class="level"><b>Level ${s.level}</b><span>${s.xp} XP</span>${progress(s.into / s.span)}<small>${s.span - s.into} XP to level ${s.level + 1}</small></div>` : ''}
      <p class="cheer">${cheer}</p></section>`,
    today: `<section class="panel"><h2>Today and overdue</h2>
      <form class="quick" data-form="quick"><input id="quick" name="title" maxlength="200" placeholder="Quick add a task for today" aria-label="Quick add a task for today" required><button class="btn primary" aria-label="Add task">${icon('plus')}</button></form>
      <div class="stack">${todays.map((x) => taskCard(x, { draggable: false })).join('') || empty('All clear', 'Nothing due today.')}</div></section>`,
    upcoming: `<section class="panel"><h2>Upcoming deadlines</h2><div class="stack">${upcoming.map((x) => taskCard(x, { draggable: false })).join('') || empty('No deadlines ahead', 'Tasks due in the next 14 days appear here.')}</div></section>`,
    habits: `<section class="panel"><h2>Today’s habits</h2>${habits.map(habitRow).join('') || empty('No habits today', 'Add one on the Habits page.', '<a class="btn" href="#habits">Go to habits</a>')}</section>`,
    week: `<section class="panel"><h2>This week</h2>${bars(week.map((d) => ({ value: s.totals.get(d)?.tasks ?? 0, label: nice(d, { weekday: 'narrow' }), title: nice(d) })), (v) => `${v} tasks`)}<small>Tasks completed per day</small></section>`,
    challenges: p.gamification ? `<section class="panel"><h2>Challenges</h2>${[
      ['Today', dailyChallenge(today), t[dailyChallenge(today).key] ?? 0, 25],
      ['This week', weeklyChallenge(today), weekTotal(s.totals, weekStart(today), weeklyChallenge(today).key), 75],
    ].map(([when, c, value, xp]) => `<div class="challenge"><small>${when} · +${xp} XP</small><b>${value >= c.target ? '✅ ' : ''}${c.text}</b>${progress(value / c.target)}</div>`).join('')}</section>` : '',
    goals: `<section class="panel"><h2>Personal goals</h2>${all('goals').slice(0, 4).map((g) => `<div class="challenge"><b>${esc(g.title)}</b><small>${g.current} / ${g.target} ${esc(g.unit)}</small>${progress(g.current / g.target)}</div>`).join('') || empty('No goals yet', 'Set one on the Insights page.', '<a class="btn" href="#insights">Set a goal</a>')}</section>`,
    quote: `<section class="panel quote"><h2>Today’s thought</h2><blockquote>${QUOTES[(Math.floor(Date.parse(today) / 864e5) + quoteOffset) % QUOTES.length]}</blockquote><button class="btn" data-act="next-quote">Another one</button></section>`,
  };
}

export function dashboardView() {
  const today = iso();
  const s = summarize(data(), today);
  const w = widgets(s, today);
  return `<div class="page-head"><div><h1>${greeting()}, ${esc(state.user.name.split(' ')[0])} ${esc(state.user.avatar)}</h1>
    <p>${nice(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · <span id="clock">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></p></div>
    <button class="btn primary" data-act="new-task">${icon('plus')}New task</button></div>
    <div class="dash">${prefs().widgets.filter((x) => x.on).map((x) => w[x.id]).join('')}</div>`;
}

export const dashboardActions = {
  'next-quote': (el, rerender) => { quoteOffset += 1; rerender(); },
};

export const dashboardForms = {
  quick: (form) => {
    const title = form.elements.title.value.trim();
    if (!title) return;
    form.elements.title.value = '';
    addTask({ title, due: iso() });
    queueMicrotask(() => $('#quick')?.focus());
  },
};
