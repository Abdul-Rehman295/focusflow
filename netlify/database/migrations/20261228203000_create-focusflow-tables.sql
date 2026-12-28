CREATE TABLE users (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE,
  pass_hash  TEXT NOT NULL,
  name       TEXT NOT NULL,
  avatar     TEXT NOT NULL DEFAULT '🙂',
  prefs      TEXT NOT NULL DEFAULT '{}',
  created_at BIGINT NOT NULL
);

CREATE TABLE auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);
CREATE INDEX auth_sessions_user_id ON auth_sessions (user_id);

CREATE TABLE records (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, collection, id)
);

-- Counts password attempts. Keys are hashed, so no email or IP address is stored.
CREATE TABLE auth_attempts (
  key_hash TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  until    BIGINT NOT NULL
);
