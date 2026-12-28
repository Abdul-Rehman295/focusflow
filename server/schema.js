// Data models. Every write is checked here: unknown fields are dropped, bad values rejected.
export class Invalid extends Error {}

const fail = (field) => { throw new Invalid(`Invalid value for "${field}"`); };

const str = (max, { min = 0, def } = {}) => (v, f) => {
  if (v === undefined && def !== undefined) return def;
  if (typeof v !== 'string') fail(f);
  const s = v.replaceAll('\0', '').trim(); // Postgres text cannot hold NUL
  if (s.length < min || s.length > max) fail(f);
  return s;
};
const num = (min, max, def) => (v, f) => {
  if (v === undefined && def !== undefined) return def;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(f);
  return v;
};
const int = (min, max, def) => (v, f) => Math.round(num(min, max, def)(v, f));
const bool = (def) => (v, f) => {
  if (v === undefined) return def;
  if (typeof v !== 'boolean') fail(f);
  return v;
};
const oneOf = (values, def) => (v, f) => {
  if (v === undefined && def !== undefined) return def;
  if (!values.includes(v)) fail(f);
  return v;
};
const matching = (re, { empty = false, def } = {}) => (v, f) => {
  if (v === undefined && def !== undefined) return def;
  if (empty && v === '') return v;
  if (typeof v !== 'string' || !re.test(v)) fail(f);
  return v;
};
const list = (item, max) => (v, f) => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) fail(f);
  return v.map((x) => item(x, f));
};
const shape = (fields) => (v, f = 'record') => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(f);
  const out = {};
  for (const [key, check] of Object.entries(fields)) out[key] = check(v[key], key);
  return out;
};

export const ID = /^[A-Za-z0-9_-]{1,40}(\.\d{4}-\d{2}-\d{2})?$/;
const id = matching(/^[A-Za-z0-9_-]{1,40}$/);
const optionalId = matching(/^[A-Za-z0-9_-]{1,40}$/, { empty: true, def: '' });
const date = matching(/^\d{4}-\d{2}-\d{2}$/);
const optionalDate = matching(/^\d{4}-\d{2}-\d{2}$/, { empty: true, def: '' });
const color = matching(/^#[0-9a-fA-F]{6}$/);
const POS = num(-1e14, 1e14, 0);
const TIME = int(0, 1e14, 0);

export const COLLECTIONS = {
  lists: shape({ name: str(60, { min: 1 }), pos: POS, done: bool(false) }),
  tasks: shape({
    listId: id,
    title: str(200, { min: 1 }),
    desc: str(5000, { def: '' }),
    priority: oneOf(['low', 'medium', 'high', 'urgent'], 'medium'),
    category: str(40, { def: '' }),
    labels: list(str(30, { min: 1 }), 10),
    due: optionalDate,
    reminder: matching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, { empty: true, def: '' }),
    repeat: oneOf(['none', 'daily', 'weekdays', 'weekly', 'monthly'], 'none'),
    monthDay: int(0, 31, 0),
    spawned: bool(false),
    subtasks: list(shape({ id, text: str(200, { min: 1 }), done: bool(false) }), 50),
    mins: int(0, 1e7, 0),
    pos: POS,
    createdOn: optionalDate,
    completedAt: TIME,
    completedOn: optionalDate,
  }),
  habits: shape({
    name: str(80, { min: 1 }),
    icon: str(8, { def: '✅' }),
    color,
    schedule: oneOf(['daily', 'weekly', 'custom'], 'daily'),
    days: list(int(0, 6), 7),
    perWeek: int(1, 7, 3),
    createdOn: date,
    archived: bool(false),
    pos: POS,
  }),
  habitLogs: shape({ habitId: id, date }),
  sessions: shape({
    date,
    start: TIME,
    mins: int(1, 1440),
    mode: oneOf(['focus', 'stopwatch'], 'focus'),
    taskId: optionalId,
    title: str(200, { def: '' }),
  }),
  goals: shape({
    title: str(120, { min: 1 }),
    target: num(0.01, 1e9),
    current: num(0, 1e9, 0),
    unit: str(20, { def: '' }),
    due: optionalDate,
    createdOn: optionalDate,
  }),
  journal: shape({ date, text: str(10000, { def: '' }) }),
};

const WIDGETS = ['overview', 'today', 'upcoming', 'habits', 'week', 'challenges', 'goals', 'quote'];

export const DEFAULT_PREFS = {
  workspace: 'My workspace',
  board: 'My board',
  goalMins: 240,
  goalTasks: 5,
  theme: 'system',
  accent: '#0f766e',
  background: 'none',
  gamification: true,
  widgets: WIDGETS.map((w) => ({ id: w, on: true })),
  categories: ['Work', 'Study', 'Personal'],
  labels: [
    { name: 'Personal', color: '#ffa45c' },
    { name: 'Admin', color: '#ea72b8' },
    { name: 'Design', color: '#a393ee' },
    { name: 'Writing', color: '#f6d03f' },
    { name: 'Client', color: '#4f9cff' },
    { name: 'Learning', color: '#6cc6e0' },
  ],
  timer: null,
  onboarded: false,
};

const PREF_FIELDS = {
  workspace: str(40),
  board: str(60, { min: 1 }),
  goalMins: int(15, 960),
  goalTasks: int(1, 50),
  theme: oneOf(['light', 'dark', 'system']),
  accent: color,
  background: oneOf(['none', 'dusk', 'tide', 'dune']),
  gamification: bool(true),
  widgets: list(shape({ id: oneOf(WIDGETS), on: bool(true) }), WIDGETS.length),
  categories: list(str(40, { min: 1 }), 30),
  labels: list(shape({ name: str(30, { min: 1 }), color }), 30),
  timer: (v) => (v === null ? null : shape({
    taskId: optionalId,
    start: TIME,
    mode: oneOf(['stopwatch', 'focus', 'break']),
    mins: int(0, 180, 0),
  })(v, 'timer')),
  onboarded: bool(false),
};

/** Validate a partial preferences object. Only known keys are kept. */
export function cleanPrefs(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail('prefs');
  const out = {};
  for (const [key, value] of Object.entries(patch)) {
    if (Object.hasOwn(PREF_FIELDS, key) && value !== undefined) out[key] = PREF_FIELDS[key](value, key);
  }
  return out;
}

export const cleanName = (v) => str(60, { min: 1 })(v, 'name');
export const cleanAvatar = (v) => str(8, { min: 1 })(v, 'avatar');
export function cleanEmail(v) {
  const s = str(254, { min: 3 })(v, 'email').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail('email');
  return s;
}
export function cleanPassword(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) {
    throw new Invalid('Password must be between 8 and 200 characters');
  }
  return v;
}

/** Validate one {op, collection, id, data} write. */
export function cleanOp(op) {
  if (!op || !Object.hasOwn(COLLECTIONS, op.collection)) fail('collection');
  if (typeof op.id !== 'string' || !ID.test(op.id)) fail('id');
  if (op.op === 'delete') return { op: 'delete', collection: op.collection, id: op.id };
  if (op.op !== 'put') fail('op');
  return { op: 'put', collection: op.collection, id: op.id, data: COLLECTIONS[op.collection](op.data) };
}
