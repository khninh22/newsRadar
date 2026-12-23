import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';

const KEEP = 7;

/** Copies the live database to one file per day. Another program sends these files to Google Drive. */
export async function backup(db: Db, dir: string, now: number): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `radar-${new Date(now).toISOString().slice(0, 10)}.db`);
  // The final name appears only once the copy is complete.
  await db.backup(`${path}.part`);
  renameSync(`${path}.part`, path);
  const copies = readdirSync(dir)
    .filter((name) => /^radar-\d{4}-\d\d-\d\d\.db$/.test(name))
    .sort();
  for (const name of copies.slice(0, -KEEP)) rmSync(join(dir, name));
  return path;
}
