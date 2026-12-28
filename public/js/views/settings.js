// Profile, appearance, workspace, dashboard widgets, data backup and account management.
import {
  api, pending, prefs, setPrefs, setProfile, state,
} from '../store.js';
import {
  $, confirmed, esc, icon, toast,
} from '../ui.js';

export const AVATARS = ['🙂', '😎', '🦊', '🐼', '🐯', '🦉', '🚀', '🌻', '⚡', '🎨', '💻', '📚'];
export const ACCENTS = ['#0f766e', '#4f46e5', '#2563eb', '#9333ea', '#be185d', '#b45309'];
const WIDGET_NAMES = {
  overview: 'Overview', today: 'Today’s tasks', upcoming: 'Deadlines', habits: 'Habits', week: 'Week chart', challenges: 'Challenges', goals: 'Goals', quote: 'Daily thought',
};

export const avatarPicker = (selected) => `<fieldset><legend>Avatar</legend><div class="checks">${AVATARS.map((a) => `<label class="check"><input type="radio" name="avatar" value="${a}" ${a === selected ? 'checked' : ''}><span>${a}</span></label>`).join('')}</div></fieldset>`;

export function settingsView() {
  const p = prefs();
  const u = state.user;
  const select = (name, values) => `<select name="${name}">${values.map(([v, n]) => `<option value="${v}" ${p[name] === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  return `<h1>Settings</h1><div class="dash">
  <section class="panel"><h2>Profile</h2><form data-form="profile"><label>Display name<input name="name" maxlength="60" value="${esc(u.name)}" required></label>${avatarPicker(u.avatar)}
    <p class="hint">Signed in as ${esc(u.email)}</p><button class="btn primary">Save profile</button></form></section>

  <section class="panel"><h2>Workspace</h2><form data-form="workspace">
    <label>Workspace name<input name="workspace" maxlength="40" value="${esc(p.workspace)}"></label>
    <label>Board name<input name="board" maxlength="60" value="${esc(p.board)}" required></label>
    <div class="grid2"><label>Daily focus goal (hours)<input type="number" name="goalHours" min="0.25" max="16" step="0.25" value="${p.goalMins / 60}" required></label>
    <label>Daily task goal<input type="number" name="goalTasks" min="1" max="50" value="${p.goalTasks}" required></label></div>
    <label>Categories (comma separated)<input name="categories" value="${esc(p.categories.join(', '))}"></label>
    <button class="btn primary">Save workspace</button></form></section>

  <section class="panel"><h2>Appearance</h2><div data-autosave>
    <label>Theme${select('theme', [['system', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']])}</label>
    <label>Background${select('background', [['none', 'Plain'], ['dusk', 'Dusk'], ['tide', 'Tide'], ['dune', 'Dune']])}</label>
    <fieldset><legend>Accent colour</legend><div class="row">${ACCENTS.map((c) => `<button class="swatch" style="background:${c}" data-act="accent" data-color="${c}" aria-pressed="${p.accent === c}" aria-label="Accent ${c}"></button>`).join('')}<input type="color" name="accent" value="${p.accent}" aria-label="Custom accent colour"></div></fieldset>
    <label class="switch"><input type="checkbox" name="gamification" ${p.gamification ? 'checked' : ''}>Gamification: XP, badges, challenges and confetti</label></div></section>

  <section class="panel"><h2>Dashboard widgets</h2><ul class="log">${p.widgets.map((w, i) => `<li><label class="switch grow"><input type="checkbox" data-widget="${w.id}" ${w.on ? 'checked' : ''}>${WIDGET_NAMES[w.id]}</label>
    <button class="icon-btn" data-act="widget-up" data-i="${i}" aria-label="Move ${WIDGET_NAMES[w.id]} up" ${i ? '' : 'disabled'}>↑</button></li>`).join('')}</ul></section>

  <section class="panel"><h2>Labels</h2><ul class="log">${p.labels.map((l, i) => `<li><span class="tag" style="background:${esc(l.color)}">${esc(l.name)}</span><span class="grow"></span><button class="icon-btn" data-act="label-remove" data-i="${i}" aria-label="Remove label ${esc(l.name)}">${icon('x')}</button></li>`).join('')}</ul>
    <form data-form="label" class="row"><input name="name" maxlength="30" placeholder="New label" aria-label="New label name" required><input type="color" name="color" value="#35c48f" aria-label="Label colour"><button class="btn">Add</button></form></section>

  <section class="panel"><h2>Your data</h2><p>Download everything in your account, or restore a backup. Restoring replaces what is there now.</p>
    <div class="row"><a class="btn" href="/api/export" download>Download backup</a><label class="btn file">Restore backup<input type="file" id="importFile" accept="application/json,.json"></label></div></section>

  <section class="panel"><h2>Account</h2><form data-form="password"><label>Current password<input type="password" name="current" autocomplete="current-password" required></label>
    <label>New password<input type="password" name="next" autocomplete="new-password" minlength="8" maxlength="200" required></label><button class="btn">Change password</button></form>
    <hr><button class="btn" data-act="logout">Log out</button>
    <form data-form="delete-account"><label>Password, to delete your account and all data<input type="password" name="password" autocomplete="current-password" required></label><button class="btn danger">Delete account</button></form></section></div>`;
}

async function guard(work) {
  try { await work(); } catch (error) { toast(error.message); }
}

export const settingsActions = {
  accent: (el) => setPrefs({ accent: el.dataset.color }),
  'widget-up': (el) => {
    const widgets = [...prefs().widgets];
    const i = Number(el.dataset.i);
    [widgets[i - 1], widgets[i]] = [widgets[i], widgets[i - 1]];
    setPrefs({ widgets });
  },
  'label-remove': (el) => setPrefs({ labels: prefs().labels.filter((_, i) => i !== Number(el.dataset.i)) }),
  logout: () => {
    if (pending()) { toast('Still saving. Try again in a moment.'); return; }
    guard(async () => { await api('POST', '/api/auth/logout'); location.hash = ''; location.reload(); });
  },
};

export const settingsForms = {
  profile: (form) => {
    const f = new FormData(form);
    const name = f.get('name').trim();
    if (!name) return;
    setProfile({ name, avatar: f.get('avatar') ?? state.user.avatar });
    toast('Profile saved');
  },
  workspace: (form) => {
    const f = new FormData(form);
    const categories = [...new Set(f.get('categories').split(',').map((c) => c.trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
    setPrefs({
      workspace: f.get('workspace').trim(),
      board: f.get('board').trim() || 'My board',
      goalMins: Math.round(Math.min(16, Math.max(0.25, Number(f.get('goalHours')) || 4)) * 60),
      goalTasks: Math.round(Math.min(50, Math.max(1, Number(f.get('goalTasks')) || 5))),
      categories,
    });
    toast('Workspace saved');
  },
  label: (form) => {
    const name = form.elements.name.value.trim();
    if (!name) return;
    if (prefs().labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) { toast('That label already exists.'); return; }
    if (prefs().labels.length >= 30) { toast('You can have up to 30 labels.'); return; }
    setPrefs({ labels: [...prefs().labels, { name, color: form.elements.color.value }] });
  },
  password: (form) => guard(async () => {
    await api('POST', '/api/me/password', { current: form.elements.current.value, next: form.elements.next.value });
    form.reset();
    toast('Password changed. Other devices were signed out.');
  }),
  'delete-account': (form) => {
    if (!confirmed($('button', form), 'Click again to delete everything')) return;
    guard(async () => {
      await api('DELETE', '/api/me', { password: form.elements.password.value });
      location.hash = '';
      location.reload();
    });
  },
};

export function settingsChange(input) {
  if (input.dataset.widget) {
    setPrefs({ widgets: prefs().widgets.map((w) => (w.id === input.dataset.widget ? { ...w, on: input.checked } : w)) });
  } else if (input.closest('[data-autosave]')) {
    setPrefs({ [input.name]: input.type === 'checkbox' ? input.checked : input.value });
  } else if (input.id === 'importFile' && input.files[0]) {
    const file = input.files[0];
    if (!window.confirm('Restoring replaces all your current tasks, habits and history. Continue?')) { input.value = ''; return; }
    guard(async () => {
      let backup;
      try { backup = JSON.parse(await file.text()); } catch { throw new Error('That file is not valid JSON'); }
      await api('POST', '/api/import', backup);
      location.reload();
    });
  }
}
