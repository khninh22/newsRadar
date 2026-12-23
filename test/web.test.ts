import { beforeEach, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb, prune } from '../src/db.ts';
import { addArticle } from '../src/stories.ts';
import { DAY, HOUR, type RawItem, type Source, sourceState } from '../src/types.ts';
import { weekSteps } from '../src/web/filter.ts';
import type { PageData } from '../src/web/page.ts';
import { createApp } from '../src/web/server.ts';
import { item, NOW, source } from './helpers.ts';

let db: Db;
let count = 0;
const SOURCES = [source({ id: 'a', name: 'Alpha' }), source({ id: 'b', name: 'Beta' })];

beforeEach(() => {
  db = openDb(':memory:');
  count = 0;
});

function add(over: Partial<RawItem> = {}, from: Partial<Source> = {}, story: Record<string, unknown> = {}): number {
  count++;
  const id = addArticle(
    db,
    source({ id: 'a', name: 'Alpha', ...from }),
    item({ url: `https://news.test/${count}`, title: `unique${count} headline${count} word${count}`, ...over }),
    NOW,
    { silent: false },
  ).storyId;
  const fields = { ai_status: 'done', importance: 3, title_vi: `Tin số ${count}`, summary_vi: 'Tóm tắt.', reason_vi: 'Lý do.', ...story };
  db.prepare(`UPDATE stories SET ${Object.keys(fields).map((name) => `${name} = @${name}`).join(', ')} WHERE id = @id`).run({ ...fields, id });
  return id;
}

/** The same browser in every test. */
const VISITOR = `visitor=${'v'.repeat(43)}`;
const request = async (path: string, host = 'localhost:4600', init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set('cookie', [VISITOR, headers.get('cookie')].filter(Boolean).join('; '));
  return createApp({ db, sources: SOURCES, config: loadConfig('config.yaml'), now: () => NOW }).request(`http://${host}${path}`, { ...init, headers });
};

async function get(path: string, host?: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string; headers: Headers }> {
  const response = await request(path, host, { headers });
  return { status: response.status, body: await response.text(), headers: response.headers };
}
const post = (path: string, form: Record<string, string>, origin = 'http://localhost:4600') =>
  request(path, 'localhost:4600', { method: 'POST', body: new URLSearchParams(form), headers: { origin } });
/** What the browser gets when it moves inside the app. */
const data = async (path: string, headers: Record<string, string> = {}) => JSON.parse((await get(path, undefined, { accept: 'application/json', ...headers })).body) as PageData;
const list = async (path: string) => {
  const page = await data(path);
  if (page.page !== 'list' && page.page !== 'detail') throw new Error(`no list on ${path}`);
  return page;
};
const detail = async (path: string) => {
  const page = await data(path);
  if (page.page !== 'detail') throw new Error(`no story on ${path}`);
  return page.story;
};
/** Story ids in the list, in page order. */
const listed = async (path: string) => (await list(path)).list.stories.map((story) => story.id);

test('newest first by publication time, whatever order they arrived in', async () => {
  const old = add({ publishedAt: NOW - 3 * HOUR });
  const fresh = add({ publishedAt: NOW - HOUR });
  const middle = add({ publishedAt: NOW - 2 * HOUR });
  expect(await listed('/')).toEqual([fresh, middle, old]);
});

test('category, source and day filters combine', async () => {
  const wanted = add({ publishedAt: NOW - HOUR }, { id: 'b', name: 'Beta', category: 'ai' }, { category: 'ai' });
  add({ publishedAt: NOW - HOUR }, { category: 'ai' }, { category: 'ai' });
  add({ publishedAt: NOW - HOUR }, { id: 'b', name: 'Beta' });
  add({ publishedAt: NOW - 2 * DAY }, { id: 'b', name: 'Beta', category: 'ai' }, { category: 'ai' });
  expect(await listed('/?cat=ai&source=Beta&day=2026-12-20')).toEqual([wanted]);
  expect(await listed('/?cat=ai&source=Beta')).toHaveLength(2);
});

test('irrelevant stories and deals that are not tech are never listed', async () => {
  add({}, {}, { category: 'irrelevant' });
  add({}, { category: 'deal' }, { category: 'deal', deal_type: 'other' });
  expect(await listed('/')).toEqual([]);
});

test('expired deals are hidden until asked for', async () => {
  const live = add({}, { category: 'deal' }, { category: 'deal', deal_type: 'tech', deal_expires_at: NOW + DAY });
  const expired = add({ publishedAt: NOW - HOUR }, { category: 'deal' }, { category: 'deal', deal_type: 'tech', deal_expires_at: NOW });
  expect(await listed('/?cat=deal')).toEqual([live]);
  expect(await listed('/?cat=deal&expired=1')).toEqual([live, expired]);
});

test('narrow spaces from the model become ordinary ones, which the font can show', async () => {
  add({}, {}, { title_vi: 'Tặng 500\u202fUSD' });
  expect((await list('/')).list.stories[0]?.title).toBe('Tặng 500\u00a0USD');
});

test('30 stories a page, and the next page continues', async () => {
  for (let i = 0; i < 31; i++) add({ publishedAt: NOW - i * 1000 });
  const first = await listed('/');
  const second = await listed('/?page=2');
  expect([first.length, second.length]).toEqual([30, 1]);
  expect(first).not.toContain(second[0]);
});

test.each([
  ['Vietnamese without accents', 'lo hong nghiem trong dien'],
  ['Vietnamese with accents', 'Lỗ hổng điện'],
  ['decomposed accents', 'lỗ hổng'.normalize('NFD')],
  ['original title', 'openssl'],
  ['start of a word', 'opens'],
  ['part of a CVE', 'CVE-2026-1234'],
  ['Chinese inside a sentence', '云服务'],
])('search finds a story by %s', async (_name, q) => {
  const id = add({ title: 'OpenSSL flaw CVE-2026-12345 免费云服务器' }, {}, { title_vi: 'Lỗ hổng nghiêm trọng', summary_vi: 'Ảnh hưởng thiết bị điện tử.' });
  add();
  expect(await listed(`/?q=${encodeURIComponent(q)}`)).toEqual([id]);
});

test.each(['"', '*', 'a OR', 'NEAR(', '-', 'title:x', "';--", '%'])('odd search text %s is safe', async (q) => {
  add();
  expect((await get(`/?q=${encodeURIComponent(q)}`)).status).toBe(200);
});

test('search follows a new translation, a joined article and a deletion', async () => {
  const id = add({ title: 'Acme Router firmware bug found today', url: 'https://news.test/same' });
  addArticle(db, source({ id: 'b', name: 'Beta' }), item({ title: 'Totally zebra wording', url: 'https://news.test/same' }), NOW, { silent: false });
  expect(await listed('/?q=zebra')).toEqual([id]);
  db.prepare("UPDATE stories SET title_vi = 'Bộ định tuyến' WHERE id = ?").run(id);
  expect(await listed('/?q=dinh+tuyen')).toEqual([id]);
  db.prepare('DELETE FROM stories WHERE id = ?').run(id);
  expect(db.prepare('SELECT count(*) AS n FROM story_search').get()).toEqual({ n: 0 });
});

test('bad parameters fall back instead of failing', async () => {
  const id = add();
  expect(await listed('/?cat=nope&day=nope&page=-3&source=')).toEqual([id]);
  expect((await get('/?page=99999999999999999999')).status).toBe(200);
});

test('detail has the summary, original title, reason, every source and deal facts', async () => {
  const until = Date.UTC(2026, 11, 25);
  const id = add(
    { title: 'Original deal title', url: 'https://news.test/deal' },
    { category: 'deal' },
    { category: 'deal', deal_type: 'tech', title_vi: 'Tiêu đề Việt', summary_vi: 'Phần tóm tắt.', reason_vi: 'Vì rẻ.', deal_code: 'SAVE20', deal_value: '20%', deal_region: 'Mỹ', deal_expires_at: until },
  );
  addArticle(db, source({ id: 'b', name: 'Beta', category: 'deal' }), item({ url: 'https://news.test/deal' }), NOW, { silent: false });
  const story = await detail(`/s/${id}`);
  expect(story).toMatchObject({ title: 'Tiêu đề Việt', originalTitle: 'Original deal title', summary: 'Phần tóm tắt.', reason: 'Vì rẻ.', dealCode: 'SAVE20', dealValue: '20%', dealRegion: 'Mỹ', expiresAt: until, link: 'https://news.test/deal' });
  expect(story.articles.map((article) => article.source_name)).toEqual(['Alpha', 'Beta']);
});

test('a story without a translation shows its original text', async () => {
  const id = add({ title: 'Only English here', excerpt: 'English excerpt.' }, {}, { ai_status: 'pending', title_vi: null, summary_vi: null, reason_vi: null, importance: null });
  expect(await detail(`/s/${id}`)).toMatchObject({ title: 'Only English here', summary: 'English excerpt.', translated: false, waiting: true });
});

test('related stories share a CVE or similar wording, at most 5, never hidden ones', async () => {
  const id = add({ title: 'Acme gateway breach hits hospitals CVE-2026-1111' }, {}, { title_vi: 'Chính' });
  const sameCve = add({ title: 'Something else entirely' }, {}, { cves: '["CVE-2026-1111"]', title_vi: 'Cùng mã' });
  const similar = add({ title: 'Hospitals recover after Acme gateway outage' }, {}, { title_vi: 'Gần giống' });
  add({ title: 'Acme gateway hospitals gossip' }, {}, { category: 'irrelevant', title_vi: 'Bị ẩn' });
  add({ title: 'Unrelated football result' }, {}, { title_vi: 'Không dính' });
  expect((await detail(`/s/${id}`)).related.map((story) => story.id)).toEqual([sameCve, similar]);
});

test('unknown stories and paths are a 404 page', async () => {
  for (const path of ['/s/999', '/s/abc', '/nope', '/assets/fonts/..%2f..%2fpackage.json', '/assets/server.ts']) {
    expect((await get(path)).status, path).toBe(404);
  }
});

test('feed text and search text cannot inject markup', async () => {
  const id = add({ title: '<img src=x onerror=alert(1)>', excerpt: '<b>hi</b>' }, { name: '"><script>1</script>' }, { title_vi: '<script>alert(1)</script>' });
  for (const path of ['/', `/s/${id}`, `/?q=${encodeURIComponent('"><script>alert(1)</script>')}`]) {
    const { body } = await get(path);
    expect(body).not.toMatch(/<script>|<img src=x/);
  }
});

test('only this machine is served, with a strict content policy', async () => {
  expect((await get('/', 'evil.example')).status).toBe(403);
  const { headers } = await get('/', '127.0.0.1:4600');
  expect(headers.get('content-security-policy')).toMatch(/default-src 'none'/);
  expect(headers.get('content-security-policy')).not.toMatch(/unsafe/);
});

test('status lists every source with its state, and AI usage', async () => {
  db.prepare("INSERT INTO sources_state (source_id, last_success_at, failures, failing_since, last_error) VALUES ('a', ?, 0, NULL, NULL), ('b', NULL, 3, ?, 'HTTP 403')").run(NOW - HOUR, NOW - DAY);
  db.prepare("INSERT INTO ai_usage VALUES ('2026-12-20', 'groq', 12, 34567)").run();
  const page = await data('/status');
  if (page.page !== 'status') throw new Error('no status');
  expect(page.status.sources).toMatchObject([{ name: 'Beta', failures: 3, error: 'HTTP 403' }, { name: 'Alpha', failures: 0, lastSuccessAt: NOW - HOUR }]);
  expect(page.status.ai.find((ai) => ai.id === 'groq')).toMatchObject({ requests: 12, tokens: 34567 });
});

test('styles, script and fonts are served', async () => {
  const { body } = await get('/');
  const paths = [...body.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((match) => match[1] ?? '');
  expect(paths.length).toBeGreaterThanOrEqual(3);
  for (const path of paths) expect((await get(path)).status, path).toBe(200);
  const css = (await get(paths.find((path) => path.includes('.css')) ?? '')).body;
  const font = /url\(["']?(\/assets\/[^)"']+\.woff2)/.exec(css)?.[1] ?? '';
  expect((await get(font)).headers.get('content-type')).toBe('font/woff2');
});

test('the list opens without a story; a story page keeps the list beside it', async () => {
  const id = add();
  expect((await data('/')).page).toBe('list');
  expect((await data(`/s/${id}`)).page).toBe('detail');
  expect(await listed(`/s/${id}`)).toEqual([id]);
});

test('the first page load carries its data, so nothing is fetched twice', async () => {
  const id = add();
  const { body, headers } = await get(`/s/${id}`);
  const json = /<script id="page" type="application\/json">([^<]*)<\/script>/.exec(body)?.[1] ?? '';
  expect(JSON.parse(json)).toMatchObject({ page: 'detail', story: { id } });
  expect(headers.get('content-type')).toMatch(/^text\/html/);
});

test('page data is never kept by the browser in place of the page itself', async () => {
  const { headers } = await get('/', undefined, { accept: 'application/json' });
  expect(headers.get('cache-control')).toBe('no-store');
  expect(headers.get('vary')).toMatch(/accept/i);
});

test('quick views pick out what matters', async () => {
  const deal = { category: 'deal', deal_type: 'tech' };
  const important = add({ publishedAt: NOW - 1 }, {}, { importance: 4 });
  const exploited = add({ publishedAt: NOW - 2 }, { id: 'cisa_kev', name: 'CISA KEV' });
  const code = add({ publishedAt: NOW - 3 }, { category: 'deal' }, { ...deal, deal_code: 'SAVE20' });
  const later = add({ publishedAt: NOW - 4 }, { category: 'deal' }, { ...deal, deal_expires_at: NOW + 6 * DAY });
  const sooner = add({ publishedAt: NOW - 5 }, { category: 'deal' }, { ...deal, deal_expires_at: NOW + DAY });
  add({ publishedAt: NOW - 6 }, { category: 'deal' }, { ...deal, deal_expires_at: NOW + 8 * DAY });
  const alerted = add({ publishedAt: NOW - 7 });
  db.prepare("INSERT INTO notifications (key, kind, story_id, status, created_at) VALUES ('k', 'story', ?, 'sent', 0)").run(alerted);
  expect(await listed('/?view=important')).toEqual([important]);
  expect(await listed('/?view=exploited')).toEqual([exploited]);
  expect(await listed('/?view=code')).toEqual([code]);
  expect(await listed('/?view=ending')).toEqual([sooner, later]);
  expect(await listed('/?view=alerted')).toEqual([alerted]);
  expect(await listed('/?view=nope')).toHaveLength(7);
});

test('a quick view with nothing in it is left out of the menu, except saved stories', async () => {
  add({}, {}, { importance: 5 });
  expect((await data('/')).menu.views.map(({ view }) => view)).toEqual(['important', 'saved']);
});

test('sorting by importance, then newest; stories not rated yet come last', async () => {
  const unrated = add({ publishedAt: NOW }, {}, { importance: null });
  const low = add({ publishedAt: NOW - 1 }, {}, { importance: 2 });
  const older = add({ publishedAt: NOW - 3 }, {}, { importance: 5 });
  const newer = add({ publishedAt: NOW - 2 }, {}, { importance: 5 });
  expect(await listed('/?sort=top&minor=1')).toEqual([newer, older, low, unrated]);
});

test('sources in the menu are grouped with their number of visible stories', async () => {
  add();
  add();
  add({}, {}, { category: 'irrelevant' });
  add({}, { id: 'b', name: 'Beta & Co', category: 'ai' }, { category: 'ai' });
  expect((await data('/')).menu.sources).toEqual([{ name: 'Alpha', count: 2 }, { name: 'Beta & Co', count: 1 }]);
});

test('a story can be saved and unsaved, and comes back to the same place', async () => {
  const id = add({}, { category: 'deal' }, { category: 'deal', deal_type: 'tech', deal_expires_at: NOW - DAY });
  const saved = await post(`/s/${id}/save?cat=deal`, { on: '1' });
  expect([saved.status, saved.headers.get('location')]).toEqual([303, `/s/${id}?cat=deal`]);
  // Saved on purpose, so an expired deal still shows.
  expect(await listed('/?view=saved')).toEqual([id]);
  await post(`/s/${id}/save`, { on: '0' });
  expect(await listed('/?view=saved')).toEqual([]);
  expect((await post('/s/999/save', { on: '1' })).status).toBe(404);
});

test('saved stories outlive the retention time', async () => {
  const kept = add();
  add();
  await post(`/s/${kept}/save`, { on: '1' });
  prune(db, NOW + 100 * DAY, 90);
  expect(db.prepare('SELECT id FROM stories').pluck().all()).toEqual([kept]);
});

test('another web site cannot save stories or change settings here', async () => {
  const id = add();
  expect((await post(`/s/${id}/save`, { on: '1' }, 'https://evil.example')).status).toBe(403);
  expect((await post('/prefs', { theme: 'dark' }, 'https://evil.example')).status).toBe(403);
  expect(await listed('/?view=saved')).toEqual([]);
});

test('an opened story is marked as read, without losing its saved mark', async () => {
  const id = add();
  const other = add();
  await post(`/s/${id}/save`, { on: '1' });
  await get(`/s/${id}`);
  const read = Object.fromEntries((await list('/')).list.stories.map((story) => [story.id, story.read]));
  expect(read).toEqual({ [id]: true, [other]: false });
  expect(await listed('/?view=saved')).toEqual([id]);
});

test('theme and summaries are remembered in cookies', async () => {
  add();
  expect((await data('/')).summaries).toBe(false);
  const theme = await post('/prefs', { theme: 'dark', back: '/?cat=ai' });
  expect([theme.status, theme.headers.get('location')]).toEqual([303, '/?cat=ai']);
  expect(theme.headers.get('set-cookie')).toMatch(/^theme=dark;.*HttpOnly.*SameSite=Lax/);
  const summary = await post('/prefs', { summary: '1' });
  expect(summary.headers.get('set-cookie')).toMatch(/^summary=1;/);
  const cookie = 'theme=dark; summary=1';
  expect((await get('/', undefined, { cookie })).body).toContain('data-theme="dark"');
  expect(await data('/', { cookie })).toMatchObject({ theme: 'dark', summaries: true });
  expect((await get('/', undefined, { cookie: 'theme="><script>' })).body).toContain('data-theme="auto"');
});

test.each(['//evil.example', 'https://evil.example', '/\\evil.example', '/\t/evil.example', 'x'])('settings never send the reader to %s', async (back) => {
  expect((await post('/prefs', { theme: 'dark', back })).headers.get('location')).toBe('/tin');
});

/** The number of stories on each day of the calendar strip. */
const strip = async (path: string) => (await list(path)).list.days.map(({ day, count }) => `${day} ${count}`);

test('the calendar strip counts the last 7 days in Vietnam and opens one of them', async () => {
  // NOW is 16:00 on 20 December in Vietnam, where that day began at 17:00 UTC on the 19th.
  const midnight = Date.UTC(2026, 11, 19, 17);
  const today = add({ publishedAt: midnight });
  const yesterday = add({ publishedAt: midnight - 1 });
  add({ publishedAt: NOW - 30 * DAY });
  expect(await strip('/')).toEqual(['2026-12-14 0', '2026-12-15 0', '2026-12-16 0', '2026-12-17 0', '2026-12-18 0', '2026-12-19 1', '2026-12-20 1']);
  expect(await listed('/?day=2026-12-20')).toEqual([today]);
  expect(await listed('/?day=2026-12-19')).toEqual([yesterday]);
  // The strip keeps its numbers when a day is chosen, and follows the other conditions.
  expect((await strip('/?day=2026-12-19')).slice(-2)).toEqual(['2026-12-19 1', '2026-12-20 1']);
  expect((await strip('/?cat=ai')).slice(-2)).toEqual(['2026-12-19 0', '2026-12-20 0']);
});

test('an older day moves the strip there; a wrong day is ignored', async () => {
  const id = add({ publishedAt: NOW - 30 * DAY });
  expect((await strip('/?day=2026-11-20')).at(-1)).toBe('2026-11-20 1');
  for (const day of ['2026-13-45', 'x', '20261220']) expect(await listed(`/?day=${day}`), day).toEqual([id]);
});

const digest = async () => {
  const { top, ending } = (await list('/')).digest;
  return [...top, ...ending].map((story) => story.id);
};

test('the digest has the most important stories of 24 hours, then deals about to end', async () => {
  const deal = { category: 'deal', deal_type: 'tech', importance: 2 };
  const four = add({ publishedAt: NOW - 1 }, {}, { importance: 4 });
  const five = add({ publishedAt: NOW - 2 }, {}, { importance: 5 });
  add({ publishedAt: NOW - 25 * HOUR }, {}, { importance: 5 });
  add({ publishedAt: NOW - 3 }, {}, { importance: 3 });
  const later = add({}, { category: 'deal' }, { ...deal, deal_expires_at: NOW + 3 * DAY });
  const sooner = add({}, { category: 'deal' }, { ...deal, deal_expires_at: NOW + DAY });
  add({}, { category: 'deal' }, { ...deal, deal_expires_at: NOW - DAY });
  expect(await digest()).toEqual([five, four, sooner, later]);
});

test('a story can be saved from the list and the reader stays there', async () => {
  const id = add();
  const saved = await post(`/s/${id}/save`, { on: '1', back: '/?cat=security&page=2' });
  expect(saved.headers.get('location')).toBe('/?cat=security&page=2');
  expect((await post(`/s/${id}/save`, { on: '1', back: '//evil.example' })).headers.get('location')).toBe('/tin');
  expect((await list('/')).list.stories[0]?.saved).toBe(true);
});

test('CVE numbers of a story come from the model and from the titles', async () => {
  const id = add({ title: 'Flaw CVE-2026-1111' }, {}, { cves: '["CVE-2026-2222"]' });
  expect((await detail(`/s/${id}`)).cves.sort()).toEqual(['CVE-2026-1111', 'CVE-2026-2222']);
});

/** Quick views and sources with what each would show. */
const menuCounts = async (path: string) => {
  const { menu } = await data(path);
  return Object.fromEntries([...menu.views.map(({ view, count }) => [view, count]), ...menu.sources.map(({ name, count }) => [name, count])]);
};

test('quick views and sources add to the filter and count what they would show', async () => {
  add({}, {}, { importance: 5, category: 'ai' });
  add({}, { id: 'b', name: 'Beta' }, { importance: 5 });
  add({}, { id: 'b', name: 'Beta' }, { importance: 2, category: 'ai' });
  expect(await menuCounts('/?cat=ai&minor=1')).toMatchObject({ important: 1, Alpha: 1, Beta: 1 });
  expect(await menuCounts('/?cat=ai&view=important&source=Alpha')).toMatchObject({ important: 1, Alpha: 1 });
});

test('a view stays in the menu with 0 when the other conditions leave nothing in it', async () => {
  add({}, {}, { importance: 5 });
  add({}, {}, { importance: 2, category: 'ai' });
  expect(await menuCounts('/?cat=ai')).toMatchObject({ important: 0 });
});

test('an empty list says which condition to drop and what that brings', async () => {
  add({ title: 'Zebra' }, {}, { category: 'ai' });
  add({}, {}, { category: 'deal', deal_type: 'tech' });
  const page = await data('/?cat=deal&source=Alpha&q=Zebra');
  expect(page.page === 'list' && page.waysOut).toEqual([{ drop: 'category', count: 1 }]);
});

test('the list lives at /tin', async () => {
  const id = add({}, {}, { category: 'ai' });
  expect(await listed('/tin?cat=ai')).toEqual([id]);
});

test('a form far larger than any real one is refused', async () => {
  expect((await post('/prefs', { theme: 'dark', back: `/${'x'.repeat(200_000)}` })).status).toBe(413);
  const id = add();
  expect((await post(`/s/${id}/save`, { on: '1', back: `/${'x'.repeat(200_000)}` })).status).toBe(413);
  expect(await listed('/?view=saved')).toEqual([]);
});

test('the overview counts a day against the one before, and two weeks day by day', async () => {
  add({ publishedAt: NOW - HOUR }, {}, { importance: 5 });
  add({ publishedAt: NOW - 2 * HOUR }, {}, { importance: 2 });
  add({ publishedAt: NOW - 25 * HOUR }, {}, { importance: 4 });
  add({ publishedAt: NOW - HOUR }, {}, { category: 'irrelevant' });
  add({ publishedAt: NOW - 3 * DAY }, { id: 'cisa_kev', name: 'CISA KEV' }, { importance: 3 });
  add({ publishedAt: NOW - 20 * DAY }, { category: 'deal' }, { category: 'deal', deal_type: 'tech', importance: 3, deal_expires_at: NOW + DAY });
  const page = await data('/tong-quan');
  if (page.page !== 'overview') throw new Error('no overview');
  const { fresh, important, exploited, deals, days, categories } = page.overview;
  expect(fresh).toEqual({ now: 2, before: 1 });
  expect(important).toEqual({ now: 1, before: 1 });
  expect(exploited).toEqual({ now: 1, before: 0 });
  expect(deals).toEqual({ live: 1, ending: 1 });
  expect(days).toHaveLength(14);
  expect(days.at(-1)).toEqual({ day: '2026-12-20', total: 2, important: 1 });
  expect(days.at(-2)).toEqual({ day: '2026-12-19', total: 1, important: 1 });
  expect(categories).toEqual({ security: 4, ai: 0, tech: 0, deal: 0 });
});

test('the week steps back until stories are too old to exist, and forward to today', () => {
  expect(weekSteps('2026-12-14', '2026-12-20', '2026-12-20')).toEqual({ before: '2026-12-13', after: null });
  expect(weekSteps('2026-12-07', '2026-12-13', '2026-12-20')).toEqual({ before: '2026-12-06', after: '' });
  expect(weekSteps('2026-07-26', '2026-08-01', '2026-12-20')).toEqual({ before: null, after: '2026-08-08' });
});

test('minor stories are hidden until asked for, but search and saved still show them', async () => {
  const worth = add({ publishedAt: NOW - HOUR }, {}, { importance: 3 });
  const waiting = add({ publishedAt: NOW - 2 * HOUR });
  const minor = add({ publishedAt: NOW - 3 * HOUR, title: 'Chuyện vặt hiếm gặp' }, {}, { importance: 2 });
  expect(await listed('/')).toEqual([worth, waiting]);
  expect((await list('/')).list.total).toBe(2);
  expect(await listed('/?minor=1')).toEqual([worth, waiting, minor]);
  expect(await listed('/?q=hiếm')).toEqual([minor]);
  await post(`/s/${minor}/save`, { on: '1' });
  expect(await listed('/?view=saved')).toEqual([minor]);
});

test('a source counts as failing from the third miss in a row, and those come first', async () => {
  expect([0, 1, 2, 3].map((failures) => sourceState({ failures, lastSuccessAt: NOW }))).toEqual(['ok', 'retrying', 'retrying', 'failing']);
  expect(sourceState({ failures: 0, lastSuccessAt: null })).toBe('new');
  db.prepare("INSERT INTO sources_state (source_id, last_success_at, failures) VALUES ('a', ?, 1), ('b', ?, 3)").run(NOW, NOW);
  const page = await data('/status');
  if (page.page !== 'status') throw new Error('no status');
  expect(page.status.sources.slice(0, 2).map((source) => source.name)).toEqual(['Beta', 'Alpha']);
});
