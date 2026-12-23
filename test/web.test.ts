import { beforeEach, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb, prune } from '../src/db.ts';
import { addArticle } from '../src/stories.ts';
import { DAY, HOUR, type RawItem, type Source } from '../src/types.ts';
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
/** Story ids in the list, in page order. */
const listed = async (path: string) => [...(await get(path)).body.matchAll(/data-story="(\d+)"/g)].map((match) => Number(match[1]));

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
  expect((await get('/')).body).toContain('Tặng 500\u00a0USD');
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

test('nothing found offers a way back', async () => {
  add();
  const { body } = await get('/?q=khongcogihet');
  expect(body).toContain('Không tìm thấy');
  expect(body).toContain('Xóa bộ lọc');
});

test('detail shows the summary, original title, reason, every source and deal facts', async () => {
  const id = add(
    { title: 'Original deal title', url: 'https://news.test/deal' },
    { category: 'deal' },
    { category: 'deal', deal_type: 'tech', title_vi: 'Tiêu đề Việt', summary_vi: 'Phần tóm tắt.', reason_vi: 'Vì rẻ.', deal_code: 'SAVE20', deal_value: '20%', deal_region: 'Mỹ', deal_expires_at: Date.UTC(2026, 11, 25) },
  );
  addArticle(db, source({ id: 'b', name: 'Beta', category: 'deal' }), item({ url: 'https://news.test/deal' }), NOW, { silent: false });
  const { status, body } = await get(`/s/${id}`);
  expect(status).toBe(200);
  for (const text of ['Tiêu đề Việt', 'Original deal title', 'Phần tóm tắt.', 'Vì rẻ.', 'SAVE20', '20%', 'Mỹ', '24/12/2026', 'Alpha', 'Beta', 'https://news.test/deal']) {
    expect(body).toContain(text);
  }
});

test('a story without a translation shows its original text', async () => {
  const id = add({ title: 'Only English here', excerpt: 'English excerpt.' }, {}, { ai_status: 'pending', title_vi: null, summary_vi: null, reason_vi: null, importance: null });
  const { body } = await get(`/s/${id}`);
  expect(body).toContain('Only English here');
  expect(body).toContain('English excerpt.');
});

test('related stories share a CVE or similar wording, at most 5, never hidden ones', async () => {
  const id = add({ title: 'Acme gateway breach hits hospitals CVE-2026-1111' }, {}, { title_vi: 'Chính' });
  const sameCve = add({ title: 'Something else entirely' }, {}, { cves: '["CVE-2026-1111"]', title_vi: 'Cùng mã' });
  const similar = add({ title: 'Hospitals recover after Acme gateway outage' }, {}, { title_vi: 'Gần giống' });
  add({ title: 'Acme gateway hospitals gossip' }, {}, { category: 'irrelevant', title_vi: 'Bị ẩn' });
  add({ title: 'Unrelated football result' }, {}, { title_vi: 'Không dính' });
  const related = (await get(`/s/${id}`)).body.split('Tin liên quan')[1] ?? '';
  expect([...related.matchAll(/href="\/s\/(\d+)/g)].map((match) => Number(match[1]))).toEqual([sameCve, similar]);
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
  const { body } = await get('/status');
  for (const text of ['Alpha', 'Beta', 'HTTP 403', '1 giờ trước', '34.567']) expect(body).toContain(text);
});

test('styles, script and fonts are served', async () => {
  const { body } = await get('/');
  const paths = [...body.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((match) => match[1] ?? '');
  expect(paths.length).toBeGreaterThanOrEqual(2);
  for (const path of paths) expect((await get(path)).status, path).toBe(200);
  const css = (await get(paths.find((path) => path.includes('.css')) ?? '')).body;
  const font = /url\((\/assets\/fonts\/[^)]+)\)/.exec(css)?.[1] ?? '';
  expect((await get(font)).headers.get('content-type')).toBe('font/woff2');
});

test('the list opens without a story; a story page keeps the list beside it', async () => {
  const id = add();
  expect((await get('/')).body).not.toContain('class="detail"');
  const { body } = await get(`/s/${id}`);
  expect(body).toContain('class="detail"');
  expect(body).toContain(`data-story="${id}"`);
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
  const { body } = await get('/');
  expect(body).toContain('view=important');
  expect(body).toContain('view=saved');
  expect(body).not.toContain('view=code');
});

test('sorting by importance, then newest; stories not rated yet come last', async () => {
  const unrated = add({ publishedAt: NOW }, {}, { importance: null });
  const low = add({ publishedAt: NOW - 1 }, {}, { importance: 2 });
  const older = add({ publishedAt: NOW - 3 }, {}, { importance: 5 });
  const newer = add({ publishedAt: NOW - 2 }, {}, { importance: 5 });
  expect(await listed('/?sort=top')).toEqual([newer, older, low, unrated]);
});

test('sources in the menu are grouped with their number of visible stories', async () => {
  add();
  add();
  add({}, {}, { category: 'irrelevant' });
  add({}, { id: 'b', name: 'Beta & Co', category: 'ai' }, { category: 'ai' });
  const { body } = await get('/');
  expect(body).toMatch(/source=Alpha"[^>]*>Alpha <span class="count">2</);
  expect(body).toMatch(/source=Beta\+%26\+Co"[^>]*>Beta &amp; Co <span class="count">1</);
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
  const { body } = await get('/');
  expect(body).toContain(`class="item read" data-story="${id}"`);
  expect(body).toContain(`class="item" data-story="${other}"`);
  expect(await listed('/?view=saved')).toEqual([id]);
});

test('theme and summaries are remembered in cookies', async () => {
  add();
  expect((await get('/')).body).not.toContain('class="summary"');
  const theme = await post('/prefs', { theme: 'dark', back: '/?cat=ai' });
  expect([theme.status, theme.headers.get('location')]).toEqual([303, '/?cat=ai']);
  expect(theme.headers.get('set-cookie')).toMatch(/^theme=dark;.*HttpOnly.*SameSite=Lax/);
  const summary = await post('/prefs', { summary: '1' });
  expect(summary.headers.get('set-cookie')).toMatch(/^summary=1;/);
  const { body } = await get('/', undefined, { cookie: 'theme=dark; summary=1' });
  expect(body).toContain('data-theme="dark"');
  expect(body).toContain('value="dark" aria-pressed="true"');
  expect(body).toContain('value="light" aria-pressed="false"');
  expect(body).toContain('class="summary"');
  expect((await get('/', undefined, { cookie: 'theme="><script>' })).body).toContain('data-theme="auto"');
});

test.each(['//evil.example', 'https://evil.example', '/\\evil.example', '/\t/evil.example', 'x'])('settings never send the reader to %s', async (back) => {
  expect((await post('/prefs', { theme: 'dark', back })).headers.get('location')).toBe('/tin');
});

test('previous and next follow the order of the list', async () => {
  const [first, middle, last] = [add({ publishedAt: NOW - 1 }), add({ publishedAt: NOW - 2 }), add({ publishedAt: NOW - 3 })];
  const { body } = await get(`/s/${middle}?sort=top`);
  expect(body).toContain(`href="/s/${first}?sort=top" rel="prev"`);
  expect(body).toContain(`href="/s/${last}?sort=top" rel="next"`);
});

/** The number of stories on each day of the calendar strip. */
const strip = async (path: string) => [...(await get(path)).body.matchAll(/data-day="([\d-]+)"[^]*?<small>([\d.]+)</g)].map((match) => `${match[1]} ${match[2]}`);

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

test('newest first is split by day in Vietnam; other orders are not', async () => {
  add({ publishedAt: NOW });
  add({ publishedAt: NOW - 1000 });
  add({ publishedAt: NOW - DAY });
  const days = async (path: string) => [...(await get(path)).body.matchAll(/<h2 class="day/g)].length;
  expect([await days('/'), await days('/?sort=top')]).toEqual([2, 0]);
  expect((await get('/')).body).toContain('Hôm nay');
});

const digest = async () => {
  const part = (await get('/')).body.split('class="digest"')[1]?.split('</aside>')[0] ?? '';
  return [...part.matchAll(/href="\/s\/(\d+)/g)].map((match) => Number(match[1]));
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
  expect((await get('/?cat=security')).body).toContain(`action="/s/${id}/save"`);
  const saved = await post(`/s/${id}/save`, { on: '1', back: '/?cat=security&page=2' });
  expect(saved.headers.get('location')).toBe('/?cat=security&page=2');
  expect((await post(`/s/${id}/save`, { on: '1', back: '//evil.example' })).headers.get('location')).toBe('/tin');
  expect((await get('/')).body).toContain('class="item"');
});

test('CVE numbers of a story lead to everything about them', async () => {
  const id = add({ title: 'Flaw CVE-2026-1111' }, {}, { cves: '["CVE-2026-2222"]' });
  const { body } = await get(`/s/${id}`);
  for (const cve of ['CVE-2026-1111', 'CVE-2026-2222']) expect(body).toContain(`href="/tin?q=${cve}"`);
});

/** Link targets and numbers of the side menu. */
const menuLinks = async (path: string) =>
  [...((await get(path)).body.split('id="menu"')[1] ?? '').matchAll(/href="(\/tin\?[^"]*)"[^>]*>(?:(?!<\/a>)[^])*?class="count">([\d.]+)</g)].map((match) => `${match[1]?.replaceAll('&amp;', '&')} ${match[2]}`);

test('quick views and sources add to the filter and count what they would show', async () => {
  add({}, {}, { importance: 5, category: 'ai' });
  add({}, { id: 'b', name: 'Beta' }, { importance: 5 });
  add({}, { id: 'b', name: 'Beta' }, { importance: 2, category: 'ai' });
  const links = await menuLinks('/?cat=ai');
  expect(links).toContain('/tin?cat=ai&view=important 1');
  expect(links).toContain('/tin?cat=ai&source=Alpha 1');
  expect(links).toContain('/tin?cat=ai&source=Beta 1');
  // Chosen once more, a view or source is taken off again; the other sources stay on offer.
  const chosen = await menuLinks('/?cat=ai&view=important&source=Alpha');
  expect(chosen).toContain('/tin?cat=ai&source=Alpha 1');
  expect(chosen).toContain('/tin?cat=ai&view=important 1');
});

test('a view stays in the menu with 0 when the other conditions leave nothing in it', async () => {
  add({}, {}, { importance: 5 });
  add({}, {}, { importance: 2, category: 'ai' });
  expect(await menuLinks('/?cat=ai')).toContain('/tin?cat=ai&view=important 0');
});

test('search looks in everything, whatever is chosen', async () => {
  add();
  const form = (await get('/?cat=ai&day=2026-12-20&view=important')).body.match(/<form class="search"[^]*?<\/form>/)?.[0] ?? '';
  expect(form).not.toContain('type="hidden"');
});

test('a highlight opened from a filtered list keeps the filter', async () => {
  const id = add({ publishedAt: NOW - 1 }, {}, { importance: 5 });
  expect((await get('/?cat=ai')).body).toContain(`href="/s/${id}?cat=ai"`);
});

test('an empty list says which condition to drop and what that brings', async () => {
  add({ title: 'Zebra' }, {}, { category: 'ai' });
  add({}, {}, { category: 'deal', deal_type: 'tech' });
  const { body } = await get('/?cat=deal&source=Alpha&q=Zebra');
  expect(body).toMatch(/href="\/tin\?source=Alpha&amp;q=Zebra"[^>]*>Bỏ mục Ưu đãi: 1 tin</);
  expect(body).not.toContain('Bỏ nguồn');
});

test('the strip stops going back once stories are too old to exist', async () => {
  expect((await get('/')).body).toContain('Tuần trước');
  expect((await get('/?day=2026-08-01')).body).not.toContain('Tuần trước');
});

test('the list lives at /tin and no page links to the bare front address', async () => {
  const id = add({}, {}, { category: 'ai' });
  expect(await listed('/tin?cat=ai')).toEqual([id]);
  for (const path of ['/tin', '/tin?cat=ai&q=khongco', `/s/${id}?cat=ai`, '/status']) {
    const { body } = await get(path);
    expect(body, path).not.toMatch(/(href|action|value)="\/(\?[^"]*)?"/);
    expect(body, path).toMatch(/href="\/tin/);
  }
});

test('a form far larger than any real one is refused', async () => {
  expect((await post('/prefs', { theme: 'dark', back: `/${'x'.repeat(200_000)}` })).status).toBe(413);
  const id = add();
  expect((await post(`/s/${id}/save`, { on: '1', back: `/${'x'.repeat(200_000)}` })).status).toBe(413);
  expect(await listed('/?view=saved')).toEqual([]);
});

test('the actions of a story sit together right under its summary', async () => {
  const { body } = await get(`/s/${add()}`);
  const bar = /<div class="detail-bar">([\s\S]*?)<\/div>/.exec(body)?.[1] ?? '';
  expect(bar).toContain('Đóng');
  expect(bar).not.toMatch(/class="save"|copy/);
  const actions = /<p class="body">[^<]*<\/p>\s*<div class="actions">([\s\S]*?)<\/div>/.exec(body)?.[1] ?? '';
  expect(actions).toMatch(/Đọc bài gốc[\s\S]*class="save"[\s\S]*Chép link/);
});
