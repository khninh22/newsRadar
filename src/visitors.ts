import { createHash, randomBytes } from 'node:crypto';
import type { Db } from './db.ts';
import { DAY } from './types.ts';

/** Stands for a browser that has marked nothing yet, or refuses cookies. */
export const NOBODY = 0;
const IDLE_LIMIT = 90 * DAY;
/** The web is open to everyone, so made-up browsers must not be able to fill the disk. */
const MAX_VISITORS = 20_000;
const TOKEN = /^[\w-]{43}$/;

export const newToken = () => randomBytes(32).toString('base64url');
export const isToken = (token: string) => TOKEN.test(token);
// Tokens are long and random, so a plain hash is enough to keep a copied database useless.
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export function findVisitor(db: Db, token: string, now: number): number {
  if (!isToken(token)) return NOBODY;
  const row = db.prepare('SELECT id, seen_at FROM visitors WHERE hash = ? AND seen_at > ?').get(digest(token), now - IDLE_LIMIT) as { id: number; seen_at: number } | undefined;
  if (!row) return NOBODY;
  if (now - row.seen_at > DAY) db.prepare('UPDATE visitors SET seen_at = ? WHERE id = ?').run(now, row.id);
  return row.id;
}

/** Called only when there is a mark to keep, so readers who mark nothing take no space. */
export function ensureVisitor(db: Db, token: string, now: number): number {
  if (!isToken(token)) return NOBODY;
  const known = findVisitor(db, token, now);
  if (known !== NOBODY) return known;
  db.prepare('DELETE FROM visitors WHERE seen_at <= ?').run(now - IDLE_LIMIT);
  if ((db.prepare('SELECT count(*) FROM visitors').pluck().get() as number) >= MAX_VISITORS) {
    // Made-up browsers must not be able to shut real ones out: the one idle longest goes, unless it has saved stories to lose.
    const room = db
      .prepare(
        `DELETE FROM visitors WHERE id = (SELECT id FROM visitors v
         WHERE NOT EXISTS (SELECT 1 FROM marks WHERE visitor_id = v.id AND saved_at IS NOT NULL) ORDER BY seen_at, id LIMIT 1)`,
      )
      .run();
    if (room.changes === 0) return NOBODY;
  }
  return Number(db.prepare('INSERT INTO visitors (hash, seen_at) VALUES (?, ?)').run(digest(token), now).lastInsertRowid);
}
