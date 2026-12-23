import { beforeEach, expect, test } from 'vitest';
// @ts-expect-error plain JavaScript, sent to Cloudflare as it is
import worker from '../cloudflare/pages/site/_worker.js';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb } from '../src/db.ts';
import { parseItems } from '../src/fetchers.ts';
import { addArticle } from '../src/stories.ts';
import { DAY, HOUR } from '../src/types.ts';
import { createApp } from '../src/web/server.ts';
import { item, NOW, source } from './helpers.ts';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});
const app = () => createApp({ db, sources: [], config: loadConfig('config.yaml'), now: () => NOW, address: 'https://web.test' });
const get = (path: string) => app().request(`http://localhost:4600${path}`);
const json = async (path: string) => (await get(path)).json() as Promise<any>;

function add(title: string, over: Record<string, unknown> = {}, from: string[] = ['Alpha'], age = HOUR): number {
  let id = 0;
  for (const name of from) id = addArticle(db, source({ id: name, name }), item({ title, url: `https://n.test/${encodeURIComponent(title)}`, publishedAt: NOW - age }), NOW, { silent: false }).storyId;
  const fields = { ai_status: 'done', importance: 3, title_vi: title, summary_vi: 'Tóm <tắt> & gọn.', ...over };
  db.prepare(`UPDATE stories SET ${Object.keys(fields).map((name) => `${name} = @${name}`).join(', ')} WHERE id = @id`).run({ ...fields, id });
  return id;
}
const talk = (id: number, points: number) => db.prepare('INSERT INTO discussions (story_id, hn_id, points, comments, checked_at) VALUES (?, 9, ?, 40, 0)').run(id, points);

test('hot news is what several sources tell or many vote for, most sources first, for three days', async () => {
  add('quiet');
  const two = add('two', {}, ['A', 'B']);
  const three = add('three', {}, ['A', 'B', 'C'], 50 * HOUR);
  add('past', {}, ['A', 'B'], 4 * DAY);
  const voted = add('voted');
  talk(voted, 250);
  expect((await json('/api/stories?view=hot')).stories.map((story: { id: number }) => story.id)).toEqual([three, two, voted]);
});

test('the feed is a valid RSS file, filtered like the list, with links to the web', async () => {
  const id = add('Lỗi <b> & "to"');
  add('AI thing', { category: 'ai' });
  const response = await get('/rss.xml?cat=security');
  expect(response.headers.get('content-type')).toContain('application/rss+xml');
  expect(response.headers.get('set-cookie')).toBeNull();
  const body = await response.text();
  expect(body).toContain('<title>Lỗi &lt;b&gt; &amp; &quot;to&quot;</title>');
  const items = await parseItems(source(), body);
  expect(items).toMatchObject([{ url: `https://web.test/s/${id}`, publishedAt: NOW - HOUR }]);
});

test('the API gives the list and one story, open to other sites, without anything about the reader', async () => {
  const id = add('Tin', {}, ['A', 'B']);
  talk(id, 12);
  const response = await get('/api/stories');
  expect(response.headers.get('access-control-allow-origin')).toBe('*');
  expect(await response.json()).toEqual({
    total: 1,
    page: 1,
    pages: 1,
    stories: [
      {
        id,
        title: 'Tin',
        summary: 'Tóm <tắt> & gọn.',
        category: 'security',
        importance: 3,
        published_at: new Date(NOW - HOUR).toISOString(),
        source: 'A',
        source_count: 2,
        link: 'https://n.test/Tin',
        url: `https://web.test/s/${id}`,
        exploited: false,
        discussion: { url: 'https://news.ycombinator.com/item?id=9', points: 12, comments: 40 },
        deal: null,
      },
    ],
  });
  expect(await json(`/api/stories/${id}`)).toMatchObject({ id, original_title: 'Tin', reason: null, cves: [], sources: [{ name: 'A' }, { name: 'B' }] });
  expect((await get('/api/stories/999')).status).toBe(404);
});

const rpc = async (body: unknown) => {
  const response = await app().request('http://localhost:4600/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

test('an MCP client can connect, list the tools and use them', async () => {
  const id = add('OpenSSL flaw');
  const hello = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } });
  expect(hello.body).toMatchObject({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'news-radar' } } });
  expect((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
  const { tools } = (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).body.result;
  expect(tools.map((tool: { name: string }) => tool.name)).toEqual(['search_news', 'get_story', 'get_highlights']);
  expect(tools[0].inputSchema.type).toBe('object');
  const call = async (name: string, args: unknown) => (await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } })).body.result;
  expect(JSON.parse((await call('search_news', { query: 'openssl' })).content[0].text).stories[0].id).toBe(id);
  expect(JSON.parse((await call('get_story', { id })).content[0].text).id).toBe(id);
  expect(JSON.parse((await call('get_highlights', {})).content[0].text)).toHaveProperty('top');
  expect(await call('get_story', { id: 999 })).toMatchObject({ isError: true });
  expect(await call('search_news', { category: 'sport' })).toMatchObject({ isError: true });
});

test('MCP mistakes are answered by the rules', async () => {
  expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'nope' })).body.error.code).toBe(-32601);
  expect((await rpc({ hello: 1 })).body.error.code).toBe(-32600);
  expect((await get('/mcp')).status).toBe(405);
  const broken = await app().request('http://localhost:4600/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  expect(((await broken.json()) as any).error.code).toBe(-32700);
});

test('feed readers and programs reach the outputs, crawlers still reach nothing else', async () => {
  const env = { TIN: { fetch: async () => new Response('radar') } };
  const as = async (path: string, agent: string) => (await worker.fetch(new Request(`https://web.test${path}`, { headers: { 'user-agent': agent } }), env)).status;
  for (const path of ['/rss.xml?cat=ai', '/api/stories', '/api/stories/5', '/mcp']) expect(await as(path, 'SomeBot/1 python-requests')).toBe(200);
  for (const path of ['/tin', '/rss.xml/x', '/apix']) expect(await as(path, 'SomeBot/1')).toBe(403);
  expect(await as('/tin', 'Mozilla/5.0')).toBe(200);
});
