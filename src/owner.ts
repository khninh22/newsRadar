import type { Db } from './db.ts';
import { DAY, MINUTE } from './types.ts';
import { digest, isToken, newToken } from './visitors.ts';

const LINK_LIFE = 10 * MINUTE;
export const SESSION_LIFE = 30 * DAY;

function keep(db: Db, kind: 'link' | 'session', expiresAt: number): string {
  const token = newToken();
  db.prepare('INSERT INTO owner_keys (hash, kind, expires_at) VALUES (?, ?, ?)').run(digest(token), kind, expiresAt);
  return token;
}

/** The code in the link the bot sends to its owner. Asking for a new one ends the one before. */
export function newLink(db: Db, now: number): string {
  db.prepare("DELETE FROM owner_keys WHERE kind = 'link'").run();
  return keep(db, 'link', now + LINK_LIFE);
}

/** Trades the code for a session, once. */
export function signIn(db: Db, code: string, now: number): string | null {
  if (!isToken(code)) return null;
  const used = db.prepare("DELETE FROM owner_keys WHERE hash = ? AND kind = 'link' AND expires_at > ?").run(digest(code), now);
  return used.changes === 1 ? keep(db, 'session', now + SESSION_LIFE) : null;
}

export const isOwner = (db: Db, token: string, now: number): boolean =>
  isToken(token) && db.prepare("SELECT 1 FROM owner_keys WHERE hash = ? AND kind = 'session' AND expires_at > ?").get(digest(token), now) !== undefined;

/** Ends the session in every browser. */
export function signOut(db: Db): void {
  db.prepare("DELETE FROM owner_keys WHERE kind = 'session'").run();
}
