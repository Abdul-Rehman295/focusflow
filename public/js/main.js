// App shell: sign-in, onboarding, routing, events, keyboard shortcuts and the one-second tick.
import { addList, checkTimer } from './actions.js';
import { duration, iso } from './logic.js';
import {
  all, api, load, patch, pending, prefs, put, refresh, setPrefs, setProfile, state, subscribe, uid,
} from './store.js';
import {
  $, $$, closeDialog, esc, icon, notify, openDialog, toast,
} from './ui.js';
import { dashboardActions, dashboardForms, dashboardView } from './views/dashboard.js';
import { habitActions, habitForms, habitsView } from './views/habits.js';
import {
  calendarView, focusRemaining, focusView, insightsView, journalPick, journalView, moreActions, moreForms, pickFocusTask,
} from './views/more.js';
import {
  avatarPicker, settingsActions, settingsChange, settingsForms, settingsView,
} from './views/settings.js';
import {
  editTask, filter, mountBoard, taskActions, taskForms, tasksView,
} from './views/tasks.js';

const ROUTES = {
  dashboard: ['Dashboard', 'home', dashboardView],
  tasks: ['Tasks', 'board', tasksView],
  habits: ['Habits', 'habit', habitsView],
  focus: ['Focus', 'focus', focusView],
  calendar: ['Calendar', 'cal', calendarView],
  insights: ['Insights', 'chart', insightsView],
  journal: ['Journal', 'journal', journalView],
  settings: ['Settings', 'gear', settingsView],
};
const actions = {
  ...taskActions, ...habitActions, ...dashboardActions, ...moreActions, ...settingsActions,
  close: () => closeDialog(),
  help: () => openDialog(`<h2>Keyboard shortcuts</h2><dl class="keys">${[['n', 'New task'], ['/', 'Search tasks'], ['g then d', 'Dashboard'], ['g then t', 'Tasks'], ['g then h', 'Habits'], ['g then f', 'Focus'], ['g then i', 'Insights'], ['?', 'This help'], ['Esc', 'Close a dialog']].map(([k, v]) => `<dt><kbd>${k}</kbd></dt><dd>${v}</dd>`).join('')}</dl>`),
};
const forms = {
  ...taskForms, ...habitForms, ...dashboardForms, ...moreForms, ...settingsForms,
};

const route = () => (Object.hasOwn(ROUTES, location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard');

function applyTheme() {
  const p = state.user?.prefs;
  const root = document.documentElement;
  const theme = p?.theme ?? 'system';
  root.dataset.theme = theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
  root.dataset.bg = p?.background ?? 'none';
  if (p) root.style.setProperty('--accent', p.accent);
}

let rendered = '';
function render() {
  if (!state.user) return;
  applyTheme();
  const name = route();
  const main = $('#main');
  const same = rendered === name;
  // Keep what the user is typing and where they have scrolled across re-renders.
  const active = document.activeElement;
  const focusId = same && active?.id && main.contains(active) ? active.id : null;
  const typed = same ? $$('input[id]:not([type=file]):not([data-filter]), textarea[id]', main).map((el) => [el.id, el.value]) : [];
  const scroll = same ? [main.scrollTop, $('.board')?.scrollLeft ?? 0, $$('.cards').map((c) => [c.dataset.list, c.scrollTop])] : null;
  const caret = focusId && active.selectionStart != null ? [active.selectionStart, active.selectionEnd] : null;

  main.innerHTML = ROUTES[name][2]();
  rendered = name;
  document.title = `${ROUTES[name][0]} · FocusFlow`;
  $('#workspaceName').textContent = prefs().workspace;
  $('#me').textContent = `${state.user.avatar} ${state.user.name}`;
  $$('nav a').forEach((a) => a.setAttribute('aria-current', a.hash === `#${name}` ? 'page' : 'false'));

  for (const [id, value] of typed) { const el = document.getElementById(id); if (el && !(name === 'journal' && !focusId)) el.value = value; }
  if (scroll) {
    main.scrollTop = scroll[0];
    if ($('.board')) $('.board').scrollLeft = scroll[1];
    for (const [id, top] of scroll[2]) { const el = $(`.cards[data-list="${id}"]`); if (el) el.scrollTop = top; }
  } else main.scrollTop = 0;
  if (focusId) {
    const el = document.getElementById(focusId);
    el?.focus({ preventScroll: true });
    if (caret && el?.setSelectionRange) el.setSelectionRange(...caret);
  }
  mountBoard();
  tick();
}

let today = iso();
function tick() {
  if (!state.user) return;
  if (iso() !== today) { // past midnight: "today" has changed
    today = iso();
    render();
  }
  checkTimer();
  const t = prefs().timer;
  const pill = $('#timerPill');
  pill.hidden = !t;
  if (t) pill.textContent = `${t.mode === 'break' ? '☕' : '⏱'} ${focusRemaining()}`;
  const countdown = $('[data-countdown]');
  if (countdown) countdown.textContent = focusRemaining();
  $$('[data-live]').forEach((el) => {
    const base = Number(el.dataset.live);
    el.textContent = `${base ? `${duration(base)} + ` : ''}${focusRemaining()}`;
  });
  const clock = $('#clock');
  if (clock) clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  remind();
}

/* Reminders fire once per device while the app is open. */
function remind() {
  const now = new Date();
  const stamp = `${iso(now)}T${now.toTimeString().slice(0, 5)}`;
  for (const t of all('tasks')) {
    if (!t.reminder || t.completedAt || t.reminder > stamp) continue;
    const key = `ff-reminded-${t.id}-${t.reminder}`;
    try {
      if (localStorage.getItem(key)) continue;
      localStorage.setItem(key, '1');
    } catch { continue; }
    notify('Reminder', t.title);
  }
}

/* ---------- sign in ---------- */
function authScreen(mode, allowSignup, message = '') {
  const signup = mode === 'register' && allowSignup;
  $('#app').hidden = true;
  const el = $('#auth');
  el.hidden = false;
  el.innerHTML = `<form class="panel auth-card" data-auth="${signup ? 'register' : 'login'}">
    <div class="logo">◎ FocusFlow</div><p class="tagline">Make Every Day Count.</p>
    <h1>${signup ? 'Create your account' : 'Welcome back'}</h1>
    ${signup ? '<label>Your name<input name="name" maxlength="60" autocomplete="name" required></label>' : ''}
    <label>Email<input type="email" name="email" autocomplete="email" maxlength="254" required></label>
    <label>Password<input type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8" maxlength="200" required></label>
    <p class="error" role="alert">${esc(message)}</p>
    <button class="btn primary">${signup ? 'Create account' : 'Log in'}</button>
    ${allowSignup ? `<button type="button" class="link" data-switch="${signup ? 'login' : 'register'}">${signup ? 'I already have an account' : 'Create an account'}</button>` : ''}
  </form>`;
  $('[data-switch]', el)?.addEventListener('click', (e) => authScreen(e.target.dataset.switch, allowSignup));
  $('form', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const button = $('button.primary', form);
    button.disabled = true;
    try {
      await api('POST', `/api/auth/${form.dataset.auth}`, Object.fromEntries(new FormData(form)));
      await start();
    } catch (error) {
      $('.error', form).textContent = error.status ? error.message : 'Cannot reach the server.';
      button.disabled = false;
    }
  });
}

/* ---------- onboarding ---------- */
const STARTER_HABITS = [['📚', 'Read 10 pages'], ['🏃', 'Move for 20 minutes'], ['💧', 'Drink enough water'], ['🧘', 'Five quiet minutes'], ['📝', 'Plan tomorrow']];

function onboarding() {
  openDialog(`<form data-form="onboard"><h2>Welcome to FocusFlow, ${esc(state.user.name.split(' ')[0])}</h2><p>Three quick choices. You can change all of them later.</p>
    ${avatarPicker(state.user.avatar)}
    <div class="grid2"><label>Daily task goal<input type="number" name="goalTasks" min="1" max="50" value="5" required></label>
    <label>Daily focus goal (hours)<input type="number" name="goalHours" min="0.25" max="16" step="0.25" value="2" required></label></div>
    <fieldset><legend>Start with some habits? (optional)</legend><div class="checks">${STARTER_HABITS.map(([i, n], x) => `<label class="check"><input type="checkbox" name="habit" value="${x}"><span>${i} ${n}</span></label>`).join('')}</div></fieldset>
    <button class="btn primary">Let’s go</button></form>`);
}

forms.onboard = (form) => {
  const f = new FormData(form);
  if (!all('lists').length) { addList('To do'); addList('Doing'); addList('Waiting on'); addList('Done', true); }
  f.getAll('habit').forEach((x, order) => {
    const [i, name] = STARTER_HABITS[Number(x)];
    put('habits', uid(), {
      name, icon: i, color: prefs().accent, schedule: 'daily', days: [], perWeek: 3, createdOn: iso(), archived: false, pos: order,
    });
  });
  setProfile({ avatar: f.get('avatar') ?? state.user.avatar });
  setPrefs({
    onboarded: true,
    goalTasks: Math.min(50, Math.max(1, Math.round(Number(f.get('goalTasks')) || 5))),
    goalMins: Math.round(Math.min(16, Math.max(0.25, Number(f.get('goalHours')) || 2)) * 60),
  });
  closeDialog();
};

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && state.user && !el.disabled) actions[el.dataset.act]?.(el, render);
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  forms[form.dataset.form]?.(form, render);
});
document.addEventListener('input', (e) => {
  const key = e.target.dataset.filter;
  if (key) { filter[key] = e.target.value; render(); }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'journalDate') journalPick(e.target.value, render);
  else if (e.target.id === 'focusTask') pickFocusTask(e.target.value);
  else if (route() === 'settings' && !e.target.closest('dialog')) settingsChange(e.target);
});

let chord = 0;
document.addEventListener('keydown', (e) => {
  if (!state.user || e.ctrlKey || e.metaKey || e.altKey || $('#dialog').open || e.target.closest('input, textarea, select')) return;
  const go = {
    d: 'dashboard', t: 'tasks', h: 'habits', f: 'focus', i: 'insights',
  };
  if (Date.now() - chord < 1200 && go[e.key]) { location.hash = go[e.key]; chord = 0; }
  else if (e.key === 'g') chord = Date.now();
  else if (e.key === 'n') { e.preventDefault(); editTask(null); }
  else if (e.key === '/') { e.preventDefault(); location.hash = 'tasks'; setTimeout(() => $('#search')?.focus(), 0); }
  else if (e.key === '?') actions.help();
});

$('#dialog').addEventListener('cancel', (e) => { if (state.user && !prefs().onboarded) e.preventDefault(); });
$('#dialog').addEventListener('close', () => { if (state.user && !prefs().onboarded) onboarding(); });
window.addEventListener('hashchange', () => { if (state.user) render(); });
window.addEventListener('focus', refresh);
window.addEventListener('beforeunload', (e) => { if (pending()) e.preventDefault(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
setInterval(tick, 1000);

/* ---------- start ---------- */
async function start() {
  try {
    await load();
  } catch (error) {
    if (error.status === 401) {
      const { allowSignup } = await api('GET', '/api/config');
      authScreen('login', allowSignup);
    } else {
      $('#auth').hidden = false;
      $('#auth').innerHTML = '<div class="panel auth-card"><h1>Couldn’t load FocusFlow</h1><p>Check that the server is running, then reload.</p></div>';
    }
    return;
  }
  subscribe(render, toast);
  $('#auth').hidden = true;
  $('#auth').innerHTML = '';
  $('#app').hidden = false;
  render();
  if (!prefs().onboarded) onboarding();
}

$('nav').innerHTML = Object.entries(ROUTES).map(([id, [name, ic]]) => `<a href="#${id}">${icon(ic)}<span>${name}</span></a>`).join('');
start();
