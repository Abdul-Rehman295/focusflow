import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createApi } from '../server/app.js';

// PGlite is Postgres running inside this process, so tests need no database server.
const migrations = new URL('../netlify/database/migrations/', import.meta.url);
const base = 'https://focusflow.test';
let pg;
let pool;
let api;

// PGlite has one connection; like a real pool, hand it to one user at a time.
function singleConnectionPool() {
  let tail = Promise.resolve();
  const connect = async () => {
    const previous = tail;
    let release;
    tail = new Promise((resolve) => { release = resolve; });
    await previous;
    return { query: (text, params) => pg.query(text, params), release };
  };
  return {
    connect,
    async query(text, params) {
      const connection = await connect();
      try { return await connection.query(text, params); } finally { connection.release(); }
    },
  };
}
const start = (options) => { api = createApi({ pool, authLimit: 50, ...options }); };

function client() {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const response = await api(new Request(base + path, {
      method,
      headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), cookie, ...headers },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    }), { ip: '127.0.0.1' });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: response.status, headers: response.headers, body: await response.json().catch(() => null) };
  };
}

const task = (title) => ({ listId: 'l1', title });
const put = (id, data, collection = 'tasks') => ({ op: 'put', collection, id, data });

before(async () => {
  pg = await PGlite.create();
  for (const file of readdirSync(migrations).sort()) await pg.exec(readFileSync(new URL(file, migrations), 'utf8'));
  pool = singleConnectionPool();
  start();
});
after(() => pg.close());

describe('accounts', () => {
  const alice = client();

  it('rejects private routes when signed out', async () => {
    for (const path of ['/api/me', '/api/data', '/api/export']) assert.equal((await alice('GET', path)).status, 401);
    assert.equal((await alice('POST', '/api/batch', { ops: [] })).status, 401);
  });

  it('registers with a secure cookie and never returns the password hash', async () => {
    const r = await alice('POST', '/api/auth/register', { name: 'Alice', email: 'Alice@example.com', password: 'correct horse' });
    assert.equal(r.status, 201);
    assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict;.*; Secure/);
    assert.equal(r.body.email, 'alice@example.com');
    assert.ok(!JSON.stringify(r.body).includes('hash'));
  });

  it('refuses duplicate emails, short passwords and wrong passwords', async () => {
    const other = client();
    assert.equal((await other('POST', '/api/auth/register', { name: 'x', email: 'alice@example.com', password: 'password123' })).status, 409);
    assert.equal((await other('POST', '/api/auth/register', { name: 'x', email: 'x@example.com', password: 'short' })).status, 400);
    assert.equal((await other('POST', '/api/auth/login', { email: 'alice@example.com', password: 'wrong-password' })).status, 401);
  });

  it('refuses cross-origin and non-JSON writes', async () => {
    assert.equal((await alice('POST', '/api/batch', { ops: [] }, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await alice('POST', '/api/batch', { ops: [] }, { 'Content-Type': 'text/plain' })).status, 415);
  });

  it('logs out and back in', async () => {
    await alice('POST', '/api/auth/logout');
    assert.equal((await alice('GET', '/api/me')).status, 401);
    assert.equal((await alice('POST', '/api/auth/login', { email: 'alice@example.com', password: 'correct horse' })).status, 200);
  });
});

describe('data', () => {
  const alice = client();
  const bob = client();
  before(async () => {
    await alice('POST', '/api/auth/login', { email: 'alice@example.com', password: 'correct horse' });
    await bob('POST', '/api/auth/register', { name: 'Bob', email: 'bob@example.com', password: 'another pass' });
  });

  it('creates, updates and deletes records', async () => {
    await alice('POST', '/api/batch', { ops: [put('t1', task('First')), put('t2', task('Second'))] });
    await alice('POST', '/api/batch', { ops: [put('t1', task('First, edited')), { op: 'delete', collection: 'tasks', id: 't2' }] });
    const { body } = await alice('GET', '/api/data');
    assert.deepEqual(body.tasks.map((t) => t.title), ['First, edited']);
  });

  it('applies repeated changes to one record in order', async () => {
    const del = { op: 'delete', collection: 'tasks', id: 't9' };
    await alice('POST', '/api/batch', { ops: [put('t9', task('a')), del, put('t9', task('b')), put('t9', task('c'))] });
    assert.equal((await alice('GET', '/api/data')).body.tasks.find((t) => t.id === 't9').title, 'c');
    await alice('POST', '/api/batch', { ops: [put('t9', task('d')), del] });
    assert.equal((await alice('GET', '/api/data')).body.tasks.length, 1);
  });

  it('keeps every setting when changes arrive together', async () => {
    await Promise.all([alice('PATCH', '/api/me', { prefs: { goalMins: 60 } }), alice('PATCH', '/api/me', { prefs: { goalTasks: 9 } })]);
    const { prefs } = (await alice('GET', '/api/me')).body;
    assert.deepEqual([prefs.goalMins, prefs.goalTasks], [60, 9]);
  });

  it('keeps each user’s records private, even when ids collide', async () => {
    assert.deepEqual((await bob('GET', '/api/data')).body.tasks, []);
    await bob('POST', '/api/batch', { ops: [put('t1', task('Bob’s own'))] });
    await bob('POST', '/api/batch', { ops: [{ op: 'delete', collection: 'tasks', id: 't1' }] });
    assert.equal((await alice('GET', '/api/data')).body.tasks[0].title, 'First, edited');
  });

  it('rejects invalid writes and applies none of the batch', async () => {
    const bad = [
      put('t3', task('')),
      put('t3', { ...task('x'), priority: 'mega' }),
      put('../etc', task('x')),
      put('u1', {}, 'users'),
      put('u1', {}, '__proto__'),
    ];
    for (const op of bad) {
      const r = await alice('POST', '/api/batch', { ops: [put('ok', task('should roll back')), op] });
      assert.equal(r.status, 400);
    }
    assert.equal((await alice('GET', '/api/data')).body.tasks.length, 1);
  });

  it('saves preferences and ignores unknown keys', async () => {
    const r = await alice('PATCH', '/api/me', { prefs: { board: 'Sprint', isAdmin: true } });
    assert.equal(r.body.prefs.board, 'Sprint');
    assert.equal(r.body.prefs.isAdmin, undefined);
    assert.equal((await bob('GET', '/api/me')).body.prefs.board, 'My board');
    assert.equal((await alice('PATCH', '/api/me', { prefs: { accent: 'red;}' } })).status, 400);
  });

  it('exports and restores a backup', async () => {
    const { body: backup } = await alice('GET', '/api/export');
    await alice('POST', '/api/batch', { ops: [{ op: 'delete', collection: 'tasks', id: 't1' }] });
    assert.equal((await alice('POST', '/api/import', backup)).status, 200);
    assert.equal((await alice('GET', '/api/data')).body.tasks.length, 1);
    assert.equal((await alice('POST', '/api/import', { app: 'other' })).status, 400);
    assert.deepEqual((await bob('GET', '/api/data')).body.tasks, []);
  });

  it('keeps data after a server restart', async () => {
    start();
    assert.equal((await alice('GET', '/api/data')).body.tasks[0].title, 'First, edited');
  });

  it('changes password, signing out other sessions', async () => {
    const second = client();
    await second('POST', '/api/auth/login', { email: 'alice@example.com', password: 'correct horse' });
    assert.equal((await alice('POST', '/api/me/password', { current: 'nope', next: 'brand new pass' })).status, 403);
    assert.equal((await alice('POST', '/api/me/password', { current: 'correct horse', next: 'brand new pass' })).status, 200);
    assert.equal((await second('GET', '/api/me')).status, 401);
    assert.equal((await alice('GET', '/api/me')).status, 200);
  });

  it('deletes an account and only that account', async () => {
    assert.equal((await bob('DELETE', '/api/me', { password: 'wrong' })).status, 403);
    assert.equal((await bob('DELETE', '/api/me', { password: 'another pass' })).status, 200);
    assert.equal((await bob('POST', '/api/auth/login', { email: 'bob@example.com', password: 'another pass' })).status, 401);
    assert.equal((await alice('GET', '/api/data')).body.tasks.length, 1);
  });
});

describe('server hardening', () => {
  it('limits repeated password guesses', async () => {
    start({ authLimit: 3 });
    const guess = client();
    const codes = [];
    for (let i = 0; i < 5; i += 1) codes.push((await guess('POST', '/api/auth/login', { email: 'guessed@example.com', password: 'bad' })).status);
    assert.deepEqual(codes, [401, 401, 401, 429, 429]);
  });

  it('can turn sign-up off', async () => {
    start({ allowSignup: false });
    const r = await client()('POST', '/api/auth/register', { name: 'z', email: 'z@example.com', password: 'password123' });
    assert.equal(r.status, 403);
  });
});
