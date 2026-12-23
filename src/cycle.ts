import { enrich, type LlmProvider } from './ai.ts';
import { queueBriefing } from './briefing.ts';
import { collect } from './collect.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { discuss } from './discuss.ts';
import type { Http } from './http.ts';
import { writeKeyPoints } from './keypoints.ts';
import { labelStories } from './keywords.ts';
import { deliver, type Messenger } from './notify.ts';
import { queueAlerts } from './score.ts';
import { activeSources, readTuning } from './tuning.ts';
import { DAY, FAILING_FROM, type Source } from './types.ts';

export interface CycleDeps {
  db: Db;
  config: Config;
  sources: Source[];
  providers: LlmProvider[];
  http: Http;
  messenger: Messenger;
  now: () => number;
  log: (message: string) => void;
  /** Where the web can be opened from outside, for links in the briefing. */
  address?: string | null;
}

/** Stories are joined and translated within this time, so older ones keep their labels. */
const LABEL_WINDOW = 7 * DAY;

/** One pass over every stage. A failing stage is logged and the rest still run. */
export async function runCycle(deps: CycleDeps): Promise<void> {
  const stages: [string, () => unknown][] = [
    ['collect', () => collect({ ...deps, sources: activeSources(deps.sources, readTuning(deps.db)) })],
    ['label', () => labelStories(deps.db, deps.now() - LABEL_WINDOW)],
    // Urgent news leaves before the slower AI step.
    ['deliver', () => deliver(deps)],
    ['enrich', () => enrich(deps)],
    // The Vietnamese titles may hold words that the original ones do not.
    ['label', () => labelStories(deps.db, deps.now() - LABEL_WINDOW)],
    ['score', () => queueAlerts(deps.db, deps.config, deps.now())],
    ['briefing', () => queueBriefing(deps.db, deps.now(), deps.address ?? null)],
    ['deliver', () => deliver(deps)],
    ['discuss', () => discuss(deps)],
    ['keypoints', () => writeKeyPoints(deps)],
  ];
  for (const [name, run] of stages) {
    try {
      await run();
    } catch (error) {
      deps.log(`${name}: LỖI ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

export function statsText(db: Db, shipped: Source[], now: number): string {
  const sources = activeSources(shipped, readTuning(db));
  const since = now - DAY;
  const count = (sql: string, ...params: unknown[]) => (db.prepare(sql).get(...params) as { n: number }).n;
  const usage = db.prepare('SELECT provider, requests, tokens FROM ai_usage WHERE day = ?').all(new Date(now).toISOString().slice(0, 10)) as {
    provider: string;
    requests: number;
    tokens: number;
  }[];
  const names = new Map(sources.map((source) => [source.id, source.name]));
  const failing = (db.prepare('SELECT source_id FROM sources_state WHERE failures >= ? ORDER BY source_id').all(FAILING_FROM) as { source_id: string }[]).flatMap(
    (row) => names.get(row.source_id) ?? [],
  );
  return [
    `Tin mới 24 giờ: ${count('SELECT count(*) AS n FROM stories WHERE created_at >= ?', since)}`,
    `Đã báo 24 giờ: ${count("SELECT count(*) AS n FROM notifications WHERE status = 'sent' AND story_id IS NOT NULL AND created_at >= ?", since)}`,
    `Đang chờ AI: ${count("SELECT count(*) AS n FROM stories WHERE ai_status = 'pending'")}`,
    `AI hôm nay (UTC): ${usage.map((u) => `${u.provider}: ${u.requests} lượt, ${u.tokens} token`).join('; ') || 'chưa dùng'}`,
    `Đánh giá 24 giờ: 👍 ${count("SELECT count(*) AS n FROM feedback WHERE vote = 'up' AND created_at >= ?", since)} 👎 ${count("SELECT count(*) AS n FROM feedback WHERE vote = 'down' AND created_at >= ?", since)}`,
    `Nguồn lỗi (${failing.length}/${sources.length}): ${failing.join(', ') || 'không có'}`,
  ].join('\n');
}
