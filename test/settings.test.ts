import { Bot } from 'grammy';
import { beforeEach, expect, test } from 'vitest';
import { addOwnerCommands, onlyChat } from '../src/commands.ts';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb, prune } from '../src/db.ts';
import type { Http } from '../src/http.ts';
import { newLink } from '../src/owner.ts';
import { withReddit } from '../src/reddit.ts';
import { addArticle } from '../src/stories.ts';
import { readTuning } from '../src/tuning.ts';
import { DAY, MINUTE } from '../src/types.ts';
import type { PageData } from '../src/web/page.ts';
import { createApp } from '../src/web/server.ts';
import { item, NOW, ok, rss, source } from './helpers.ts';

let db: Db;
let now = NOW;
let fetched: { url: string; publicOnly?: boolean }[] = [];
beforeEach(() => {
  db = openDb(':memory:');
  now = NOW;
  fetched = [];
});
const http: Http = async (url, options) => {
  fetched.push({ url, publicOnly: options?.publicOnly });
  if (url.includes('dead')) throw new Error('fetch failed');
  return ok(url.includes('page') ? '<html>hello</html>' : rss([{ title: 'A', link: 'https://n.test/a' }]));
};
const config = loadConfig('config.yaml');
const app = () => createApp({ db, sources: [source()], config, now: () => now, http });
const ORIGIN = 'http://localhost:4600';
const get = async (path: string, cookie = '') => (await (await app().request(ORIGIN + path, { headers: { accept: 'application/json', cookie } })).json()) as PageData;
const post = (path: string, form: Record<string, string>, cookie = '', origin = ORIGIN) =>
  app().request(ORIGIN + path, { method: 'POST', body: new URLSearchParams(form), headers: { origin, cookie } });

async function signIn(): Promise<string> {
  const response = await post('/vao', { ma: newLink(db, now) });
  expect(response.status).toBe(303);
  return /owner=[^;]+/.exec(response.headers.get('set-cookie') ?? '')?.[0] ?? '';
}
const change = async (cookie: string, form: Record<string, string>) => {
  const response = await post('/cai-dat', form, cookie);
  return { status: response.status, text: await response.text() };
};

test('visitors see no settings and cannot change any', async () => {
  const page = await get('/cai-dat');
  expect(page).toMatchObject({ page: 'settings', owner: false, settings: null });
  expect((await change('', { action: 'mute', word: 'crypto' })).status).toBe(403);
  expect((await change(`owner=${'a'.repeat(43)}`, { action: 'mute', word: 'crypto' })).status).toBe(403);
  expect(readTuning(db).mute).toEqual([]);
});

test('a link from the bot signs in once, within ten minutes, and only the newest works', async () => {
  const old = newLink(db, now);
  const link = newLink(db, now);
  expect((await post('/vao', { ma: old })).status).toBe(422);
  expect((await post('/vao', { ma: link })).status).toBe(303);
  expect((await post('/vao', { ma: link })).status).toBe(422);
  const late = newLink(db, now);
  now += 11 * MINUTE;
  expect((await post('/vao', { ma: late })).status).toBe(422);
  expect((await post('/vao', { ma: 'x' })).status).toBe(422);
});

test('the session is kept from scripts, stored only as a hash, ends after 30 days and on signing out', async () => {
  const response = await post('/vao', { ma: newLink(db, now) });
  const header = response.headers.get('set-cookie') ?? '';
  expect(header).toMatch(/HttpOnly/i);
  expect(header).toMatch(/SameSite=Lax/i);
  const cookie = /owner=[^;]+/.exec(header)?.[0] ?? '';
  expect(JSON.stringify(db.prepare('SELECT * FROM owner_keys').all())).not.toContain(cookie.slice('owner='.length));
  expect((await get('/tin', cookie)).owner).toBe(true);
  now += 31 * DAY;
  expect((await get('/tin', cookie)).owner).toBe(false);
  prune(db, now, 90);
  expect(db.prepare('SELECT count(*) FROM owner_keys').pluck().get()).toBe(0);
  const again = await signIn();
  await post('/ra', {}, again);
  expect((await get('/tin', again)).owner).toBe(false);
});

test('another site cannot change settings with the owner’s cookie', async () => {
  const cookie = await signIn();
  expect((await post('/cai-dat', { action: 'mute', word: 'crypto' }, cookie, 'https://evil.test')).status).toBe(403);
});

test('words, briefing, votes and thresholds are changed from the page', async () => {
  const cookie = await signIn();
  await change(cookie, { action: 'watch', word: 'zig' });
  await change(cookie, { action: 'mute', word: 'crypto' });
  await change(cookie, { action: 'briefing', on: '1', hour: '6' });
  await change(cookie, { action: 'learn', on: '0' });
  await change(cookie, { action: 'thresholds', security: '11', ai: '13', tech: '12', deal: '9' });
  const page = await get('/cai-dat', cookie);
  expect(page.page === 'settings' && page.settings).toMatchObject({
    watch: ['zig'],
    mute: ['crypto'],
    briefing: { on: true, hour: 6 },
    learn: false,
    thresholds: { ...config.thresholds, ai: 13 },
    defaults: config.thresholds,
  });
  // Only what differs is kept, so a later change of the file still counts.
  expect(readTuning(db).thresholds).toEqual({ ai: 13 });
  await change(cookie, { action: 'unword', word: 'zig' });
  expect(readTuning(db).watch).toEqual([]);
});

test.each([
  [{ action: 'watch', word: 'a' }, /quá ngắn/],
  [{ action: 'briefing', on: '1', hour: '24' }, /Giờ/],
  [{ action: 'thresholds', security: '0', ai: '1', tech: '1', deal: '1' }, /Ngưỡng/],
  [{ action: 'source', id: 'nope', on: '0' }, /Không có nguồn/],
  [{ action: 'whatever' }, /Không hiểu/],
])('a wrong change %j is explained and changes nothing', async (form, reason) => {
  const cookie = await signIn();
  const before = readTuning(db);
  const { status, text } = await change(cookie, form as unknown as Record<string, string>);
  expect(status).toBe(422);
  expect(text).toMatch(reason);
  expect(readTuning(db)).toEqual(before);
});

test('a source is switched off and on', async () => {
  const cookie = await signIn();
  await change(cookie, { action: 'source', id: 'src', on: '0' });
  const page = await get('/cai-dat', cookie);
  expect(page.page === 'settings' && page.settings?.sources).toMatchObject([{ id: 'src', on: false, own: false }]);
  const status = await get('/status');
  expect(status.page === 'status' && status.status.sources).toEqual([]);
  await change(cookie, { action: 'source', id: 'src', on: '1' });
  expect(readTuning(db).off).toEqual([]);
});

test('a new source is read once before it is kept, from public addresses only, and can be removed', async () => {
  const cookie = await signIn();
  const add = (url: string) => change(cookie, { action: 'add', name: 'Mới', url, category: 'ai', trust: '2' });
  expect((await add('https://new.test/feed')).status).toBe(303);
  expect(fetched).toEqual([{ url: 'https://new.test/feed', publicOnly: true }]);
  expect((await add('https://new.test/feed')).text).toMatch(/đã có/);
  expect((await add('https://dead.test/feed')).text).toMatch(/không mở được/i);
  expect((await add('https://page.test/')).text).toMatch(/không phải/i);
  expect((await add('ftp://x.test/')).status).toBe(422);
  await add('https://t.me/s/kenh_nao');
  const [first] = readTuning(db).added;
  expect(first).toMatchObject({ name: 'Mới', type: 'rss', url: 'https://new.test/feed', category: 'ai', trust: 2, interval_minutes: 15 });
  await change(cookie, { action: 'remove', id: first?.id ?? '' });
  expect(readTuning(db).added.map((s) => s.url)).not.toContain('https://new.test/feed');
});

test('the bot lists, adds and removes words, sends the briefing and a sign-in link', async () => {
  const bot = new Bot('1:x', { botInfo: { id: 1, is_bot: true, first_name: 'Radar', username: 'radar_bot' } as never });
  const sent: string[] = [];
  bot.api.config.use(async (_next, _method, payload) => {
    sent.push((payload as { text: string }).text);
    return { ok: true, result: {} } as never;
  });
  onlyChat(bot, '77');
  addOwnerCommands(bot, { db, now: () => now, address: 'https://web.test', links: 'https://web.test' });
  const say = async (text: string, chat = 77) => {
    sent.length = 0;
    const length = text.split(' ')[0]?.length ?? 0;
    await bot.handleUpdate({ update_id: 1, message: { message_id: 1, date: 0, chat: { id: chat, type: 'private', first_name: 'x' }, text, entities: [{ type: 'bot_command', offset: 0, length }] } } as never);
    return sent.join('\n');
  };
  expect(await say('/theodoi claude code')).toContain('claude code');
  expect(await say('/chan crypto')).toContain('crypto');
  expect(await say('/chan')).toContain('/chan');
  expect(await say('/tukhoa')).toMatch(/claude code[\s\S]*crypto/);
  expect(await say('/bo crypto')).toContain('crypto');
  expect(readTuning(db)).toMatchObject({ watch: [{ word: 'claude code' }], mute: [] });
  expect(await say('/sothich')).toContain('Chưa');
  expect(await say('/bantin')).toContain('Chưa có tin');
  const id = addArticle(db, source(), item(), now, { silent: false }).storyId;
  db.prepare("UPDATE stories SET ai_status = 'done', importance = 5, title_vi = 'Tin lớn' WHERE id = ?").run(id);
  expect(await say('/bantin')).toContain('Tin lớn');
  const code = /https:\/\/web\.test\/cai-dat#ma=([\w-]+)/.exec(await say('/caidat'))?.[1] ?? '';
  expect((await post('/vao', { ma: code })).status).toBe(303);
  expect(await say('/caidat', 99)).toBe('');
});

test('a subreddit is added through the official API, and without a key the owner is told so', async () => {
  const cookie = await signIn();
  const form = { action: 'add', name: 'Self-hosted', url: 'https://www.reddit.com/r/selfhosted/', category: 'tech', trust: '1' };
  const listing: Http = async (url) => (url.includes('access_token') ? ok('{"access_token":"t","expires_in":3600}') : ok('{"data":{"children":[]}}'));
  const add = (key: { id: string; secret: string } | null) =>
    createApp({ db, sources: [source()], config, now: () => now, http: withReddit(listing, key, () => now) }).request(`${ORIGIN}/cai-dat`, { method: 'POST', body: new URLSearchParams(form), headers: { origin: ORIGIN, cookie } });
  const refused = await add(null);
  expect(refused.status).toBe(422);
  expect(await refused.text()).toContain('Chưa có khóa Reddit');
  expect((await add({ id: 'i', secret: 's' })).status).toBeLessThan(400);
  expect(readTuning(db).added[0]).toMatchObject({ type: 'reddit', url: 'https://oauth.reddit.com/r/selfhosted/top?t=day&limit=50&raw_json=1' });
  const page = await get('/cai-dat', cookie);
  expect(page.page === 'settings' && page.settings?.sources.at(-1)?.address).toBe('reddit.com/r/selfhosted');
});
