import type { Db } from './db.ts';
import { extractCves, jaccard, normalizeUrl, titleTokens } from './text.ts';
import { DAY, HOUR, type Category, type RawItem, type Source } from './types.ts';

const CVE_WINDOW = 7 * DAY;
const TITLE_WINDOW = 48 * HOUR;
// Measured on 391 real headlines: unrelated pairs reached 0.33, coverage of one event mostly 0.4 and up.
const TITLE_SIMILARITY = 0.4;
const MIN_SHARED_WORDS = 3;
const DEAL_SIMILARITY = 0.8;

export interface Article {
  id: number;
  story_id: number;
  source_id: string;
  source_name: string;
  category: Category;
  trust: number;
  url: string;
  link: string;
  title: string;
  excerpt: string;
  published_at: number;
  created_at: number;
}

const withDigits = (tokens: Set<string>) => new Set([...tokens].filter((token) => /\d/.test(token)));

function titlesMatch(a: Set<string>, b: Set<string>, threshold: number): number | null {
  const similarity = jaccard(a, b);
  if (similarity === 1) return similarity;
  if (similarity < threshold || a.intersection(b).size < MIN_SHARED_WORDS) return null;
  // "Model 2" and "Model 3" are different news even when every other word agrees.
  const [numbersA, numbersB] = [withDigits(a), withDigits(b)];
  if (numbersA.size > 0 && numbersB.size > 0 && numbersA.isDisjointFrom(numbersB)) return null;
  return similarity;
}

function findStory(db: Db, source: Source, item: RawItem, url: string, publishedAt: number): number | null {
  const sameUrl = db.prepare('SELECT story_id FROM articles WHERE url = ? ORDER BY id LIMIT 1').get(url) as { story_id: number } | undefined;
  if (sameUrl) return sameUrl.story_id;

  const isDeal = source.category === 'deal';
  const isKev = source.type === 'cisa_kev';
  const cves = isKev && item.key ? [item.key] : extractCves(item.title);
  const tokens = titleTokens(item.title);
  const nearby = db
    .prepare('SELECT story_id, source_id, category, title, published_at FROM articles WHERE published_at BETWEEN ? AND ? ORDER BY id')
    .all(publishedAt - CVE_WINDOW, publishedAt + CVE_WINDOW) as Pick<Article, 'story_id' | 'source_id' | 'category' | 'title' | 'published_at'>[];

  let best: { storyId: number; similarity: number } | null = null;
  const otherKevEntry = db.prepare('SELECT 1 FROM articles WHERE story_id = ? AND source_id = ?');
  for (const other of nearby) {
    const otherCves = extractCves(other.title);
    if (!isDeal && cves.some((cve) => otherCves.includes(cve))) {
      // One story holds one KEV entry, so every urgent alert shows its own CVE's details.
      if (isKev && otherKevEntry.get(other.story_id, source.id)) continue;
      return other.story_id;
    }
    // A site does not report the same event twice, and listed items (models, CVEs) are distinct by definition.
    if (item.key !== undefined || other.source_id === source.id || other.category !== source.category) continue;
    if (Math.abs(other.published_at - publishedAt) > TITLE_WINDOW) continue;
    // Advisories share boilerplate wording, so two different CVEs are never the same story.
    if (cves.length > 0 && otherCves.length > 0) continue;
    const similarity = titlesMatch(tokens, titleTokens(other.title), isDeal ? DEAL_SIMILARITY : TITLE_SIMILARITY);
    if (similarity !== null && similarity > (best?.similarity ?? 0)) {
      best = { storyId: other.story_id, similarity };
    }
  }
  return best?.storyId ?? null;
}

/** Stores one article, joining an existing story when it covers the same news. */
export function addArticle(db: Db, source: Source, item: RawItem, now: number, options: { silent: boolean }): { storyId: number; isNew: boolean } {
  const url = normalizeUrl(item.url);
  if (!url) throw new Error('Link không hợp lệ');
  const known = db.prepare('SELECT story_id FROM articles WHERE source_id = ? AND url = ?').get(source.id, url) as { story_id: number } | undefined;
  if (known) return { storyId: known.story_id, isNew: false };

  const publishedAt = Math.min(item.publishedAt ?? now, now);
  const storyId =
    findStory(db, source, item, url, publishedAt) ??
    Number(
      db.prepare('INSERT INTO stories (category, created_at, silent) VALUES (?, ?, ?)').run(source.category, now, options.silent ? 1 : 0)
        .lastInsertRowid,
    );
  db.prepare(
    `INSERT INTO articles (story_id, source_id, source_name, category, trust, url, link, title, excerpt, published_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(storyId, source.id, source.name, source.category, source.trust, url, item.url, item.title, item.excerpt, publishedAt, now);
  // Backfill from a newly added source must not mute news that established sources report.
  if (!options.silent) db.prepare('UPDATE stories SET silent = 0 WHERE id = ?').run(storyId);
  return { storyId, isNew: true };
}

export function mainArticle(db: Db, storyId: number): Article {
  const article = db.prepare('SELECT * FROM articles WHERE story_id = ? ORDER BY trust DESC, created_at, id LIMIT 1').get(storyId);
  if (!article) throw new Error(`Câu chuyện ${storyId} không có bài nào`);
  return article as Article;
}

/** Counted by name, so several feeds of one site are one source. */
export function otherSourceCount(db: Db, storyId: number): number {
  const row = db.prepare('SELECT count(DISTINCT source_name) AS n FROM articles WHERE story_id = ?').get(storyId) as { n: number };
  return Math.max(0, row.n - 1);
}
