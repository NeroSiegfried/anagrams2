-- Schema the v1 code actually queries, reconstructed from the repo's own setup scripts
-- (scripts/create-tables.sql, setup-multiplayer-tables.js, create-game-submissions-table.js,
--  add-valid-words-column.js, supabase-setup.sql). Used only to run the frozen v1 build for benchmarks.
-- Where the scripts disagree we pick the variant that lets v1 work best (e.g. scores.game_id has no FK,
-- so v1's solo "gameId: local" score inserts succeed), so v1 numbers are a best case.

CREATE TABLE users (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT,
  display_name TEXT,
  avatar TEXT,
  is_verified BOOLEAN DEFAULT false,
  last_login_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  session_token TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires TIMESTAMP NOT NULL
);

CREATE TABLE user_preferences (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  letter_count INTEGER DEFAULT 6,
  round_duration INTEGER DEFAULT 60,
  sound_enabled BOOLEAN DEFAULT true,
  music_enabled BOOLEAN DEFAULT true,
  theme TEXT DEFAULT 'light',
  language TEXT DEFAULT 'en',
  notifications BOOLEAN DEFAULT true
);

CREATE TABLE words (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  word TEXT UNIQUE NOT NULL,
  length INTEGER NOT NULL,
  is_common BOOLEAN DEFAULT false,
  definition TEXT,
  canonical_form TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_words_length ON words(length);
CREATE INDEX idx_words_canonical_form ON words(canonical_form);

CREATE TABLE games (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  base_word TEXT NOT NULL,
  created_by TEXT REFERENCES users(id) ON DELETE CASCADE,
  status TEXT DEFAULT 'waiting' CHECK (status IN ('waiting', 'starting', 'active', 'finished')),
  current_round INTEGER DEFAULT 1,
  time_limit INTEGER DEFAULT 120,
  max_players INTEGER DEFAULT 4,
  is_public BOOLEAN DEFAULT true,
  started_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  valid_words JSONB DEFAULT '[]'::jsonb
);
CREATE INDEX idx_games_status ON games(status);
CREATE INDEX idx_games_public ON games(is_public, status);

CREATE TABLE game_players (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  game_id TEXT REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  score INTEGER DEFAULT 0,
  found_words JSONB DEFAULT '[]'::jsonb,
  is_host BOOLEAN DEFAULT false,
  ready BOOLEAN DEFAULT false,
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (game_id, user_id)
);
CREATE INDEX idx_game_players_game_id ON game_players(game_id);
CREATE INDEX idx_game_players_user_id ON game_players(user_id);

-- As in scripts/create-game-submissions-table.js (note: username NOT NULL)
CREATE TABLE game_submissions (
  id TEXT DEFAULT (gen_random_uuid())::text PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  word TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (game_id, user_id, word)
);
CREATE INDEX idx_game_submissions_game_id ON game_submissions(game_id);

CREATE TABLE scores (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  game_id TEXT,
  user_id TEXT,
  username TEXT NOT NULL,
  score INTEGER NOT NULL,
  words_found INTEGER NOT NULL,
  words_list TEXT[] NOT NULL,
  completed_at TIMESTAMPTZ DEFAULT NOW(),
  is_guest BOOLEAN DEFAULT false
);
