import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { setupSearch } from './search.ts';
import { DAY } from './types.ts';

export type Db = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sources_state (
  source_id TEXT PRIMARY KEY,
  next_at INTEGER NOT NULL DEFAULT 0,
  last_success_at INTEGER,
  etag TEXT,
  last_modified TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  failing_since INTEGER,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  silent INTEGER NOT NULL DEFAULT 0,
  ai_status TEXT NOT NULL DEFAULT 'pending',
  ai_attempts INTEGER NOT NULL DEFAULT 0,
  title_vi TEXT,
  summary_vi TEXT,
  reason_vi TEXT,
  importance INTEGER,
  cves TEXT,
  deal_type TEXT,
  deal_expires_at INTEGER,
  deal_code TEXT,
  deal_value TEXT,
  deal_region TEXT,
  muted INTEGER NOT NULL DEFAULT 0,
  watched TEXT
);
CREATE INDEX IF NOT EXISTS stories_status ON stories (ai_status, created_at);
CREATE INDEX IF NOT EXISTS stories_created ON stories (created_at);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL REFERENCES stories (id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  source_name TEXT NOT NULL,
  category TEXT NOT NULL,
  trust INTEGER NOT NULL,
  url TEXT NOT NULL,
  link TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (source_id, url)
);
CREATE INDEX IF NOT EXISTS articles_url ON articles (url);
CREATE INDEX IF NOT EXISTS articles_story ON articles (story_id);
CREATE INDEX IF NOT EXISTS articles_created ON articles (created_at);

CREATE TABLE IF NOT EXISTS seen_keys (
  source_id TEXT NOT NULL,
  key TEXT NOT NULL,
  PRIMARY KEY (source_id, key)
);

CREATE TABLE IF NOT EXISTS notifications (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  story_id INTEGER REFERENCES stories (id) ON DELETE CASCADE,
  text TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  message_id INTEGER,
  needs_edit INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_story ON notifications (story_id);

CREATE TABLE IF NOT EXISTS feedback (
  story_id INTEGER PRIMARY KEY REFERENCES stories (id) ON DELETE CASCADE,
  vote TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS discussions (
  story_id INTEGER PRIMARY KEY REFERENCES stories (id) ON DELETE CASCADE,
  hn_id INTEGER,
  points INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER NOT NULL,
  gist TEXT,
  gist_at INTEGER
);

CREATE TABLE IF NOT EXISTS key_points (
  story_id INTEGER PRIMARY KEY REFERENCES stories (id) ON DELETE CASCADE,
  points TEXT,
  source_name TEXT,
  attempts INTEGER NOT NULL,
  requests INTEGER NOT NULL,
  tried_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS owner_keys (
  hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS visitors (
  id INTEGER PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS visitors_seen ON visitors (seen_at);

CREATE TABLE IF NOT EXISTS marks (
  visitor_id INTEGER NOT NULL REFERENCES visitors (id) ON DELETE CASCADE,
  story_id INTEGER NOT NULL REFERENCES stories (id) ON DELETE CASCADE,
  read_at INTEGER,
  saved_at INTEGER,
  PRIMARY KEY (visitor_id, story_id)
);
CREATE INDEX IF NOT EXISTS marks_story ON marks (story_id);

CREATE TABLE IF NOT EXISTS settings (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT NOT NULL,
  provider TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, provider)
);
`;

/** The web used to have accounts. Their marks belong to no browser, so they go together with them. */
function dropAccounts(db: Db): void {
  const columns = db.prepare("SELECT name FROM pragma_table_info('marks')").pluck().all();
  if (columns.length === 0 || columns.includes('visitor_id')) return;
  db.exec('BEGIN; DROP TABLE marks; DROP TABLE IF EXISTS login_codes; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS people; COMMIT');
}

/** Databases made before these columns existed get them here. */
function addColumns(db: Db): void {
  const columns = db.prepare("SELECT name FROM pragma_table_info('stories')").pluck().all();
  if (!columns.includes('muted')) db.exec('ALTER TABLE stories ADD COLUMN muted INTEGER NOT NULL DEFAULT 0');
  if (!columns.includes('watched')) db.exec('ALTER TABLE stories ADD COLUMN watched TEXT');
}

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  dropAccounts(db);
  db.exec(SCHEMA);
  addColumns(db);
  setupSearch(db);
  return db;
}

/** Saved stories are kept however old they get. */
export function prune(db: Db, now: number, days: number): void {
  db.prepare('DELETE FROM stories WHERE created_at < ? AND id NOT IN (SELECT story_id FROM marks WHERE saved_at IS NOT NULL)').run(now - days * DAY);
  db.prepare('DELETE FROM owner_keys WHERE expires_at <= ?').run(now);
}
