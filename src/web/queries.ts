import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import { toMatchQuery } from '../search.ts';
import { type Article, mainArticle } from '../stories.ts';
import { extractCves, jaccard, titleTokens } from '../text.ts';
import { activeSources, readTuning } from '../tuning.ts';
import { type Category, DAY, type Source, type SourceState, sourceState } from '../types.ts';
import { AHEAD, dayOf, type Filter, moveDay, startOf, STRIP_DAYS, type View, VIEW_NAMES } from './filter.ts';

export const PAGE_SIZE = 30;
const RELATED_WINDOW = 14 * DAY;
const RELATED_SIMILARITY = 0.2;
const RELATED_SHARED_WORDS = 2;
const RELATED_LIMIT = 5;
const DIGEST_LIMIT = 5;
const TREND_DAYS = 14;
const ENDING_WINDOW = 7 * DAY;

/** Told by several sources, or much voted for on Hacker News, within the last three days. */
const HOT_WINDOW = 3 * DAY;
const HOT_POINTS = 100;
const PUBLISHED = '(SELECT min(a.published_at) FROM articles a WHERE a.story_id = s.id)';
const SOURCES = '(SELECT count(DISTINCT a.source_name) FROM articles a WHERE a.story_id = s.id)';
const POINTS = 'coalesce((SELECT d.points FROM discussions d WHERE d.story_id = s.id), 0)';

/** What each quick view asks of `stories s`. */
const VIEWS: Record<View, string> = {
  hot: `(${SOURCES} >= 2 OR ${POINTS} >= ${HOT_POINTS}) AND ${PUBLISHED} >= @now - ${HOT_WINDOW}`,
  important: 's.importance >= 4',
  saved: 's.id IN (SELECT story_id FROM marks WHERE visitor_id = @visitor AND saved_at IS NOT NULL)',
  exploited: "EXISTS (SELECT 1 FROM articles a WHERE a.story_id = s.id AND a.source_id = 'cisa_kev')",
  code: 's.deal_code IS NOT NULL',
  ending: `s.deal_expires_at BETWEEN @now AND @now + ${ENDING_WINDOW}`,
  alerted: "EXISTS (SELECT 1 FROM notifications n WHERE n.story_id = s.id AND n.status = 'sent')",
};
interface StoryRow {
  id: number;
  category: Category;
  ai_status: string;
  title_vi: string | null;
  summary_vi: string | null;
  reason_vi: string | null;
  importance: number | null;
  cves: string | null;
  deal_expires_at: number | null;
  deal_code: string | null;
  deal_value: string | null;
  deal_region: string | null;
  published: number;
  sources: number;
  hn_id: number | null;
  points: number;
  comments: number;
  alerted: number;
  exploited: number;
  read: number;
  saved: number;
}

export interface Story {
  id: number;
  category: Category;
  title: string;
  summary: string;
  translated: boolean;
  waiting: boolean;
  publishedAt: number;
  sourceName: string;
  otherSources: number;
  /** The thread about it on Hacker News. */
  talk: { url: string; points: number; comments: number } | null;
  alerted: boolean;
  exploited: boolean;
  read: boolean;
  saved: boolean;
  importance: number | null;
  expiresAt: number | null;
  dealCode: string | null;
  dealValue: string | null;
}

export interface Detail extends Story {
  originalTitle: string;
  link: string;
  reason: string | null;
  dealRegion: string | null;
  cves: string[];
  articles: Article[];
  /** What people say in that thread, in short. */
  gist: string | null;
  /** What the article says, for reading here. `source` published that article. */
  keyPoints: { points: string[]; source: string } | null;
  related: Story[];
}

/** Rated 3 and up, or not rated yet. */
const WORTH = 'coalesce(s.importance, 3) >= 3';
const VISIBLE = "s.muted = 0 AND s.category <> 'irrelevant' AND coalesce(s.deal_type, 'tech') = 'tech'";
const LIVE = 'coalesce(s.deal_expires_at, @now + 1) > @now';
const COLUMNS = `s.*, ${PUBLISHED} AS published,
  ${SOURCES} AS sources, (SELECT d.hn_id FROM discussions d WHERE d.story_id = s.id) AS hn_id, ${POINTS} AS points,
  coalesce((SELECT d.comments FROM discussions d WHERE d.story_id = s.id), 0) AS comments,
  ${VIEWS.alerted} AS alerted, ${VIEWS.exploited} AS exploited, ${VIEWS.saved} AS saved,
  s.id IN (SELECT story_id FROM marks WHERE visitor_id = @visitor AND read_at IS NOT NULL) AS read`;

/** Models write narrow no-break spaces, which the page font lacks, so "500 USD" would look joined. */
const tidy = (text: string) => text.replace(/[\u2009\u202f]/g, '\u00a0');

function toStory(row: StoryRow, main: Article): Story {
  return {
    id: row.id,
    category: row.category,
    title: tidy(row.title_vi ?? main.title),
    summary: tidy(row.summary_vi ?? main.excerpt),
    translated: row.title_vi !== null,
    waiting: row.ai_status === 'pending',
    publishedAt: row.published,
    sourceName: main.source_name,
    otherSources: row.sources - 1,
    talk: row.hn_id === null ? null : { url: `https://news.ycombinator.com/item?id=${row.hn_id}`, points: row.points, comments: row.comments },
    alerted: row.alerted === 1,
    exploited: row.exploited === 1,
    read: row.read === 1,
    saved: row.saved === 1,
    importance: row.importance,
    expiresAt: row.deal_expires_at,
    dealCode: row.deal_code,
    dealValue: row.deal_value && tidy(row.deal_value),
  };
}

function storiesById(db: Db, ids: number[], visitor: number): Story[] {
  const read = db.prepare(`SELECT ${COLUMNS} FROM stories s WHERE s.id = @id`);
  return ids.map((id) => toStory(read.get({ id, visitor }) as StoryRow, mainArticle(db, id)));
}

export interface StoryList {
  stories: Story[];
  /** Matches per category under the same filter, for the menu. */
  counts: Record<Category, number>;
  total: number;
  pages: number;
  /** A week of days with their matches under the same filter, oldest first. */
  days: { day: string; count: number }[];
}

/** What a filter asks of `stories s`, part by part, so that a count can leave one part out. */
function conditions(filter: Filter) {
  const match = filter.q ? toMatchQuery(filter.q) : null;
  const parts = {
    view: filter.view ? VIEWS[filter.view] : '1',
    live: filter.expired || filter.view === 'saved' ? '1' : LIVE,
    // Small news is out of the way, but never out of reach: a search and the saved list hold everything.
    worth: filter.minor || filter.view === 'saved' || filter.q ? '1' : WORTH,
    source: filter.source ? 'EXISTS (SELECT 1 FROM articles a WHERE a.story_id = s.id AND a.source_name = @source)' : '1',
    q: !filter.q ? '1' : match ? 's.id IN (SELECT rowid FROM story_search WHERE story_search MATCH @match)' : '0',
    category: filter.category ? 's.category = @category' : '1',
    day: filter.day ? `${PUBLISHED} >= @from AND ${PUBLISHED} < @to` : '1',
  };
  const params = { source: filter.source, match, category: filter.category, from: filter.day && startOf(filter.day), to: filter.day && startOf(filter.day) + DAY };
  const where = (...without: (keyof typeof parts)[]) =>
    [VISIBLE, ...Object.entries(parts).flatMap(([name, sql]) => (sql === '1' || without.includes(name as keyof typeof parts) ? [] : [sql]))].join(' AND ');
  return { where, params };
}

export function listStories(db: Db, filter: Filter, now: number, visitor: number): StoryList {
  const { where, params: values } = conditions(filter);

  // The week that ends today, or on the chosen day when that is further back.
  const today = dayOf(now);
  const last = filter.day && (filter.day <= moveDay(today, -STRIP_DAYS) || filter.day > today) ? filter.day : today;
  const first = moveDay(last, 1 - STRIP_DAYS);
  const params = { ...values, now, visitor, first: startOf(first), last: startOf(last) + DAY };
  const perDay = new Map(
    db
      .prepare(
        `SELECT CAST((published + ${AHEAD}) / ${DAY} AS INTEGER), count(*) FROM (SELECT ${PUBLISHED} AS published FROM stories s WHERE ${where('day')})
         WHERE published >= @first AND published < @last GROUP BY 1`,
      )
      .raw()
      .all(params) as [number, number][],
  );
  const days = Array.from({ length: STRIP_DAYS }, (_, i) => moveDay(first, i)).map((day) => ({ day, count: perDay.get(Date.parse(day) / DAY) ?? 0 }));

  const counts: Record<Category, number> = { security: 0, ai: 0, tech: 0, deal: 0 };
  for (const row of db.prepare(`SELECT s.category, count(*) AS n FROM stories s WHERE ${where('category')} GROUP BY s.category`).all(params) as {
    category: Category;
    n: number;
  }[]) {
    counts[row.category] = row.n;
  }
  const order = `${filter.view === 'ending' ? 's.deal_expires_at, ' : filter.view === 'hot' ? `${SOURCES} DESC, ${POINTS} DESC, ` : ''}${filter.sort === 'top' ? 's.importance DESC, ' : ''}${PUBLISHED} DESC, s.id DESC`;
  const ids = db
    .prepare(`SELECT s.id FROM stories s WHERE ${where()} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET @offset`)
    .pluck()
    .all({ ...params, offset: (filter.page - 1) * PAGE_SIZE }) as number[];
  const total = filter.category ? counts[filter.category] : Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { stories: storiesById(db, ids, visitor), counts, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), days };
}

export interface WayOut {
  drop: 'category' | 'view' | 'day' | 'source';
  count: number;
}

/** For a list that came out empty: which single condition to drop, and how many stories that brings. Most first. */
export function getWaysOut(db: Db, filter: Filter, now: number, visitor: number): WayOut[] {
  const options = (['category', 'view', 'day', 'source'] as const).filter((name) => filter[name]);
  return options
    .map((drop) => {
      const { where, params } = conditions({ ...filter, [drop]: drop === 'day' || drop === 'source' ? '' : null });
      return { drop, count: db.prepare(`SELECT count(*) FROM stories s WHERE ${where()}`).pluck().get({ ...params, now, visitor }) as number };
    })
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
}

export interface Digest {
  top: Story[];
  ending: Story[];
}

/** What to look at first: the most important stories of the last 24 hours, and the deals that end soonest. */
export function getDigest(db: Db, now: number, visitor: number, most = DIGEST_LIMIT): Digest {
  const pick = (where: string, order: string, limit: number) =>
    storiesById(db, db.prepare(`SELECT s.id FROM stories s WHERE ${VISIBLE} AND ${where} ORDER BY ${order} LIMIT ${limit}`).pluck().all({ now, since: now - DAY }) as number[], visitor);
  return {
    top: pick(
      `s.importance >= 4 AND coalesce(s.deal_expires_at, @now + 1) > @now AND ${PUBLISHED} >= @since`,
      `s.importance DESC, ${VIEWS.exploited} DESC, ${SOURCES} DESC, ${PUBLISHED} DESC`,
      most,
    ),
    ending: pick(VIEWS.ending, 's.deal_expires_at, s.importance DESC, s.id DESC', DIGEST_LIMIT),
  };
}

const savedCves = (json: string | null): string[] => (json ? (JSON.parse(json) as string[]) : []);

const cvesOf = (row: StoryRow, articles: Article[]) => new Set([...savedCves(row.cves), ...articles.flatMap((article) => extractCves(article.title))]);

function relatedStories(db: Db, row: StoryRow, articles: Article[], visitor: number): Story[] {
  const titles = articles.map((article) => titleTokens(article.title));
  const cves = cvesOf(row, articles);
  const nearby = db
    .prepare(
      `SELECT a.story_id, a.title, s.cves FROM articles a JOIN stories s ON s.id = a.story_id
       WHERE a.published_at BETWEEN @from AND @to AND s.id <> @id AND ${VISIBLE}`,
    )
    .all({ id: row.id, from: row.published - RELATED_WINDOW, to: row.published + RELATED_WINDOW }) as { story_id: number; title: string; cves: string | null }[];
  const best = new Map<number, number>();
  for (const other of nearby) {
    // A shared CVE outranks any wording.
    let strength = [...savedCves(other.cves), ...extractCves(other.title)].some((cve) => cves.has(cve)) ? 2 : 0;
    const tokens = titleTokens(other.title);
    for (const title of titles) {
      const similarity = jaccard(title, tokens);
      if (similarity >= RELATED_SIMILARITY && title.intersection(tokens).size >= RELATED_SHARED_WORDS) strength = Math.max(strength, similarity);
    }
    if (strength > (best.get(other.story_id) ?? 0)) best.set(other.story_id, strength);
  }
  const ids = [...best].sort((a, b) => b[1] - a[1] || b[0] - a[0]).map(([id]) => id);
  return storiesById(db, ids.slice(0, RELATED_LIMIT), visitor);
}

function keyPointsOf(db: Db, id: number): Detail['keyPoints'] {
  const row = db.prepare('SELECT points, source_name FROM key_points WHERE story_id = ? AND points IS NOT NULL').get(id) as
    | { points: string; source_name: string }
    | undefined;
  return row ? { points: (JSON.parse(row.points) as string[]).map(tidy), source: row.source_name } : null;
}

export function getDetail(db: Db, id: number, visitor: number): Detail | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM stories s WHERE s.id = @id AND ${VISIBLE}`).get({ id, visitor }) as StoryRow | undefined;
  if (!row) return null;
  const main = mainArticle(db, id);
  const articles = db.prepare('SELECT * FROM articles WHERE story_id = ? ORDER BY published_at, id').all(id) as Article[];
  return {
    ...toStory(row, main),
    originalTitle: main.title,
    link: main.link,
    reason: row.reason_vi && tidy(row.reason_vi),
    dealRegion: row.deal_region,
    cves: [...cvesOf(row, articles)],
    articles,
    gist: (db.prepare('SELECT gist FROM discussions WHERE story_id = ?').pluck().get(id) as string | null | undefined) ?? null,
    keyPoints: keyPointsOf(db, id),
    related: relatedStories(db, row, articles, visitor),
  };
}

export interface Menu {
  /** Only views that hold anything at all, so the menu keeps its shape while filtering. `count` follows the other conditions. */
  views: { view: View; count: number }[];
  /** Only sources that have something under the other conditions. */
  sources: { name: string; count: number }[];
}

export function getMenu(db: Db, filter: Filter, now: number, visitor: number): Menu {
  const { where, params } = conditions(filter);
  const values = { ...params, now, visitor };
  const viewCounts = (rest: string) => {
    const columns = VIEW_NAMES.map((view) => `count(*) FILTER (WHERE ${VIEWS[view]}${view === 'saved' ? '' : ` AND ${LIVE}`}) AS ${view}`);
    return db.prepare(`SELECT ${columns.join(', ')} FROM stories s WHERE ${rest}`).get(values) as Record<View, number>;
  };
  const all = viewCounts(VISIBLE);
  const here = viewCounts(where('view', 'live'));
  return {
    views: VIEW_NAMES.filter((view) => view === 'saved' || all[view] > 0 || filter.view === view).map((view) => ({ view, count: here[view] })),
    sources: db
      .prepare(
        `SELECT a.source_name AS name, count(DISTINCT a.story_id) AS count FROM articles a JOIN stories s ON s.id = a.story_id
         WHERE ${where('source')} GROUP BY a.source_name ORDER BY a.source_name COLLATE NOCASE`,
      )
      .all(values) as Menu['sources'],
  };
}

export function markRead(db: Db, visitor: number, id: number, now: number): void {
  db.prepare('INSERT INTO marks (visitor_id, story_id, read_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET read_at = coalesce(read_at, excluded.read_at)').run(visitor, id, now);
}

export function setSaved(db: Db, visitor: number, id: number, savedAt: number | null): void {
  db.prepare('INSERT INTO marks (visitor_id, story_id, saved_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET saved_at = excluded.saved_at').run(visitor, id, savedAt);
}

export interface Status {
  sources: { name: string; host: string; category: Category; lastSuccessAt: number | null; failingSince: number | null; failures: number; error: string | null }[];
  ai: { id: string; requests: number; maxRequests: number; tokens: number; maxTokens: number }[];
  stories: number;
  today: number;
  alerted: number;
  waiting: number;
}

/** Sources in trouble come first, the rest keep the order of the file. */
const URGENCY: Record<SourceState, number> = { failing: 0, retrying: 1, new: 2, ok: 2 };

export function getStatus(db: Db, shipped: Source[], config: Config, now: number): Status {
  const sources = activeSources(shipped, readTuning(db));
  const count = (sql: string, ...params: unknown[]) => db.prepare(sql).pluck().get(...params) as number;
  const state = db.prepare('SELECT last_success_at, failures, failing_since, last_error FROM sources_state WHERE source_id = ?');
  const usage = db.prepare('SELECT requests, tokens FROM ai_usage WHERE day = ? AND provider = ?');
  const day = new Date(now).toISOString().slice(0, 10);
  return {
    sources: sources
      .map((source) => {
        const row = state.get(source.id) as { last_success_at: number | null; failures: number; failing_since: number | null; last_error: string | null } | undefined;
        return {
          name: source.name,
          host: new URL(source.url).host,
          category: source.category,
          lastSuccessAt: row?.last_success_at ?? null,
          failures: row?.failures ?? 0,
          failingSince: row?.failing_since ?? null,
          error: row?.last_error ?? null,
        };
      })
      .sort((a, b) => URGENCY[sourceState(a)] - URGENCY[sourceState(b)]),
    ai: config.ai.providers.map((provider) => {
      const row = usage.get(day, provider.id) as { requests: number; tokens: number } | undefined;
      return { id: provider.id, requests: row?.requests ?? 0, maxRequests: provider.max_requests_per_day, tokens: row?.tokens ?? 0, maxTokens: provider.max_tokens_per_day };
    }),
    stories: count('SELECT count(*) FROM stories'),
    today: count('SELECT count(*) FROM stories WHERE created_at >= ?', now - DAY),
    alerted: count("SELECT count(*) FROM notifications WHERE status = 'sent' AND story_id IS NOT NULL AND created_at >= ?", now - DAY),
    waiting: count("SELECT count(*) FROM stories WHERE ai_status = 'pending'"),
  };
}

export interface Overview {
  /** The last 24 hours against the 24 before. */
  fresh: { now: number; before: number };
  important: { now: number; before: number };
  /** The last 7 days against the 7 before. */
  exploited: { now: number; before: number };
  deals: { live: number; ending: number };
  /** Two weeks, oldest first. */
  days: { day: string; total: number; important: number }[];
  /** The last 7 days. */
  categories: Record<Category, number>;
}

export function getOverview(db: Db, now: number): Overview {
  const today = dayOf(now);
  const first = moveDay(today, 1 - TREND_DAYS);
  const stories = db
    .prepare(`SELECT * FROM (SELECT s.category, s.importance, ${PUBLISHED} AS published, ${VIEWS.exploited} AS exploited FROM stories s WHERE ${VISIBLE}) WHERE published >= ?`)
    .all(Math.min(startOf(first), now - 14 * DAY)) as { category: Category; importance: number | null; published: number; exploited: number }[];
  const isImportant = (story: (typeof stories)[number]) => (story.importance ?? 0) >= 4;
  const compare = (span: number, wanted: (story: (typeof stories)[number]) => boolean = () => true) => {
    const age = stories.filter(wanted).map((story) => now - story.published);
    return { now: age.filter((gap) => gap < span).length, before: age.filter((gap) => gap >= span && gap < 2 * span).length };
  };
  const days = Array.from({ length: TREND_DAYS }, (_, i) => ({ day: moveDay(first, i), total: 0, important: 0 }));
  const categories: Record<Category, number> = { security: 0, ai: 0, tech: 0, deal: 0 };
  for (const story of stories) {
    const day = days.find((other) => other.day === dayOf(story.published));
    if (day) {
      day.total++;
      if (isImportant(story)) day.important++;
    }
    if (now - story.published < 7 * DAY) categories[story.category]++;
  }
  return {
    fresh: compare(DAY),
    important: compare(DAY, isImportant),
    exploited: compare(7 * DAY, (story) => story.exploited === 1),
    deals: db.prepare(`SELECT count(*) AS live, count(*) FILTER (WHERE ${VIEWS.ending}) AS ending FROM stories s WHERE ${VISIBLE} AND s.category = 'deal' AND ${LIVE}`).get({ now }) as Overview['deals'],
    days,
    categories,
  };
}
