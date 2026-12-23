import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { mainArticle, otherSourceCount } from './stories.ts';
import { learnTaste, tasteFor } from './taste.ts';
import { readTuning, thresholdsOf } from './tuning.ts';
import { type Category, HOUR, MINUTE } from './types.ts';

const ALERT_WINDOW = 24 * HOUR;
const AI_PATIENCE = 30 * MINUTE;
const FALLBACK_IMPORTANCE = 3;
const TOP_IMPORTANCE = 5;

export function score(importance: number, trust: number, otherSources: number): number {
  return importance * 2 + trust + Math.min(otherSources, 3);
}

interface Candidate {
  id: number;
  category: Category;
  created_at: number;
  ai_status: string;
  importance: number | null;
  title_vi: string | null;
  watched: string | null;
}

/** Queues every story that holds a watched word or has reached its category's threshold, and was never announced. */
export function queueAlerts(db: Db, config: Config, now: number): number {
  const candidates = db
    .prepare(
      `SELECT s.id, s.category, s.created_at, s.ai_status, s.importance, s.title_vi, s.watched FROM stories s
       WHERE s.silent = 0 AND s.muted = 0 AND s.category <> 'irrelevant' AND coalesce(s.deal_type, 'tech') = 'tech'
         AND coalesce(s.deal_expires_at, @now + 1) > @now
         AND s.created_at >= @since
         AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.story_id = s.id)
         AND (SELECT min(a.published_at) FROM articles a WHERE a.story_id = s.id) >= @since`,
    )
    .all({ now, since: now - ALERT_WINDOW }) as Candidate[];
  const insert = db.prepare("INSERT OR IGNORE INTO notifications (key, kind, story_id, created_at) VALUES (?, 'normal', ?, ?)");

  const thresholds = thresholdsOf(config, readTuning(db));
  const taste = learnTaste(db, now);

  let queued = 0;
  for (const story of candidates) {
    if (story.ai_status === 'pending' && now - story.created_at <= AI_PATIENCE) continue;
    const importance = story.importance ?? FALLBACK_IMPORTANCE;
    if (story.watched === null) {
      const main = mainArticle(db, story.id);
      const liking = tasteFor(taste, main.source_name, story.title_vi ?? main.title);
      // Votes may quiet a kind of news, but not the day its biggest story breaks.
      const bias = importance >= TOP_IMPORTANCE ? Math.max(0, liking) : liking;
      if (score(importance, main.trust, otherSourceCount(db, story.id)) + bias < thresholds[story.category]) continue;
    }
    queued += insert.run(`story:${story.id}`, story.id, now).changes;
  }
  return queued;
}
