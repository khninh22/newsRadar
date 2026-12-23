import type { Db } from './db.ts';
import { jaccard, titleTokens } from './text.ts';
import { HOUR } from './types.ts';

// Sources write their own headline for one event, often in another language, so the originals rarely match.
// The Vietnamese headlines the AI writes for them do. Measured on 935 real stories of December 2026.
const WINDOW = 48 * HOUR;
const SIMILARITY = 0.4;
const DEAL_SIMILARITY = 0.8;
/** "Rò rỉ dữ liệu X ảnh hưởng N triệu người" fits many companies, so the names must agree as well. */
const NAME_SIMILARITY = 0.5;
/** Written like names, but in too many headlines to tell two events apart. */
const COMMON = new Set(['ai', 'api', 'cve', 'it']);

/** Products, companies, places and numbers: words with a capital or a digit. The first word of a sentence only counts when it is plainly foreign. */
export function names(title: string): Set<string> {
  const found = new Set<string>();
  const words = title.match(/[\p{L}\p{N}]+(?:[.\-][\p{L}\p{N}]+)*/gu) ?? [];
  words.forEach((word, index) => {
    const named = index === 0 ? /^[A-Za-z0-9.\-]{4,}$/.test(word) : /[\p{Lu}\p{N}]/u.test(word);
    if (named && !COMMON.has(word.toLowerCase())) found.add(word.toLowerCase());
  });
  return found;
}

const withDigits = (words: Set<string>) => new Set([...words].filter((word) => /\d/.test(word)));

/** Whether two Vietnamese headlines tell the same event. */
export function sameNews(one: string, other: string, deal: boolean): boolean {
  if (jaccard(titleTokens(one), titleTokens(other)) < (deal ? DEAL_SIMILARITY : SIMILARITY)) return false;
  const [a, b] = [names(one), names(other)];
  if (jaccard(a, b) < NAME_SIMILARITY) return false;
  // "Opus 5.6" and "Opus 5.5" are different news even when every other word agrees.
  const [numbersA, numbersB] = [withDigits(a), withDigits(b)];
  return numbersA.size === 0 || numbersB.size === 0 || !numbersA.isDisjointFrom(numbersB);
}

interface Told {
  id: number;
  category: string;
  title_vi: string;
  published: number;
  sent: number;
}

const TOLD = `SELECT s.id, s.category, s.title_vi,
    (SELECT min(a.published_at) FROM articles a WHERE a.story_id = s.id) AS published,
    EXISTS (SELECT 1 FROM notifications n WHERE n.story_id = s.id AND n.status = 'sent') AS sent
  FROM stories s WHERE s.ai_status = 'done' AND s.title_vi IS NOT NULL AND s.category <> 'irrelevant'`;

/** Moves everything `from` holds into `into`, then removes it. */
function join(db: Db, into: number, from: number): void {
  const ids = { into, from };
  db.prepare('UPDATE articles SET story_id = @into WHERE story_id = @from').run(ids);
  db.prepare(
    `INSERT INTO marks (visitor_id, story_id, read_at, saved_at) SELECT visitor_id, @into, read_at, saved_at FROM marks WHERE story_id = @from
     ON CONFLICT DO UPDATE SET read_at = coalesce(read_at, excluded.read_at), saved_at = coalesce(saved_at, excluded.saved_at)`,
  ).run(ids);
  db.prepare('INSERT OR IGNORE INTO feedback (story_id, vote, created_at) SELECT @into, vote, created_at FROM feedback WHERE story_id = @from').run(ids);
  db.prepare('UPDATE OR IGNORE discussions SET story_id = @into WHERE story_id = @from').run(ids);
  db.prepare('UPDATE OR IGNORE key_points SET story_id = @into WHERE story_id = @from').run(ids);
  // One event is announced once: what was sent stays on record, what still waits is dropped when the other telling already has an alert.
  db.prepare("DELETE FROM notifications WHERE story_id = @from AND status <> 'sent' AND EXISTS (SELECT 1 FROM notifications n WHERE n.story_id = @into)").run(ids);
  db.prepare('UPDATE notifications SET story_id = @into WHERE story_id = @from').run(ids);
  // Writing the headline again makes the search index take in the words of the articles that just arrived.
  db.prepare(
    `UPDATE stories SET title_vi = title_vi, silent = min(silent, (SELECT silent FROM stories WHERE id = @from)),
       importance = max(coalesce(importance, 0), coalesce((SELECT importance FROM stories WHERE id = @from), 0))
     WHERE id = @into`,
  ).run(ids);
  db.prepare('DELETE FROM stories WHERE id = @from').run(ids);
}

/**
 * Joins a story the AI has just answered with an earlier telling of the same event.
 * Returns the story that holds both now, or null when it stands alone.
 */
export function mergeTwin(db: Db, storyId: number): number | null {
  const story = db.prepare(`${TOLD} AND s.id = ?`).get(storyId) as Told | undefined;
  if (!story) return null;
  const deal = story.category === 'deal';
  const others = db
    .prepare(`SELECT * FROM (${TOLD} AND s.id <> @id AND (s.category = 'deal') = @deal) WHERE published BETWEEN @from AND @to ORDER BY id`)
    .all({ id: story.id, deal: deal ? 1 : 0, from: story.published - WINDOW, to: story.published + WINDOW }) as Told[];
  const twin = others.find((other) => sameNews(story.title_vi, other.title_vi, deal));
  if (!twin) return null;
  // Links in sent alerts lead to the announced story, so that one stays; otherwise the earlier one.
  const [into, from] = story.sent && !twin.sent ? [story, twin] : twin.sent && !story.sent ? [twin, story] : story.id < twin.id ? [story, twin] : [twin, story];
  db.transaction(() => join(db, into.id, from.id))();
  return into.id;
}

/** For stories answered before doubles were joined. Returns how many were joined. */
export function mergeAllTwins(db: Db): number {
  let joined = 0;
  for (const id of db.prepare("SELECT id FROM stories WHERE ai_status = 'done' ORDER BY id").pluck().all() as number[]) {
    if (mergeTwin(db, id) !== null) joined++;
  }
  return joined;
}
