import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const SCRYPT = { N: 16384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 };
export const SESSION_DAYS = 30;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64, SCRYPT);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, key] = stored.split(':');
  const expected = Buffer.from(key, 'hex');
  const actual = await derive(password, Buffer.from(salt, 'hex'), expected.length, SCRYPT);
  return timingSafeEqual(actual, expected);
}

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  await db.query('DELETE FROM auth_sessions WHERE expires_at < $1', [Date.now()]);
  await db.query('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
    [sha256(token), userId, Date.now() + SESSION_DAYS * 864e5]);
  return token;
}

export async function userForToken(db, token) {
  if (!token) return null;
  const { rows } = await db.query(`SELECT u.* FROM auth_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > $2`, [sha256(token), Date.now()]);
  return rows[0] ?? null;
}

export async function destroySession(db, token) {
  if (token) await db.query('DELETE FROM auth_sessions WHERE token_hash = $1', [sha256(token)]);
}

/** Limits password guessing. Counts live in the database because functions keep no memory between requests. */
export function rateLimiter(db, max, windowMs) {
  return async (key) => {
    const now = Date.now();
    await db.query('DELETE FROM auth_attempts WHERE until < $1', [now]);
    const { rows } = await db.query(`INSERT INTO auth_attempts (key_hash, count, until) VALUES ($1, 1, $2)
      ON CONFLICT (key_hash) DO UPDATE SET count = auth_attempts.count + 1 RETURNING count`, [sha256(key), now + windowMs]);
    return rows[0].count <= max;
  };
}
