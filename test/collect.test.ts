import { beforeEach, expect, test } from 'vitest';
import { collect } from '../src/collect.ts';
import { type Db, openDb, prune } from '../src/db.ts';
import type { Http, HttpOptions, HttpResult } from '../src/http.ts';
import { DAY, HOUR, MINUTE, type Source } from '../src/types.ts';
import { kev, NOW, ok, rss, source } from './helpers.ts';

let db: Db;
let now: number;
let responses: Record<string, HttpResult | Error>;
let calls: { url: string; options: HttpOptions | undefined }[];

const http: Http = async (url, options) => {
  calls.push({ url, options });
  const response = responses[url] ?? new Error(`no response for ${url}`);
  if (response instanceof Error) throw response;
  return response;
};
const run = (...sources: Source[]) => collect({ db, sources, http, now: () => now });
const stories = () =>
  db.prepare('SELECT a.title, s.silent FROM articles a JOIN stories s ON s.id = a.story_id ORDER BY a.title').all();
const notifications = () => db.prepare('SELECT key, kind FROM notifications ORDER BY key').all();

const FEED = source();
const KEV = source({ id: 'cisa_kev', name: 'CISA KEV', type: 'cisa_kev', url: 'https://kev.test/', trust: 3 });

beforeEach(() => {
  db = openDb(':memory:');
  now = NOW;
  responses = {};
  calls = [];
});

test('the first run keeps 48 hours quietly, later runs keep 7 days', async () => {
  const entry = (title: string, age: number) => ({ title, link: `https://n.test/${title}`, date: NOW - age });
  responses[FEED.url] = ok(rss([entry('fresh', 47 * HOUR), entry('stale', 49 * HOUR)]));
  await run(FEED);
  expect(stories()).toEqual([{ title: 'fresh', silent: 1 }]);

  now += 10 * MINUTE;
  responses[FEED.url] = ok(rss([entry('week', 6 * DAY), entry('ancient', 8 * DAY)]));
  await run(FEED);
  expect(stories()).toEqual([
    { title: 'fresh', silent: 1 },
    { title: 'week', silent: 0 },
  ]);
});

test('an undated or future item is dated now', async () => {
  responses[FEED.url] = ok(rss([{ title: 'x', link: 'https://n.test/x' }, { title: 'y', link: 'https://n.test/y', date: NOW + DAY }]));
  await run(FEED);
  expect(db.prepare('SELECT published_at FROM articles').all()).toEqual([{ published_at: NOW }, { published_at: NOW }]);
});

test('a source is not fetched again before its interval', async () => {
  responses[FEED.url] = ok(rss([]));
  await run(FEED);
  now += 9 * MINUTE;
  await run(FEED);
  expect(calls).toHaveLength(1);
  now += MINUTE;
  await run(FEED);
  expect(calls).toHaveLength(2);
});

test('only CVEs that are new to KEV raise an urgent alert, however old', async () => {
  responses[KEV.url] = ok(kev([{ cve: 'CVE-2026-10001', added: '2026-12-19' }, { cve: 'CVE-2026-10002', added: '2026-01-01' }]));
  await run(KEV);
  expect(notifications()).toEqual([]);

  now += HOUR;
  responses[KEV.url] = ok(
    kev([{ cve: 'CVE-2026-10001', added: '2026-12-19' }, { cve: 'CVE-2026-10002', added: '2026-01-01' }, { cve: 'CVE-2026-10003', added: '2026-12-10' }]),
  );
  await run(KEV);
  expect(notifications()).toEqual([{ key: 'cve:CVE-2026-10003', kind: 'urgent' }]);
  now += HOUR;
  await run(KEV);
  expect(notifications()).toHaveLength(1);
});

test('only models that become free later are stored', async () => {
  const models = source({ id: 'openrouter_free', type: 'openrouter_free', category: 'deal', url: 'https://or.test/' });
  const body = (...ids: string[]) => ok(JSON.stringify({ data: ids.map((id) => ({ id, name: id, description: 'd'.repeat(120) })) }));
  responses[models.url] = body('a:free', 'paid');
  await run(models);
  expect(stories()).toEqual([]);
  now += HOUR;
  responses[models.url] = body('a:free', 'b:free');
  await run(models);
  expect(stories()).toEqual([{ title: 'OpenRouter mở miễn phí model b:free', silent: 0 }]);
  expect(notifications()).toEqual([]);
});

test('blocked titles and unusable links are dropped', async () => {
  responses[FEED.url] = ok(
    rss([
      { title: 'ISC Stormcast For Friday', link: 'https://n.test/1' },
      { title: 'bad link', link: 'javascript:alert(1)' },
      { title: 'kept', link: 'https://n.test/2' },
    ]),
  );
  await run(source({ block: ['stormcast'] }));
  expect(stories()).toEqual([{ title: 'kept', silent: 1 }]);
});

test('a source with "only" keeps just the titles holding one of its words as a whole word', async () => {
  const titles = ['Feature freeze begins', 'Model now FREE on the gateway', 'Plan is 50% off today', 'Domain routing update', '免费额度上线'];
  responses[FEED.url] = ok(rss(titles.map((title, i) => ({ title, link: `https://n.test/${i}` }))));
  await run(source({ only: ['free', '% off', '免费', 'AI'] }));
  expect(stories().map((s) => (s as { title: string }).title).sort()).toEqual(['Model now FREE on the gateway', 'Plan is 50% off today', '免费额度上线'].sort());
});

test('validators are sent back and 304 counts as success', async () => {
  responses[FEED.url] = ok(rss([]), { etag: '"v1"', lastModified: 'Sun, 20 Dec 2026 00:00:00 GMT' });
  await run(FEED);
  now += HOUR;
  responses[FEED.url] = { status: 304, body: '' };
  await run(FEED);
  expect(calls[1]?.options?.headers).toEqual({ 'if-none-match': '"v1"', 'if-modified-since': 'Sun, 20 Dec 2026 00:00:00 GMT' });
  expect(db.prepare('SELECT failures, etag, last_success_at FROM sources_state').get()).toEqual({ failures: 0, etag: '"v1"', last_success_at: now });
});

test('failures back off up to six hours and do not stop other sources', async () => {
  const other = source({ id: 'other', url: 'https://other.test/' });
  responses[other.url] = ok(rss([{ title: 'works', link: 'https://n.test/w' }]));
  responses[FEED.url] = { status: 503, body: '' };
  await run(FEED, other);
  expect(stories()).toHaveLength(1);
  const nextAt = () => (db.prepare("SELECT next_at FROM sources_state WHERE source_id = 'src'").get() as { next_at: number }).next_at;
  expect(nextAt()).toBe(NOW + 20 * MINUTE);
  for (let i = 0; i < 8; i++) {
    now = nextAt();
    await run(FEED);
  }
  expect(nextAt()).toBe(now + 6 * HOUR);
});

test('a page that is not a feed counts as a failure', async () => {
  responses[FEED.url] = ok('<html><body>Please log in</body></html>');
  await run(FEED);
  expect(db.prepare('SELECT failures FROM sources_state').get()).toEqual({ failures: 1 });
});

test('a day of failures warns once, and recovery withdraws an unsent warning', async () => {
  responses[FEED.url] = new Error('down');
  for (let i = 0; i <= 5; i++) {
    await run(FEED);
    now += 6 * HOUR;
  }
  expect(notifications()).toEqual([{ key: `source:src:${NOW}`, kind: 'system' }]);
  responses[FEED.url] = ok(rss([]));
  await run(FEED);
  expect(notifications()).toEqual([]);
  expect(db.prepare('SELECT failing_since FROM sources_state').get()).toEqual({ failing_since: null });
});

test('a thin excerpt is filled from the page, once, through the guarded path', async () => {
  const link = 'https://n.test/thin';
  responses[FEED.url] = ok(rss([{ title: 'thin', link, description: 'Comments' }]));
  responses[link] = ok('<meta property="og:description" content="A full description of the story.">');
  await run(FEED);
  now += HOUR;
  await run(FEED);
  const pageCalls = calls.filter((call) => call.url === link);
  expect(pageCalls).toHaveLength(1);
  expect(pageCalls[0]?.options).toMatchObject({ publicOnly: true, timeoutMs: 10_000, maxBytes: 1_000_000, truncate: true });
  expect(db.prepare('SELECT excerpt FROM articles').get()).toEqual({ excerpt: 'A full description of the story.' });
});

test('an item is stored even when its page cannot be read', async () => {
  responses[FEED.url] = ok(rss([{ title: 'thin', link: 'https://n.test/thin', description: 'Comments' }]));
  await run(FEED);
  expect(db.prepare('SELECT title, excerpt FROM articles').get()).toEqual({ title: 'thin', excerpt: 'Comments' });
});

test('being offline is not held against the sources', async () => {
  const feeds = ['a', 'b', 'c'].map((id) => source({ id, url: `https://${id}.test/` }));
  for (let i = 0; i < 30; i++) {
    await run(...feeds);
    now += HOUR;
  }
  expect(notifications()).toEqual([]);
  for (const feed of feeds) responses[feed.url] = ok(rss([]));
  await run(...feeds);
  expect(db.prepare('SELECT count(*) AS n FROM sources_state WHERE last_success_at = ?').get(now)).toEqual({ n: 3 });
});

test('when every source answers with an error it still counts as a failure', async () => {
  const feeds = ['a', 'b', 'c'].map((id) => source({ id, url: `https://${id}.test/` }));
  for (const feed of feeds) responses[feed.url] = { status: 500, body: '' };
  await run(...feeds);
  expect(db.prepare('SELECT sum(failures) AS n FROM sources_state').get()).toEqual({ n: 3 });
});

test('an undated item still in the feed does not come back as news after it was pruned', async () => {
  responses[FEED.url] = ok(rss([{ title: 'old post', link: 'https://n.test/old' }]));
  await run(FEED);
  expect(stories()).toEqual([{ title: 'old post', silent: 1 }]);

  now += 91 * DAY;
  prune(db, now, 90);
  expect(stories()).toEqual([]);
  responses[FEED.url] = ok(rss([{ title: 'old post', link: 'https://n.test/old' }, { title: 'new post', link: 'https://n.test/new' }]));
  await run(FEED);
  expect(stories()).toEqual([{ title: 'new post', silent: 0 }]);
});
