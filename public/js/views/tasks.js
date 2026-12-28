// Kanban board, list view, completed history, filters and the task editor.
import {
  addList, addTask, deleteList, deleteTask, lists, moveList, moveTask, setListDone, sortByDue,
  tasksIn, toggleDone, toggleTaskTimer,
} from '../actions.js';
import { addDays, between, duration, iso, nice } from '../logic.js';
import { all, get, patch, prefs, uid } from '../store.js';
import {
  $, $$, closeDialog, confirmed, empty, esc, icon, openDialog, progress,
} from '../ui.js';

export const filter = { q: '', label: '', priority: '', category: '', due: '' };
let mode = 'board'; // board | list | history
let composer = null; // list id, or '*' for a new list
let sorters = [];

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const filtering = () => Object.values(filter).some(Boolean);

export function matches(t) {
  const today = iso();
  const text = `${t.title} ${t.desc} ${t.subtasks.map((s) => s.text).join(' ')}`.toLowerCase();
  if (filter.q && !text.includes(filter.q.toLowerCase())) return false;
  if (filter.label && !t.labels.includes(filter.label)) return false;
  if (filter.priority && t.priority !== filter.priority) return false;
  if (filter.category && t.category !== filter.category) return false;
  if (filter.due === 'over') return !t.completedAt && t.due && t.due < today;
  if (filter.due === 'today') return !t.completedAt && t.due === today;
  if (filter.due === 'week') return !t.completedAt && t.due >= today && t.due <= addDays(today, 7);
  if (filter.due === 'none') return !t.due;
  return true;
}

const labelChip = (name) => {
  const color = prefs().labels.find((l) => l.name === name)?.color ?? '#cbd5e1';
  return `<span class="tag" style="background:${esc(color)}">${esc(name)}</span>`;
};

export function taskCard(t, { draggable = true } = {}) {
  const today = iso();
  const running = prefs().timer?.taskId === t.id;
  const dueClass = t.completedAt ? 'ok' : t.due < today ? 'over' : t.due <= addDays(today, 1) ? 'soon' : '';
  const subs = t.subtasks.length ? `<span class="chip" title="Checklist">${icon('check')}${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length}</span>` : '';
  const timer = t.completedAt
    ? (t.mins ? `<span class="chip">${icon('focus')}${duration(t.mins)}</span>` : '')
    : `<button class="chip ${running ? 'run' : ''}" data-act="task-timer" data-id="${t.id}" title="${running ? 'Stop' : 'Start'} timer" aria-label="${running ? 'Stop' : 'Start'} timer for ${esc(t.title)}">${icon(running ? 'stop' : 'play')}${running ? `<span data-live="${t.mins}"></span>` : t.mins ? duration(t.mins) : ''}</button>`;
  return `<article class="card ${t.completedAt ? 'is-done' : ''} ${draggable ? '' : 'flat'}" data-id="${t.id}">
    <button class="tick p-${t.priority}" data-act="toggle-task" data-id="${t.id}" aria-pressed="${!!t.completedAt}" aria-label="${t.completedAt ? 'Reopen' : 'Complete'} ${esc(t.title)}">${icon('check')}</button>
    <div class="body">
      <button class="title" data-act="edit-task" data-id="${t.id}">${esc(t.title)}</button>
      <div class="meta">
        ${t.priority === 'medium' ? '' : `<span class="pri p-${t.priority}">${t.priority}</span>`}
        ${t.category ? `<span class="chip">${esc(t.category)}</span>` : ''}
        ${t.labels.map(labelChip).join('')}
        ${t.due ? `<span class="chip ${dueClass}" title="${dueClass === 'over' ? 'Overdue' : 'Due'}">${icon('cal')}${nice(t.due)}</span>` : ''}
        ${t.repeat !== 'none' ? `<span class="chip" title="Repeats ${t.repeat}">↻ ${t.repeat}</span>` : ''}
        ${subs}${timer}
      </div>
    </div>
  </article>`;
}

const options = (values, selected, first) => `<option value="">${first}</option>${values.map((v) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;

function toolbar() {
  const p = prefs();
  return `<div class="toolbar">
    <div class="seg" role="group" aria-label="View">${[['board', 'Board'], ['list', 'List'], ['history', 'Completed']]
    .map(([id, name]) => `<button data-act="task-mode" data-mode="${id}" aria-pressed="${mode === id}">${name}</button>`).join('')}</div>
    <input id="search" type="search" data-filter="q" placeholder="Search tasks ( / )" aria-label="Search tasks" value="${esc(filter.q)}">
    <select data-filter="priority" aria-label="Priority">${options(PRIORITIES, filter.priority, 'Any priority')}</select>
    <select data-filter="category" aria-label="Category">${options(p.categories, filter.category, 'Any category')}</select>
    <select data-filter="label" aria-label="Label">${options(p.labels.map((l) => l.name), filter.label, 'Any label')}</select>
    <select data-filter="due" aria-label="Due date">${[['', 'Any date'], ['today', 'Due today'], ['over', 'Overdue'], ['week', 'Next 7 days'], ['none', 'No date']]
    .map(([v, n]) => `<option value="${v}" ${filter.due === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
    ${filtering() ? '<button class="btn" data-act="clear-filters">Clear</button>' : ''}
    <button class="btn primary" data-act="new-task">${icon('plus')}New task</button>
  </div>`;
}

function board() {
  const columns = lists().map((l) => {
    const rows = tasksIn(l.id);
    const shown = rows.filter(matches);
    return `<section class="column" data-list="${l.id}">
      <header><h2>${esc(l.name)}</h2><span class="count">${filtering() ? `${shown.length}/${rows.length}` : rows.length}</span>
        <button class="icon-btn" data-act="list-menu" data-id="${l.id}" aria-label="Options for ${esc(l.name)}">${icon('dots')}</button></header>
      <div class="cards" data-list="${l.id}">${shown.map((t) => taskCard(t)).join('')}</div>
      ${composer === l.id
    ? `<form class="composer" data-form="card" data-list="${l.id}"><input id="compose" name="title" maxlength="200" placeholder="What needs doing?" aria-label="Task title" required><div class="row"><button class="btn primary">Add</button><button type="button" class="btn" data-act="compose" data-id="">Cancel</button></div></form>`
    : `<button class="add" data-act="compose" data-id="${l.id}">${icon('plus')}Add a task</button>`}
    </section>`;
  }).join('');
  const newList = composer === '*'
    ? '<form class="column composer" data-form="list"><input id="compose" name="name" maxlength="60" placeholder="List name" aria-label="List name" required><div class="row"><button class="btn primary">Add list</button><button type="button" class="btn" data-act="compose" data-id="">Cancel</button></div></form>'
    : `<button class="column new-list" data-act="compose" data-id="*">${icon('plus')}Add another list</button>`;
  return `<div class="board" data-scroll="board">${columns}${newList}</div>`;
}

function listView() {
  const open = all('tasks').filter((t) => !t.completedAt && matches(t))
    .sort((a, b) => PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority) || (a.due || '9999').localeCompare(b.due || '9999'));
  if (!open.length) return empty(filtering() ? 'No matching tasks' : 'Nothing open', filtering() ? 'Try clearing a filter.' : 'Add a task to get started.');
  return `<div class="stack narrow">${open.map((t) => taskCard(t, { draggable: false })).join('')}</div>`;
}

function history() {
  const done = all('tasks').filter((t) => t.completedAt && matches(t)).sort((a, b) => b.completedAt - a.completedAt);
  if (!done.length) return empty('No completed tasks yet', 'Tasks you finish show up here.');
  const days = Map.groupBy ? Map.groupBy(done, (t) => t.completedOn) : done.reduce((m, t) => m.set(t.completedOn, [...(m.get(t.completedOn) ?? []), t]), new Map());
  return `<div class="stack narrow">${[...days].map(([day, rows]) => `<h3>${nice(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>${rows.map((t) => taskCard(t, { draggable: false })).join('')}`).join('')}</div>`;
}

export const tasksView = () => `<h1>${esc(prefs().board)}</h1>${toolbar()}${{ board, list: listView, history }[mode]()}`;

export function mountBoard() {
  sorters.forEach((s) => s.destroy());
  sorters = [];
  const root = $('.board');
  if (!root || !window.Sortable) return;
  const common = { animation: 150, delay: 180, delayOnTouchOnly: true };
  $$('.cards', root).forEach((el) => sorters.push(window.Sortable.create(el, {
    ...common,
    group: 'cards',
    draggable: '.card',
    filter: '.tick, .chip',
    preventOnFilter: false,
    onEnd: (e) => moveTask(e.item.dataset.id, e.to.dataset.list, e.item.previousElementSibling?.dataset.id, e.item.nextElementSibling?.dataset.id),
  })));
  sorters.push(window.Sortable.create(root, {
    ...common,
    draggable: 'section.column',
    handle: 'header',
    filter: '.icon-btn',
    preventOnFilter: false,
    onEnd: (e) => moveList(e.item.dataset.list, e.item.previousElementSibling?.dataset.list, e.item.nextElementSibling?.dataset.list),
  }));
}

/* ---------- list options ---------- */
function listMenu(listId) {
  const list = get('lists', listId);
  openDialog(`<h2>List options</h2>
    <form data-form="rename-list" data-id="${listId}"><label>Name<input name="name" maxlength="60" value="${esc(list.name)}" required></label><button class="btn primary">Rename</button></form>
    <div class="menu">
      <button data-act="list-op" data-op="sort" data-id="${listId}">Sort by due date</button>
      <button data-act="list-op" data-op="done" data-id="${listId}">${list.done ? 'Stop treating tasks here as completed' : 'Treat tasks here as completed'}</button>
      <button data-act="list-op" data-op="left" data-id="${listId}">Move list left</button>
      <button data-act="list-op" data-op="right" data-id="${listId}">Move list right</button>
      <button class="danger" data-act="list-op" data-op="delete" data-id="${listId}">Delete list and its tasks</button>
    </div>`);
}

/* ---------- task editor ---------- */
const subtaskRow = (s) => `<li data-sub="${esc(s.id)}"><input type="checkbox" ${s.done ? 'checked' : ''} aria-label="Done"><input type="text" maxlength="200" value="${esc(s.text)}" aria-label="Step"><button type="button" class="icon-btn" data-act="remove-sub" aria-label="Remove step">${icon('x')}</button></li>`;

export function editTask(id, preset = {}) {
  const t = id ? get('tasks', id) : {
    title: '', desc: '', priority: 'medium', category: '', labels: [], due: '', reminder: '', repeat: 'none', subtasks: [], mins: 0, listId: lists().find((l) => !l.done)?.id ?? '', ...preset,
  };
  if (!t) return;
  const p = prefs();
  const done = t.subtasks.filter((s) => s.done).length;
  openDialog(`<form data-form="task" data-id="${id ?? ''}" data-mins="${t.mins}">
    <h2>${id ? 'Edit task' : 'New task'}</h2>
    <label>Title<input name="title" maxlength="200" value="${esc(t.title)}" required autofocus></label>
    <div class="grid2">
      <label>List<select name="listId">${lists().map((l) => `<option value="${l.id}" ${l.id === t.listId ? 'selected' : ''}>${esc(l.name)}</option>`).join('') || '<option value="">To do</option>'}</select></label>
      <label>Priority<select name="priority">${PRIORITIES.map((v) => `<option ${v === t.priority ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Category<select name="category">${options(p.categories, t.category, 'None')}</select></label>
      <label>Repeat<select name="repeat">${['none', 'daily', 'weekdays', 'weekly', 'monthly'].map((v) => `<option ${v === t.repeat ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Due date<input type="date" name="due" value="${t.due}"></label>
      <label>Reminder<input type="datetime-local" name="reminder" value="${t.reminder}"></label>
    </div>
    <p class="hint">Reminders appear only while FocusFlow is open in a browser tab.</p>
    <fieldset><legend>Labels</legend><div class="checks">${p.labels.map((l) => `<label class="check" style="--c:${esc(l.color)}"><input type="checkbox" name="labels" value="${esc(l.name)}" ${t.labels.includes(l.name) ? 'checked' : ''}><span>${esc(l.name)}</span></label>`).join('')}</div></fieldset>
    <fieldset><legend>Checklist</legend>${t.subtasks.length ? progress(done / t.subtasks.length) : ''}
      <ul class="subtasks">${t.subtasks.map(subtaskRow).join('')}</ul><button type="button" class="btn" data-act="add-sub">${icon('plus')}Add step</button></fieldset>
    <label>Notes<textarea name="desc" rows="4" maxlength="5000" placeholder="Notes, links, next steps">${esc(t.desc)}</textarea></label>
    <label>Time logged (minutes)<input type="number" name="mins" min="0" value="${t.mins}"></label>
    <div class="row"><button class="btn primary">Save</button><button type="button" class="btn" data-act="close">Cancel</button>
      ${id ? `<span class="grow"></span><button type="button" class="btn danger" data-act="delete-task" data-id="${id}">Delete</button>` : ''}</div>
  </form>`);
}

function saveTask(form) {
  const f = new FormData(form);
  const id = form.dataset.id;
  const subtasks = $$('[data-sub]', form).map((li) => ({
    id: li.dataset.sub, done: li.children[0].checked, text: li.children[1].value.trim(),
  })).filter((s) => s.text);
  const fields = {
    title: f.get('title').trim(),
    priority: f.get('priority'),
    category: f.get('category'),
    repeat: f.get('repeat'),
    due: f.get('due'),
    reminder: f.get('reminder'),
    desc: f.get('desc').trim(),
    labels: f.getAll('labels'),
    subtasks,
  };
  if (!fields.title) return;
  const listId = f.get('listId');
  const typed = Math.max(0, Math.round(Number(f.get('mins')) || 0));
  if (!id) {
    addTask({ ...fields, listId, mins: typed });
  } else if (get('tasks', id)) {
    const current = get('tasks', id);
    // Only overwrite logged time if the user edited it: a timer may have added minutes meanwhile.
    if (typed !== Number(form.dataset.mins)) fields.mins = typed;
    if (fields.due !== current.due) fields.monthDay = 0;
    patch('tasks', id, fields);
    if (listId && listId !== current.listId) moveTask(id, listId, tasksIn(listId).at(-1)?.id);
  }
  closeDialog();
}

/* ---------- events ---------- */
export const taskActions = {
  'task-mode': (el, rerender) => { mode = el.dataset.mode; rerender(); },
  'clear-filters': (el, rerender) => { Object.keys(filter).forEach((k) => { filter[k] = ''; }); rerender(); },
  compose: (el, rerender) => { composer = el.dataset.id || null; rerender(); $('#compose')?.focus(); },
  'new-task': () => editTask(null),
  'edit-task': (el) => editTask(el.dataset.id),
  'toggle-task': (el) => toggleDone(el.dataset.id),
  'task-timer': (el) => toggleTaskTimer(el.dataset.id),
  'delete-task': (el) => { if (confirmed(el, 'Click again to delete')) { deleteTask(el.dataset.id); closeDialog(); } },
  'add-sub': (el) => {
    const ul = $('.subtasks', el.closest('form'));
    if (ul.children.length >= 50) return;
    ul.insertAdjacentHTML('beforeend', subtaskRow({ id: uid(), text: '', done: false }));
    ul.lastElementChild.children[1].focus();
  },
  'remove-sub': (el) => el.closest('li').remove(),
  'list-menu': (el) => listMenu(el.dataset.id),
  'list-op': (el) => {
    const { id, op } = el.dataset;
    const all_ = lists();
    const i = all_.findIndex((l) => l.id === id);
    if (op === 'delete') {
      if (!confirmed(el, 'Click again: this also removes their history')) return;
      deleteList(id);
    }
    if (op === 'sort') sortByDue(id);
    if (op === 'done') setListDone(id, !get('lists', id).done);
    if (op === 'left' && i > 0) patch('lists', id, { pos: between(all_[i - 2]?.pos, all_[i - 1].pos) });
    if (op === 'right' && i < all_.length - 1) patch('lists', id, { pos: between(all_[i + 1].pos, all_[i + 2]?.pos) });
    closeDialog();
  },
};

export const taskForms = {
  task: saveTask,
  card: (form, rerender) => {
    const title = form.elements.title.value.trim();
    if (!title) return;
    form.elements.title.value = '';
    addTask({ title, listId: form.dataset.list });
    queueMicrotask(() => $('#compose')?.focus());
  },
  list: (form) => {
    const name = form.elements.name.value.trim();
    if (!name) return;
    composer = null;
    addList(name);
  },
  'rename-list': (form) => {
    const name = form.elements.name.value.trim();
    if (name) patch('lists', form.dataset.id, { name });
    closeDialog();
  },
};
