import type { Database } from 'better-sqlite3';

/** Lower case without accents, so "lo hong" finds "Lỗ hổng". Chinese has no spaces, so each character becomes a word. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .replace(/\p{Script=Han}/gu, ' $& ')
    .toLowerCase();
}

/** Every typed word must appear; "CVE-2026-1" and Chinese runs are matched as phrases. Null when nothing is searchable. */
export function toMatchQuery(input: string): string | null {
  const phrases = input
    .split(/\s+/)
    .map((word) => (fold(word).match(/[\p{L}\p{N}]+/gu) ?? []).join(' '))
    .filter(Boolean)
    .map((phrase) => `"${phrase}"*`);
  return phrases.length > 0 ? phrases.join(' ') : null;
}

const row = (id: string) => `
  SELECT s.id, fold(coalesce(s.title_vi, '') || ' ' || coalesce(s.summary_vi, '') || ' ' ||
    coalesce((SELECT group_concat(a.title, ' ') FROM articles a WHERE a.story_id = s.id), ''))
  FROM stories s WHERE s.id ${id}`;
const refresh = (id: string) => `
  DELETE FROM story_search WHERE rowid = ${id};
  INSERT INTO story_search (rowid, body) ${row(`= ${id}`)};`;

/** Keeps `story_search` in step through triggers, and fills it for databases made before it existed. */
export function setupSearch(db: Database): void {
  db.function('fold', { deterministic: true }, (text) => fold(String(text)));
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS story_search USING fts5(body);
    CREATE TRIGGER IF NOT EXISTS search_article AFTER INSERT ON articles BEGIN ${refresh('new.story_id')} END;
    CREATE TRIGGER IF NOT EXISTS search_story AFTER UPDATE OF title_vi, summary_vi ON stories BEGIN ${refresh('new.id')} END;
    CREATE TRIGGER IF NOT EXISTS search_gone AFTER DELETE ON stories BEGIN DELETE FROM story_search WHERE rowid = old.id; END;
    INSERT INTO story_search (rowid, body) ${row('NOT IN (SELECT rowid FROM story_search)')};
  `);
}
