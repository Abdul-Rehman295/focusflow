// JSON API. Takes a web Request, returns a web Response; netlify/functions/api.mjs connects it to Netlify.
import {
  SESSION_DAYS, createSession, destroySession, hashPassword, rateLimiter, userForToken, verifyPassword,
} from './auth.js';
import { transaction } from './db.js';
import {
  COLLECTIONS, DEFAULT_PREFS, Invalid, cleanAvatar, cleanEmail, cleanName, cleanOp, cleanPassword, cleanPrefs,
} from './schema.js';

const MAX_RECORDS = 20000;
const MAX_IMPORT = 5.5 * 1024 * 1024; // Netlify Functions accept request bodies up to 6 MB
const UNIQUE_VIOLATION = '23505';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(status, body, extra = {}) {
  // Streamed, because Netlify caps buffered responses at 6 MB and a full account can be larger.
  return new Response(new Blob([JSON.stringify(body)]).stream(), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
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

const cookie = (req, name) => (req.headers.get('cookie') ?? '')
  .split(';').map((c) => c.trim().split('='))
  .find(([k]) => k === name)?.[1];

export function createApi({ pool, allowSignup = true, authLimit = 10 }) {
  const limit = rateLimiter(pool, authLimit, 15 * 60 * 1000);

  const sessionCookie = (req, token, maxAge) => `ff_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${req.url.startsWith('https:') ? '; Secure' : ''}`;
  const signedIn = async (req, userId, db = pool) => ({
    'Set-Cookie': sessionCookie(req, await createSession(db, userId), SESSION_DAYS * 86400),
  });
  const signedOut = (req) => ({ 'Set-Cookie': sessionCookie(req, '', 0) });

  const prefsOf = (user) => ({ ...DEFAULT_PREFS, ...JSON.parse(user.prefs) });
  const profile = (user) => ({
    email: user.email, name: user.name, avatar: user.avatar, createdAt: Number(user.created_at), prefs: prefsOf(user),
  });

  async function allData(userId) {
    const data = Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, []]));
    const { rows } = await pool.query('SELECT collection, id, data FROM records WHERE user_id = $1 ORDER BY collection, id', [userId]);
    for (const row of rows) data[row.collection]?.push({ ...JSON.parse(row.data), id: row.id });
    return data;
  }

  // Every statement is scoped by the signed-in user's id, never by anything the client sends.
  async function applyOps(db, userId, ops) {
    // The last operation on a record wins, so the batch becomes one upsert and one delete.
    const final = [...new Map(ops.map((op) => [`${op.collection}/${op.id}`, op])).values()];
    const puts = final.filter((op) => op.op === 'put');
    const deletes = final.filter((op) => op.op === 'delete');
    const columns = (list) => [list.map((op) => op.collection), list.map((op) => op.id)];
    if (puts.length) {
      await db.query(`INSERT INTO records (user_id, collection, id, data, updated_at)
        SELECT $1::int, t.collection, t.id, t.data, $2::bigint
        FROM unnest($3::text[], $4::text[], $5::text[]) AS t(collection, id, data)
        ON CONFLICT (user_id, collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      [userId, Date.now(), ...columns(puts), puts.map((op) => JSON.stringify(op.data))]);
    }
    if (deletes.length) {
      await db.query(`DELETE FROM records r USING unnest($2::text[], $3::text[]) AS t(collection, id)
        WHERE r.user_id = $1 AND r.collection = t.collection AND r.id = t.id`, [userId, ...columns(deletes)]);
    }
    const { rows } = await db.query('SELECT COUNT(*) AS n FROM records WHERE user_id = $1', [userId]);
    if (Number(rows[0].n) > MAX_RECORDS) throw new HttpError(413, 'Account storage limit reached');
  }

  // Writes from one account take turns, so two devices cannot deadlock or lose each other's settings.
  const lockUser = async (db, id) => {
    const { rows } = await db.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw new HttpError(401, 'Please sign in');
    return rows[0];
  };

  const throttle = async (ip, key) => {
    if (!(await limit(`${ip}|${key}`))) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
  };

  const publicRoutes = {
    'GET /api/config': () => send(200, { allowSignup }),

    'POST /api/auth/register': async (req, { ip }) => {
      if (!allowSignup) throw new HttpError(403, 'Sign-up is turned off on this server');
      const body = await readJson(req, 4096);
      const email = cleanEmail(body.email);
      const name = cleanName(body.name);
      const password = cleanPassword(body.password);
      await throttle(ip, 'register');
      const hash = await hashPassword(password);
      let user;
      try {
        ({ rows: [user] } = await pool.query(
          'INSERT INTO users (email, pass_hash, name, created_at) VALUES ($1, $2, $3, $4) RETURNING *',
          [email, hash, name, Date.now()],
        ));
      } catch (error) {
        if (error.code === UNIQUE_VIOLATION) throw new HttpError(409, 'An account with this email already exists');
        throw error;
      }
      return send(201, profile(user), await signedIn(req, user.id));
    },

    'POST /api/auth/login': async (req, { ip }) => {
      const body = await readJson(req, 4096);
      const email = cleanEmail(body.email);
      await throttle(ip, email);
      const { rows: [user] } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
      const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
      // Hash even for unknown emails so response time does not reveal which accounts exist.
      const ok = user ? await verifyPassword(password, user.pass_hash) : (await hashPassword(password), false);
      if (!ok) throw new HttpError(401, 'Wrong email or password');
      return send(200, profile(user), await signedIn(req, user.id));
    },

    'POST /api/auth/logout': async (req) => {
      await destroySession(pool, cookie(req, 'ff_session'));
      return send(200, { ok: true }, signedOut(req));
    },
  };

  const privateRoutes = {
    'GET /api/me': (req, { user }) => send(200, profile(user)),

    'PATCH /api/me': async (req, { user }) => {
      const body = await readJson(req, 65536);
      const name = body.name === undefined ? undefined : cleanName(body.name);
      const avatar = body.avatar === undefined ? undefined : cleanAvatar(body.avatar);
      const patch = body.prefs === undefined ? {} : cleanPrefs(body.prefs);
      const updated = await transaction(pool, async (db) => {
        const current = await lockUser(db, user.id);
        const prefs = JSON.stringify({ ...JSON.parse(current.prefs), ...patch });
        const { rows } = await db.query('UPDATE users SET name = $1, avatar = $2, prefs = $3 WHERE id = $4 RETURNING *',
          [name ?? current.name, avatar ?? current.avatar, prefs, user.id]);
        return rows[0];
      });
      return send(200, profile(updated));
    },

    'POST /api/me/password': async (req, { user, ip }) => {
      const body = await readJson(req, 4096);
      await throttle(ip, `password:${user.id}`);
      if (!(await verifyPassword(String(body.current ?? ''), user.pass_hash))) throw new HttpError(403, 'Current password is wrong');
      const hash = await hashPassword(cleanPassword(body.next));
      const headers = await transaction(pool, async (db) => {
        await db.query('UPDATE users SET pass_hash = $1 WHERE id = $2', [hash, user.id]);
        await db.query('DELETE FROM auth_sessions WHERE user_id = $1', [user.id]); // sign out other devices
        return signedIn(req, user.id, db);
      });
      return send(200, { ok: true }, headers);
    },

    'DELETE /api/me': async (req, { user, ip }) => {
      const body = await readJson(req, 4096);
      await throttle(ip, `password:${user.id}`);
      if (!(await verifyPassword(String(body.password ?? ''), user.pass_hash))) throw new HttpError(403, 'Password is wrong');
      await pool.query('DELETE FROM users WHERE id = $1', [user.id]); // sessions and records cascade
      return send(200, { ok: true }, signedOut(req));
    },

    'GET /api/data': async (req, { user }) => send(200, await allData(user.id)),

    'POST /api/batch': async (req, { user }) => {
      const { ops } = await readJson(req, 2 * 1024 * 1024);
      if (!Array.isArray(ops) || ops.length > 500) throw new HttpError(400, 'Send between 0 and 500 operations');
      const clean = ops.map(cleanOp);
      await transaction(pool, async (db) => {
        await lockUser(db, user.id);
        await applyOps(db, user.id, clean);
      });
      return send(200, { ok: true });
    },

    'GET /api/export': async (req, { user }) => send(200, {
      app: 'focusflow', version: 1, exportedAt: new Date().toISOString(), prefs: prefsOf(user), data: await allData(user.id),
    }, { 'Content-Disposition': 'attachment; filename="focusflow-backup.json"' }),

    // Replaces the signed-in user's data with a backup. All or nothing.
    'POST /api/import': async (req, { user }) => {
      const body = await readJson(req, MAX_IMPORT);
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
      await transaction(pool, async (db) => {
        await lockUser(db, user.id);
        await db.query('DELETE FROM records WHERE user_id = $1', [user.id]);
        await applyOps(db, user.id, ops);
        await db.query('UPDATE users SET prefs = $1 WHERE id = $2', [JSON.stringify(prefs), user.id]);
      });
      return send(200, { imported: ops.length });
    },
  };

  async function handle(req, ip) {
    const url = new URL(req.url);

    // Cross-site request forgery: SameSite cookie, plus JSON-only writes from our own origin.
    if (req.method !== 'GET') {
      if (!req.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Send JSON');
      const origin = req.headers.get('origin');
      if (origin && URL.parse(origin)?.host !== url.host) throw new HttpError(403, 'Cross-origin request refused');
    }

    const route = `${req.method} ${url.pathname}`;
    if (Object.hasOwn(publicRoutes, route)) return publicRoutes[route](req, { ip });
    const user = await userForToken(pool, cookie(req, 'ff_session'));
    if (!user) throw new HttpError(401, 'Please sign in');
    if (Object.hasOwn(privateRoutes, route)) return privateRoutes[route](req, { ip, user });
    throw new HttpError(404, 'Not found');
  }

  return async (req, { ip = 'unknown' } = {}) => {
    try {
      return await handle(req, ip);
    } catch (error) {
      const status = error instanceof Invalid ? 400 : error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      return send(status, { error: status === 500 ? 'Something went wrong' : error.message });
    }
  };
}
