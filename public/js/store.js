// Client state. Changes show immediately, then are saved to the server in order.
// A change that cannot reach the server stays queued and is retried.

export const state = {
  user: null,
  data: null, // { collection: Map<id, record> }
  status: 'saved', // saved | saving | offline
};

const queue = [];
let flushing = false;
let listener = () => {};
let onError = () => {};
export const subscribe = (fn, errorFn) => { listener = fn; onError = errorFn; };
const emit = () => listener();

export async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(json.error || 'Request failed');
    error.status = response.status;
    throw error;
  }
  return json;
}

const toMaps = (data) => Object.fromEntries(
  Object.entries(data).map(([name, rows]) => [name, new Map(rows.map((r) => [r.id, r]))]),
);

export async function load() {
  const [user, data] = await Promise.all([api('GET', '/api/me'), api('GET', '/api/data')]);
  state.user = user;
  state.data = toMaps(data);
}

/** Pick up changes made on another device, only when nothing is waiting to be saved. */
export async function refresh() {
  if (!state.user || queue.length || flushing) return;
  try {
    await load();
    if (!queue.length) emit();
  } catch (error) {
    if (error.status === 401) location.reload();
  }
}

export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => (b % 36).toString(36)).join('');
export const all = (collection) => [...state.data[collection].values()];
export const get = (collection, id) => state.data[collection].get(id);
export const prefs = () => state.user.prefs;

export function put(collection, id, record) {
  const { id: _ignored, ...data } = record;
  state.data[collection].set(id, { ...data, id });
  queue.push({ kind: 'op', op: { op: 'put', collection, id, data } });
  changed();
}

export const patch = (collection, id, changes) => {
  const current = get(collection, id);
  if (current) put(collection, id, { ...current, ...changes });
};

export function remove(collection, id) {
  if (!state.data[collection].delete(id)) return;
  queue.push({ kind: 'op', op: { op: 'delete', collection, id } });
  changed();
}

export function setPrefs(changes) {
  Object.assign(state.user.prefs, changes);
  queue.push({ kind: 'me', body: { prefs: changes } });
  changed();
}

export function setProfile(changes) {
  Object.assign(state.user, changes);
  queue.push({ kind: 'me', body: changes });
  changed();
}

let scheduled = false;
function changed() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { // group everything one action changed into one render and one request
    scheduled = false;
    emit();
    flush();
  });
}

export const pending = () => queue.length > 0 || flushing;

export async function flush() {
  if (flushing) return;
  flushing = true;
  while (queue.length) {
    setStatus('saving');
    let count = 1;
    if (queue[0].kind === 'op') while (count < 500 && queue[count]?.kind === 'op') count += 1;
    const items = queue.slice(0, count);
    try {
      if (items[0].kind === 'op') await api('POST', '/api/batch', { ops: items.map((i) => i.op) });
      else await api('PATCH', '/api/me', items[0].body);
      queue.splice(0, count);
    } catch (error) {
      if (error.status === 401) { queue.length = 0; location.reload(); break; }
      if (!error.status || error.status >= 500) { // network or server trouble: keep and retry
        flushing = false;
        setStatus('offline');
        setTimeout(flush, 5000);
        return;
      }
      queue.splice(0, count); // the server refused it; show what is really saved
      onError(`Not saved: ${error.message}`);
      await load().catch(() => {});
      emit();
    }
  }
  flushing = false;
  setStatus('saved');
}

function setStatus(status) {
  state.status = status;
  const el = document.querySelector('#saveState');
  if (el) {
    el.dataset.state = status;
    el.textContent = { saved: 'All changes saved', saving: 'Saving…', offline: 'Not saved yet, retrying…' }[status];
  }
}
