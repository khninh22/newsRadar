import { z } from 'zod';
import { type Config, perCategory, sourceSchema } from './config.ts';
import type { Db } from './db.ts';
import type { Source } from './types.ts';

/** What the owner changed from the bot or the web. The files hold the rest. */
const tuningSchema = z.strictObject({
  /** Only the sections that differ from config.yaml. */
  thresholds: perCategory.partial().default({}),
  /** `since` keeps a new word from announcing everything that already came in. */
  watch: z.array(z.strictObject({ word: z.string(), since: z.number() })).default([]),
  mute: z.array(z.string()).default([]),
  briefing: z.strictObject({ on: z.boolean(), hour: z.number().int().min(0).max(23) }).default({ on: true, hour: 7 }),
  /** Votes older than `since` have been forgotten. */
  learn: z.strictObject({ on: z.boolean(), since: z.number() }).default({ on: true, since: 0 }),
  /** Ids of sources that are not fetched. */
  off: z.array(z.string()).default([]),
  added: z.array(sourceSchema).default([]),
});
export type Tuning = z.infer<typeof tuningSchema>;

/** Read where it is needed, so a change counts from the next look on. */
export function readTuning(db: Db): Tuning {
  const stored = db.prepare("SELECT value FROM settings WHERE name = 'tuning'").pluck().get() as string | undefined;
  return tuningSchema.parse(stored === undefined ? {} : JSON.parse(stored));
}

export function changeTuning(db: Db, change: (now: Tuning) => Tuning): Tuning {
  const next = tuningSchema.parse(change(readTuning(db)));
  db.prepare("INSERT INTO settings (name, value) VALUES ('tuning', ?) ON CONFLICT DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
  return next;
}

export const thresholdsOf = (config: Config, tuning: Tuning): Config['thresholds'] => ({ ...config.thresholds, ...tuning.thresholds });

/** Every source there is, whether it is switched off or not. */
export const allSources = (sources: Source[], tuning: Tuning): Source[] => [...sources, ...tuning.added.map((source) => ({ ...source, own: true as const }))];

export const activeSources = (sources: Source[], tuning: Tuning): Source[] => allSources(sources, tuning).filter((source) => !tuning.off.includes(source.id));
