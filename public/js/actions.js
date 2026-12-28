// Changes to tasks, lists, habits and the timer. Views call these; they never edit records directly.
import { between, iso, nextDue, splitByDay } from './logic.js';
import { all, get, patch, prefs, put, remove, setPrefs, uid } from './store.js';
import { celebrate, notify, toast } from './ui.js';

const byPos = (a, b) => a.pos - b.pos;
export const lists = () => all('lists').sort(byPos);
export const tasksIn = (listId) => all('tasks').filter((t) => t.listId === listId).sort(byPos);
const lastPos = (rows) => between(rows.at(-1)?.pos, null);

export function addList(name, done = false) {
  const id = uid();
  put('lists', id, { name, done, pos: lastPos(lists()) });
  return id;
}

function openListId() {
  return (lists().find((l) => !l.done) ?? {}).id ?? addList('To do');
}

export function newTask(fields = {}) {
  const listId = fields.listId || openListId();
  return {
    title: '', desc: '', priority: 'medium', category: '', labels: [], due: '', reminder: '',
    repeat: 'none', monthDay: 0, spawned: false, subtasks: [], mins: 0, createdOn: iso(),
    completedAt: 0, completedOn: '', ...fields, listId, pos: lastPos(tasksIn(listId)),
  };
}

export function addTask(fields) {
  const id = uid();
  const task = newTask(fields);
  put('tasks', id, task);
  if (get('lists', task.listId)?.done) markDone(id);
  return id;
}

/** Records completion and creates the next copy of a repeating task. */
function markDone(id) {
  const task = get('tasks', id);
  if (!task || task.completedAt) return;
  if (prefs().timer?.taskId === id) stopTimer();
  const today = iso();
  const current = get('tasks', id);
  let spawned = current.spawned;
  if (current.repeat !== 'none' && !spawned) {
    const due = nextDue(current, today);
    const open = lists().find((l) => l.id === current.listId && !l.done)?.id ?? openListId();
    const monthDay = current.repeat === 'monthly' ? current.monthDay || Number((current.due || today).slice(8)) : 0;
    put('tasks', uid(), {
      ...newTask({ ...current, listId: open }),
      due, monthDay, reminder: current.reminder ? `${due}T${current.reminder.slice(11)}` : '',
      subtasks: current.subtasks.map((s) => ({ ...s, done: false })),
      mins: 0, spawned: false, createdOn: today, completedAt: 0, completedOn: '',
    });
    spawned = true;
    toast(`Next “${current.title}” is due ${due}`);
  }
  patch('tasks', id, { completedAt: Date.now(), completedOn: today, spawned });
  celebrate();
}

const markOpen = (id) => patch('tasks', id, { completedAt: 0, completedOn: '' });

export function toggleDone(id) {
  const task = get('tasks', id);
  if (!task) return;
  const list = get('lists', task.listId);
  if (task.completedAt) {
    markOpen(id);
    if (list?.done) {
      const open = openListId();
      patch('tasks', id, { listId: open, pos: lastPos(tasksIn(open)) });
    }
  } else {
    markDone(id);
    const target = lists().find((l) => l.done);
    if (target && !list?.done) patch('tasks', id, { listId: target.id, pos: lastPos(tasksIn(target.id)) });
  }
}

export function moveTask(id, listId, previousId, nextId) {
  const pos = between(get('tasks', previousId)?.pos, get('tasks', nextId)?.pos);
  const wasDoneList = get('lists', get('tasks', id).listId)?.done;
  patch('tasks', id, { listId, pos });
  if (get('lists', listId)?.done) markDone(id);
  else if (wasDoneList) markOpen(id);
}

export function setListDone(listId, done) {
  patch('lists', listId, { done });
  for (const t of tasksIn(listId)) (done ? markDone : markOpen)(t.id);
}

export function moveList(listId, previousId, nextId) {
  patch('lists', listId, { pos: between(get('lists', previousId)?.pos, get('lists', nextId)?.pos) });
}

export function sortByDue(listId) {
  tasksIn(listId)
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
    .forEach((t, i) => patch('tasks', t.id, { pos: (i + 1) * 1000 }));
}

export function deleteTask(id) {
  if (prefs().timer?.taskId === id) stopTimer();
  remove('tasks', id);
}

export function deleteList(id) {
  tasksIn(id).forEach((t) => deleteTask(t.id));
  remove('lists', id);
}

export function toggleHabit(habitId, date) {
  const key = `${habitId}.${date}`;
  if (get('habitLogs', key)) remove('habitLogs', key);
  else {
    put('habitLogs', key, { habitId, date });
    celebrate();
  }
}

export function deleteHabit(id) {
  all('habitLogs').filter((l) => l.habitId === id).forEach((l) => remove('habitLogs', l.id));
  remove('habits', id);
}

/* ---------- timer: one at a time, stored with the account so it survives reloads ---------- */
export const timerElapsed = () => {
  const t = prefs().timer;
  return t ? Math.max(0, (Date.now() - t.start) / 60000) : 0;
};

export function stopTimer({ quiet = false } = {}) {
  const t = prefs().timer;
  if (!t) return;
  let mins = Math.round(Math.min(timerElapsed(), 1440));
  setPrefs({ timer: null });
  if (t.mode === 'break') return;
  if (t.mode === 'focus') mins = Math.min(mins, t.mins);
  if (mins < 1) {
    if (!quiet) toast('Timers under a minute aren’t logged.');
    return;
  }
  const task = get('tasks', t.taskId);
  if (task) patch('tasks', t.taskId, { mins: task.mins + mins });
  // Ids come from the start time, so two open tabs ending the same countdown save it once.
  for (const [i, part] of splitByDay(t.start, mins).entries()) {
    put('sessions', `s${t.start}-${i}`, { ...part, mode: t.mode, taskId: task ? t.taskId : '', title: task?.title ?? '' });
  }
}

export function startTimer(mode, taskId = '', mins = 0) {
  stopTimer({ quiet: true });
  setPrefs({ timer: { mode, taskId, mins, start: Date.now() } });
}

export function toggleTaskTimer(taskId) {
  if (prefs().timer?.taskId === taskId) stopTimer();
  else startTimer('stopwatch', taskId);
}

/** Ends a focus or break countdown once its time is up. */
export function checkTimer() {
  const t = prefs().timer;
  if (!t || t.mode === 'stopwatch' || timerElapsed() < t.mins) return;
  const wasFocus = t.mode === 'focus';
  stopTimer({ quiet: true });
  notify(wasFocus ? 'Focus session complete' : 'Break over', wasFocus ? 'Nice work. Take a short break.' : 'Ready for the next round?');
  if (wasFocus) celebrate(true);
}
