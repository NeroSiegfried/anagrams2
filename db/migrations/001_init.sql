-- Anagrams v2 — the single schema for durable data (AD-12). Apply with `npm run db:migrate`.
--
-- Live game state never touches Postgres (AD-6): rooms, rounds, presence and the dictionary are in memory.
-- The database holds accounts, sessions, preferences, finished results, the leaderboard and a definition cache,
-- and is written off the gameplay path (once per finished game).
--
-- Compatibility: `users`, `sessions` and `user_preferences` use the same columns as v1, and are created only if
-- missing, so an existing v1 database keeps its accounts (bcrypt hashes in users.password) and sessions. Every other
-- object is new. Nothing here drops or rewrites v1 data; v1-only tables (games, scores, words, …) are left untouched.
--
-- Format rule for the migration runner: plain DDL only, one statement per `;` at the end of a line, no `;` inside
-- literals, no procedural function bodies.

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  password      TEXT,
  display_name  TEXT,
  avatar        TEXT,
  is_verified   BOOLEAN DEFAULT false,
  last_login_at TIMESTAMP,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- v1 databases created before display names existed
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT;
CREATE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

-- Account sessions. `session_token` is carried inside the signed httpOnly identity cookie (never localStorage).
CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY,
  session_token TEXT UNIQUE NOT NULL,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires       TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);

-- Reserved for syncing client preferences across devices (no endpoint uses it yet; v1-compatible columns).
CREATE TABLE IF NOT EXISTS user_preferences (
  id             TEXT PRIMARY KEY,
  user_id        TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  letter_count   INTEGER DEFAULT 6,
  round_duration INTEGER DEFAULT 60,
  sound_enabled  BOOLEAN DEFAULT true,
  music_enabled  BOOLEAN DEFAULT true,
  theme          TEXT DEFAULT 'light',
  language       TEXT DEFAULT 'en',
  notifications  BOOLEAN DEFAULT true
);

-- One row per finished solo game of an account. Words were re-judged by the server before insert.
CREATE TABLE IF NOT EXISTS solo_results (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id    TEXT NOT NULL,
  length       SMALLINT NOT NULL CHECK (length BETWEEN 5 AND 10),
  score        INTEGER NOT NULL CHECK (score >= 0),
  words        JSONB NOT NULL,
  word_count   INTEGER NOT NULL,
  max_score    INTEGER NOT NULL,
  total_words  INTEGER NOT NULL,
  duration_sec INTEGER NOT NULL,
  played_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solo_results_user_length_idx ON solo_results (user_id, length, score DESC);
CREATE INDEX IF NOT EXISTS solo_results_length_score_idx ON solo_results (length, score DESC, played_at);

-- One row per participant of a finished multiplayer round (written when at least one participant has an account).
CREATE TABLE IF NOT EXISTS round_results (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_code    TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  seed         TEXT NOT NULL,
  length       SMALLINT NOT NULL,
  duration_sec INTEGER NOT NULL,
  player_id    TEXT NOT NULL,
  user_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  name         TEXT NOT NULL,
  score        INTEGER NOT NULL,
  words        JSONB NOT NULL,
  rank         SMALLINT NOT NULL,
  players      SMALLINT NOT NULL,
  ended_at     TIMESTAMPTZ NOT NULL,
  UNIQUE (room_code, round_number, player_id, ended_at)
);
CREATE INDEX IF NOT EXISTS round_results_user_idx ON round_results (user_id, ended_at DESC);

-- Cache of dictionaryapi.dev lookups (GET /api/words/:word). Only real definitions are stored.
CREATE TABLE IF NOT EXISTS word_definitions (
  word       TEXT PRIMARY KEY,
  entries    JSONB NOT NULL,
  source     TEXT NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Leaderboard: each account's best solo game per rack length (earliest wins a tie).
CREATE OR REPLACE VIEW leaderboard AS
SELECT DISTINCT ON (r.length, r.user_id)
       r.length,
       r.user_id,
       COALESCE(u.display_name, u.username) AS name,
       r.score,
       r.word_count,
       r.played_at
FROM solo_results r
JOIN users u ON u.id = r.user_id
ORDER BY r.length, r.user_id, r.score DESC, r.played_at ASC;
