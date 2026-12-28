// HTTP server: JSON API plus static files. No third-party runtime dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SESSION_DAYS, createSession, destroySession, hashPassword, rateLimiter, userForToken, verifyPassword,
} from './auth.js';
import { openDatabase, transaction } from './db.js';
import {
  COLLECTIONS, DEFAULT_PREFS, Invalid, cleanAvatar, cleanEmail, cleanName, cleanOp, cleanPassword, cleanPrefs,
} from './schema.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};
const MAX_RECORDS = 20000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, extra = {}) {
  res.writeHead(status, {
    ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra,
  });
  res.end(JSON.stringify(body));
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* handled below */ }
  throw new HttpError(400, 'Body must be a JSON object');
}

const cookie = (req, name) => (req.headers.cookie ?? '')
  .split(';').map((c) => c.trim().split('='))
  .find(([k]) => k === name)?.[1];

export function createApp({
  databasePath = ':memory:', secureCookies = false, trustProxy = false, allowSignup = true, authLimit = 10,
} = {}) {
  const db = openDatabase(databasePath);
  const limit = rateLimiter(authLimit, 15 * 60 * 1000);

  const sessionCookie = (token, maxAge) => `ff_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;
  const signedIn = (userId) => ({ 'Set-Cookie': sessionCookie(createSession(db, userId), SESSION_DAYS * 86400) });

  const prefsOf = (user) => ({ ...DEFAULT_PREFS, ...JSON.parse(user.prefs) });
  const profile = (user) => ({
    email: user.email, name: user.name, avatar: user.avatar, createdAt: user.created_at, prefs: prefsOf(user),
  });
  const userById = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

  function allData(userId) {
    const data = Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, []]));
    for (const row of db.prepare('SELECT collection, id, data FROM records WHERE user_id = ?').all(userId)) {
      data[row.collection]?.push({ ...JSON.parse(row.data), id: row.id });
    }
    return data;
  }

  // Every statement is scoped by the signed-in user's id, never by anything the client sends.
  function applyOps(userId, ops) {
    const put = db.prepare(`INSERT INTO records (user_id, collection, id, data, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id, collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);
    const del = db.prepare('DELETE FROM records WHERE user_id = ? AND collection = ? AND id = ?');
    for (const op of ops) {
      if (op.op === 'put') put.run(userId, op.collection, op.id, JSON.stringify(op.data), Date.now());
      else del.run(userId, op.collection, op.id);
    }
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ?').get(userId);
    if (n > MAX_RECORDS) throw new HttpError(413, 'Account storage limit reached');
  }

  const throttle = (req, email) => {
    const ip = (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
    if (!limit(`${ip}|${email}`)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
  };

  const publicRoutes = {
    'GET /api/config': (req, res) => send(res, 200, { allowSignup }),

    'POST /api/auth/register': async (req, res) => {
      if (!allowSignup) throw new HttpError(403, 'Sign-up is turned off on this server');
      const body = await readJson(req, 4096);
      const email = cleanEmail(body.email);
      const name = cleanName(body.name);
      const password = cleanPassword(body.password);
      throttle(req, 'register');
      const hash = await hashPassword(password);
      let id;
      try {
        id = db.prepare('INSERT INTO users (email, pass_hash, name, created_at) VALUES (?, ?, ?, ?)')
          .run(email, hash, name, Date.now()).lastInsertRowid;
      } catch (error) {
        if (String(error.message).includes('UNIQUE')) throw new HttpError(409, 'An account with this email already exists');
        throw error;
      }
      send(res, 201, profile(userById(id)), signedIn(id));
    },

    'POST /api/auth/login': async (req, res) => {
      const body = await readJson(req, 4096);
      const email = cleanEmail(body.email);
      throttle(req, email);
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
      // Hash even for unknown emails so response time does not reveal which accounts exist.
      const ok = user ? await verifyPassword(password, user.pass_hash) : (await hashPassword(password), false);
      if (!ok) throw new HttpError(401, 'Wrong email or password');
      send(res, 200, profile(user), signedIn(user.id));
    },

    'POST /api/auth/logout': (req, res) => {
      destroySession(db, cookie(req, 'ff_session'));
      send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    },
  };

  const privateRoutes = {
    'GET /api/me': (req, res, user) => send(res, 200, profile(user)),

    'PATCH /api/me': async (req, res, user) => {
      const body = await readJson(req, 65536);
      const name = body.name === undefined ? user.name : cleanName(body.name);
      const avatar = body.avatar === undefined ? user.avatar : cleanAvatar(body.avatar);
      const patch = body.prefs === undefined ? {} : cleanPrefs(body.prefs);
      const prefs = JSON.stringify({ ...JSON.parse(userById(user.id).prefs), ...patch });
      db.prepare('UPDATE users SET name = ?, avatar = ?, prefs = ? WHERE id = ?').run(name, avatar, prefs, user.id);
      send(res, 200, profile(userById(user.id)));
    },

    'POST /api/me/password': async (req, res, user) => {
      const body = await readJson(req, 4096);
      throttle(req, `password:${user.id}`);
      if (!(await verifyPassword(String(body.current ?? ''), user.pass_hash))) throw new HttpError(403, 'Current password is wrong');
      const hash = await hashPassword(cleanPassword(body.next));
      db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hash, user.id);
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(user.id); // sign out other devices
      send(res, 200, { ok: true }, signedIn(user.id));
    },

    'DELETE /api/me': async (req, res, user) => {
      const body = await readJson(req, 4096);
      throttle(req, `password:${user.id}`);
      if (!(await verifyPassword(String(body.password ?? ''), user.pass_hash))) throw new HttpError(403, 'Password is wrong');
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id); // sessions and records cascade
      send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    },

    'GET /api/data': (req, res, user) => send(res, 200, allData(user.id)),

    'POST /api/batch': async (req, res, user) => {
      const { ops } = await readJson(req, 2 * 1024 * 1024);
      if (!Array.isArray(ops) || ops.length > 500) throw new HttpError(400, 'Send between 0 and 500 operations');
      const clean = ops.map(cleanOp);
      transaction(db, () => applyOps(user.id, clean));
      send(res, 200, { ok: true });
    },

    'GET /api/export': (req, res, user) => send(res, 200, {
      app: 'focusflow', version: 1, exportedAt: new Date().toISOString(), prefs: prefsOf(user), data: allData(user.id),
    }, { 'Content-Disposition': 'attachment; filename="focusflow-backup.json"' }),

    // Replaces the signed-in user's data with a backup. All or nothing.
    'POST /api/import': async (req, res, user) => {
      const body = await readJson(req, 10 * 1024 * 1024);
      if (body.app !== 'focusflow' || body.version !== 1 || !body.data) throw new HttpError(400, 'This is not a FocusFlow backup');
      const ops = [];
      for (const collection of Object.keys(COLLECTIONS)) {
        for (const record of body.data[collection] ?? []) {
          ops.push(cleanOp({ op: 'put', collection, id: record?.id, data: record }));
        }
      }
      const prefs = cleanPrefs(body.prefs ?? {});
      prefs.timer = null;
      prefs.onboarded = true;
      transaction(db, () => {
        db.prepare('DELETE FROM records WHERE user_id = ?').run(user.id);
        applyOps(user.id, ops);
        db.prepare('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify(prefs), user.id);
      });
      send(res, 200, { imported: ops.length });
    },
  };

  async function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    const file = normalize(join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
    if (!file.startsWith(PUBLIC + sep) || !TYPES[extname(file)]) throw new HttpError(404, 'Not found');
    let body;
    try { body = await readFile(file); } catch { throw new HttpError(404, 'Not found'); }
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[extname(file)], 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (!pathname.startsWith('/api/')) return serveStatic(req, res, decodeURIComponent(pathname));

    // Cross-site request forgery: SameSite cookie, plus JSON-only writes from our own origin.
    if (req.method !== 'GET') {
      if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Send JSON');
      const { origin } = req.headers;
      if (origin && URL.parse(origin)?.host !== req.headers.host) throw new HttpError(403, 'Cross-origin request refused');
    }

    const route = `${req.method} ${pathname}`;
    if (Object.hasOwn(publicRoutes, route)) return publicRoutes[route](req, res);
    const user = userForToken(db, cookie(req, 'ff_session'));
    if (!user) throw new HttpError(401, 'Please sign in');
    if (Object.hasOwn(privateRoutes, route)) return privateRoutes[route](req, res, user);
    throw new HttpError(404, 'Not found');
  }

  const server = createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (error) {
      const status = error instanceof Invalid ? 400 : error.status ?? (error instanceof URIError ? 400 : 500);
      if (status === 500) console.error(error);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong' : error.message });
      else res.end();
    }
  });
  server.on('close', () => db.close());
  return server;
}
