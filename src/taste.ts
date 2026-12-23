import type { Db } from './db.ts';
import { mainArticle } from './stories.ts';
import { readTuning } from './tuning.ts';
import { names } from './twins.ts';

/** Fewer votes than this are chance. */
const MIN_VOTES = 3;
const MAX_BIAS = 2;

export interface Leaning {
  up: number;
  down: number;
  bias: number;
}
export interface Taste {
  sources: Map<string, Leaning>;
  /** Products, companies and places in the headlines, in lower case. */
  names: Map<string, Leaning>;
}

const clamp = (bias: number) => Math.max(-MAX_BIAS, Math.min(MAX_BIAS, bias));

/** Points to add to or take from a score, from the 👍 and 👎 under earlier alerts. Only leanings that count are returned. */
export function learnTaste(db: Db, now: number): Taste {
  const { learn } = readTuning(db);
  const taste: Taste = { sources: new Map(), names: new Map() };
  if (!learn.on) return taste;
  const votes = db
    .prepare('SELECT f.story_id, f.vote, s.title_vi FROM feedback f JOIN stories s ON s.id = f.story_id WHERE f.created_at BETWEEN ? AND ?')
    .all(learn.since, now) as { story_id: number; vote: 'up' | 'down'; title_vi: string | null }[];
  const count = (map: Map<string, Leaning>, name: string, vote: 'up' | 'down') => {
    const leaning = map.get(name) ?? { up: 0, down: 0, bias: 0 };
    leaning[vote]++;
    map.set(name, leaning);
  };
  for (const { story_id, vote, title_vi } of votes) {
    const main = mainArticle(db, story_id);
    count(taste.sources, main.source_name, vote);
    for (const name of names(title_vi ?? main.title)) count(taste.names, name, vote);
  }
  for (const map of [taste.sources, taste.names]) {
    for (const [name, leaning] of map) {
      const total = leaning.up + leaning.down;
      // The two extra votes keep a handful from counting as much as many.
      leaning.bias = total < MIN_VOTES ? 0 : clamp(Math.round((2 * (leaning.up - leaning.down)) / (total + 2)));
      if (leaning.bias === 0) map.delete(name);
    }
  }
  return taste;
}

export function tasteFor(taste: Taste, sourceName: string, title: string): number {
  let bias = taste.sources.get(sourceName)?.bias ?? 0;
  for (const name of names(title)) bias += taste.names.get(name)?.bias ?? 0;
  return clamp(bias);
}
