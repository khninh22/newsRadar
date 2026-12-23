import type { Db } from './db.ts';
import { hasWord } from './text.ts';
import { changeTuning, readTuning } from './tuning.ts';

const MAX_WORDS = 50;
const MIN_LENGTH = 2;
const MAX_LENGTH = 60;

export type WordList = 'watch' | 'mute';

const tidy = (word: string) => word.normalize('NFC').replace(/\s+/g, ' ').trim();
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/**
 * Notes on each story whether a word of the owner is in its original or Vietnamese title.
 * Titles only: a passing mention in the text must not hide a story.
 */
export function labelStories(db: Db, since = 0): void {
  const { watch, mute } = readTuning(db);
  const rows = db
    .prepare(
      `SELECT s.id, s.created_at, s.muted, s.watched, coalesce(s.title_vi, '') || char(10) || (SELECT group_concat(a.title, char(10)) FROM articles a WHERE a.story_id = s.id) AS titles
       FROM stories s WHERE s.created_at >= ?`,
    )
    .all(since) as { id: number; created_at: number; muted: number; watched: string | null; titles: string }[];
  const save = db.prepare('UPDATE stories SET muted = ?, watched = ? WHERE id = ?');
  db.transaction(() => {
    for (const row of rows) {
      const muted = mute.some((word) => hasWord(row.titles, word)) ? 1 : 0;
      const watched = watch.find((entry) => row.created_at >= entry.since && hasWord(row.titles, entry.word))?.word ?? null;
      if (muted !== row.muted || watched !== row.watched) save.run(muted, watched, row.id);
    }
    db.prepare("DELETE FROM notifications WHERE status = 'pending' AND story_id IN (SELECT id FROM stories WHERE muted = 1)").run();
  })();
}

/** Returns what is wrong, or null once the word is in the list. A word sits in one list only. */
export function addWord(db: Db, list: WordList, input: string, now: number): string | null {
  const word = tidy(input);
  if (word.length < MIN_LENGTH) return `Từ khóa quá ngắn, cần ít nhất ${MIN_LENGTH} ký tự.`;
  if (word.length > MAX_LENGTH) return `Từ khóa quá dài, tối đa ${MAX_LENGTH} ký tự.`;
  const { watch, mute } = readTuning(db);
  const words = list === 'watch' ? watch.map((entry) => entry.word) : mute;
  if (words.some((other) => same(other, word))) return `“${word}” đã có trong danh sách.`;
  if (words.length >= MAX_WORDS) return `Danh sách đã đủ ${MAX_WORDS} từ khóa.`;
  changeTuning(db, (tuning) => {
    const others = { watch: tuning.watch.filter((entry) => !same(entry.word, word)), mute: tuning.mute.filter((other) => !same(other, word)) };
    return { ...tuning, ...others, ...(list === 'watch' ? { watch: [...others.watch, { word, since: now }] } : { mute: [...others.mute, word] }) };
  });
  labelStories(db);
  return null;
}

export function removeWord(db: Db, input: string): boolean {
  const word = tidy(input);
  const { watch, mute } = readTuning(db);
  if (![...watch.map((entry) => entry.word), ...mute].some((other) => same(other, word))) return false;
  changeTuning(db, (tuning) => ({ ...tuning, watch: tuning.watch.filter((entry) => !same(entry.word, word)), mute: tuning.mute.filter((other) => !same(other, word)) }));
  labelStories(db);
  return true;
}
