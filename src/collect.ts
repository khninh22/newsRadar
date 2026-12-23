import type { Db } from './db.ts';
import { metaDescription, parseItems } from './fetchers.ts';
import type { Http } from './http.ts';
import { onReddit } from './reddit.ts';
import { addArticle } from './stories.ts';
import { hasWord, normalizeUrl } from './text.ts';
import { DAY, HOUR, MINUTE, type RawItem, type Source } from './types.ts';

const FIRST_RUN_AGE = 48 * HOUR;
const MAX_AGE = 7 * DAY;
const MAX_BACKOFF = 6 * HOUR;
const WARN_AFTER = 24 * HOUR;
const WARN_MIN_FAILURES = 3;
const THIN_EXCERPT = 100;
const OFFLINE_MIN_SOURCES = 3;
const PARALLEL_SOURCES = 5;
const PARALLEL_PAGES = 4;

interface SourceState {
  next_at: number;
  last_success_at: number | null;
  etag: string | null;
  last_modified: string | null;
  failures: number;
  failing_since: number | null;
}

/** The request never got an answer, so the fault may be our own connection. */
class Unreachable extends Error {}

export interface CollectDeps {
  db: Db;
  sources: Source[];
  http: Http;
  now: () => number;
  log?: (message: string) => void;
}

export async function forEachLimit<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (const item of queue) await work(item);
    }),
  );
}

async function fillExcerpt(http: Http, item: RawItem): Promise<RawItem> {
  // Reddit does not want its pages read by programs; its API already gave the text.
  if (item.excerpt.length >= THIN_EXCERPT || onReddit(item.url)) return item;
  try {
    const page = await http(item.url, { publicOnly: true, timeoutMs: 10_000, maxBytes: 1_000_000, truncate: true });
    const description = page.status === 200 ? metaDescription(page.body) : '';
    return description.length > item.excerpt.length ? { ...item, excerpt: description } : item;
  } catch {
    // The description is optional; the headline alone is still worth storing.
    return item;
  }
}

async function collectSource(deps: CollectDeps, source: Source, state: SourceState): Promise<number> {
  const { db, http, now } = deps;
  const response = await http(source.url, {
    ...(source.own ? { publicOnly: true } : {}),
    headers: {
      ...(state.etag ? { 'if-none-match': state.etag } : {}),
      ...(state.last_modified ? { 'if-modified-since': state.last_modified } : {}),
    },
  }).catch((error: unknown) => {
    throw new Unreachable(error instanceof Error ? error.message : String(error));
  });
  if (response.status !== 200 && response.status !== 304) throw new Error(`HTTP ${response.status}`);

  const firstRun = state.last_success_at === null;
  const items = response.status === 304 ? [] : await parseItems(source, response.body);
  const isSeen = db.prepare('SELECT 1 FROM seen_keys WHERE source_id = ? AND key = ?');
  const isStored = db.prepare('SELECT 1 FROM articles WHERE source_id = ? AND url = ?');
  const time = now();
  /** An item without a date and without a key of its own is known by its link, for longer than its article is kept. */
  const undatedKey = (item: RawItem, url: string | null) => (url && item.key === undefined && item.publishedAt === null ? `url:${url}` : undefined);

  const wanted = items.filter((item) => {
    const url = normalizeUrl(item.url);
    if (!url || !item.title || isStored.get(source.id, url)) return false;
    if (source.block.some((word) => item.title.toLowerCase().includes(word.toLowerCase()))) return false;
    if (source.only.length > 0 && !source.only.some((word) => hasWord(item.title, word))) return false;
    // Nothing says how old it is, so once pruned it would look new again for as long as the feed lists it.
    const undated = undatedKey(item, url);
    if (undated !== undefined && isSeen.get(source.id, undated)) return false;
    if (item.key !== undefined) {
      // Compared against a stored list: the first run only records it, later anything unseen is news at any age.
      if (!firstRun) return !isSeen.get(source.id, item.key);
      if (item.publishedAt === null) return false;
    }
    return time - (item.publishedAt ?? time) <= (firstRun ? FIRST_RUN_AGE : MAX_AGE);
  });
  wanted.sort((a, b) => (a.publishedAt ?? time) - (b.publishedAt ?? time));

  const filled = new Map<RawItem, RawItem>();
  await forEachLimit(wanted, PARALLEL_PAGES, async (item) => {
    filled.set(item, await fillExcerpt(http, item));
  });

  db.transaction(() => {
    for (const original of wanted) {
      const { storyId } = addArticle(db, source, filled.get(original) ?? original, time, { silent: firstRun });
      if (source.type === 'cisa_kev' && !firstRun && original.key) {
        db.prepare("INSERT OR IGNORE INTO notifications (key, kind, story_id, created_at) VALUES (?, 'urgent', ?, ?)").run(
          `cve:${original.key}`,
          storyId,
          time,
        );
      }
    }
    const remember = db.prepare('INSERT OR IGNORE INTO seen_keys (source_id, key) VALUES (?, ?)');
    for (const item of items) {
      const key = item.key ?? undatedKey(item, normalizeUrl(item.url));
      if (key !== undefined) remember.run(source.id, key);
    }

    db.prepare(
      `UPDATE sources_state SET next_at = ?, last_success_at = ?, failures = 0, failing_since = NULL, last_error = NULL,
       etag = coalesce(?, etag), last_modified = coalesce(?, last_modified) WHERE source_id = ?`,
    ).run(time + source.interval_minutes * MINUTE, time, response.etag ?? null, response.lastModified ?? null, source.id);
    db.prepare("DELETE FROM notifications WHERE kind = 'system' AND status = 'pending' AND key LIKE ?").run(`source:${source.id}:%`);
  })();
  return wanted.length;
}

function recordFailure(db: Db, source: Source, state: SourceState, time: number, reason: string): void {
  const failures = state.failures + 1;
  const since = state.failing_since ?? time;
  const delay = Math.min(source.interval_minutes * MINUTE * 2 ** failures, MAX_BACKOFF);
  db.transaction(() => {
    db.prepare('UPDATE sources_state SET next_at = ?, failures = ?, failing_since = ?, last_error = ? WHERE source_id = ?').run(
      time + delay,
      failures,
      since,
      reason,
      source.id,
    );
    if (time - since >= WARN_AFTER && failures >= WARN_MIN_FAILURES) {
      db.prepare("INSERT OR IGNORE INTO notifications (key, kind, text, created_at) VALUES (?, 'system', ?, ?)").run(
        `source:${source.id}:${since}`,
        `⚠️ Nguồn ${source.name} không lấy được tin hơn 24 giờ.\nLỗi gần nhất: ${reason}`,
        time,
      );
    }
  })();
}

export async function collect(deps: CollectDeps): Promise<void> {
  const { db, sources, now, log } = deps;
  const ensure = db.prepare('INSERT OR IGNORE INTO sources_state (source_id) VALUES (?)');
  const load = db.prepare('SELECT * FROM sources_state WHERE source_id = ?');
  const due = sources.flatMap((source) => {
    ensure.run(source.id);
    const state = load.get(source.id) as SourceState;
    return state.next_at <= now() ? [{ source, state }] : [];
  });
  const failed: { source: Source; state: SourceState; reason: string; unreachable: boolean }[] = [];
  await forEachLimit(due, PARALLEL_SOURCES, async ({ source, state }) => {
    try {
      const added = await collectSource(deps, source, state);
      log?.(`${source.id}: ${added} tin mới`);
    } catch (error) {
      const reason = (error instanceof Error ? error.message : String(error)).slice(0, 200);
      failed.push({ source, state, reason, unreachable: error instanceof Unreachable });
    }
  });
  if (failed.length >= OFFLINE_MIN_SOURCES && failed.length === due.length && failed.every((failure) => failure.unreachable)) {
    // Nothing is recorded, so every source is tried again on the next round.
    log?.('Không có mạng, sẽ thử lại ở vòng sau');
    return;
  }
  for (const { source, state, reason } of failed) {
    recordFailure(db, source, state, now(), reason);
    log?.(`${source.id}: LỖI ${reason}`);
  }
}
