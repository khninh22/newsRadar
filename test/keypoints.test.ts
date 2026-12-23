import { beforeEach, expect, test } from 'vitest';
import { countUsage, LlmError, type LlmProvider } from '../src/ai.ts';
import { type Db, openDb } from '../src/db.ts';
import type { Http } from '../src/http.ts';
import { articleText, writeKeyPoints } from '../src/keypoints.ts';
import { addArticle } from '../src/stories.ts';
import { DAY, HOUR, MINUTE } from '../src/types.ts';
import { getDetail } from '../src/web/queries.ts';
import { item, NOW, ok, source } from './helpers.ts';

const PARAGRAPH = 'The vendor shipped version 2.4.1 and asked every customer to install it this week, because attackers already know the flaw.';
const PAGE = `<html><nav><p>${'Menu words that nobody wants to read here. '.repeat(3)}</p></nav><article>${`<p>${PARAGRAPH}</p>`.repeat(3)}
  <p>First ${PARAGRAPH}</p><p>Second ${PARAGRAPH}</p><p>Third ${PARAGRAPH}</p><p>Fourth ${PARAGRAPH}</p><p>Fifth ${PARAGRAPH}</p><p>Sixth ${PARAGRAPH}</p></article></html>`;
const POINTS = ['Hãng đã phát hành bản 2.4.1 để vá lỗi này.', 'Khách hàng được khuyên cài ngay trong tuần.', 'Kẻ tấn công đã biết về lỗ hổng.'];

let db: Db;
let now: number;
let asked: string[];
let prompts: string[];
let pages: Record<string, { status: number; body: string } | undefined>;
let reply: string;
let broken: LlmError | null;
beforeEach(() => {
  db = openDb(':memory:');
  now = NOW;
  asked = [];
  prompts = [];
  pages = {};
  reply = JSON.stringify({ points: POINTS });
  broken = null;
  spare = make('gemini');
});

const http: Http = async (url, options) => {
  expect(options?.publicOnly).toBe(true);
  asked.push(url);
  return pages[url] ?? ok(PAGE);
};
const make = (id: string): LlmProvider => ({
  id,
  maxRequests: 400,
  maxTokens: 800_000,
  complete: async (_system, user) => {
    prompts.push(`${id}:${user}`);
    if (broken) throw broken;
    return { text: reply, tokens: 3000 };
  },
});
const first = make('groq');
let spare: LlmProvider;
const run = () => writeKeyPoints({ db, http, providers: [first, spare], now: () => now });
function add(url = 'https://n.test/a', over: Record<string, unknown> = {}, name = 'Nguồn', trust: 1 | 2 | 3 = 2): number {
  const id = addArticle(db, source({ id: name, name, trust }), item({ title: `Tin ${url}`, url, publishedAt: now - HOUR }), now - HOUR, { silent: false }).storyId;
  const fields = { ai_status: 'done', importance: 4, ...over };
  db.prepare(`UPDATE stories SET ${Object.keys(fields).map((key) => `${key} = @${key}`).join(', ')} WHERE id = @id`).run({ ...fields, id });
  return id;
}
const shown = (id: number) => getDetail(db, id, 0)?.keyPoints;

test('an important story gets its points from the article, written by the spare service', async () => {
  const id = add();
  await run();
  expect(shown(id)).toEqual({ points: POINTS, source: 'Nguồn' });
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toMatch(/^gemini:/);
  expect(prompts[0]).toContain('First The vendor');
  expect(prompts[0]).not.toContain('Menu words');
  await run();
  expect(prompts).toHaveLength(1);
});

test('minor stories, deals, hidden and older ones get none', async () => {
  add('https://n.test/1', { importance: 3 });
  add('https://n.test/2', { category: 'deal' });
  add('https://n.test/3', { muted: 1 });
  add('https://n.test/4', { created_at: NOW - 3 * DAY });
  add('https://n.test/5', { ai_status: 'pending' });
  await run();
  expect(asked).toEqual([]);
});

test('a page that refuses or says too little costs no AI request, and the next source of the story is read', async () => {
  const id = add('https://n.test/a', {}, 'Báo A', 3);
  pages['https://n.test/a'] = { status: 403, body: PAGE };
  await run();
  expect(prompts).toEqual([]);
  expect(shown(id)).toBeNull();
  now += DAY / 2;
  await run();
  expect(asked).toEqual(['https://n.test/a']);

  const other = add('https://n.test/b', {}, 'Báo A', 3);
  db.prepare(
    `INSERT INTO articles (story_id, source_id, source_name, category, trust, url, link, title, excerpt, published_at, created_at)
     VALUES (?, 'b', 'Báo B', 'security', 1, 'https://m.test/b', 'https://m.test/b', 't', '', ?, ?)`,
  ).run(other, now, now);
  pages['https://n.test/b'] = ok('<p>Please sign in to read this article on our website today.</p>');
  await run();
  expect(shown(other)?.source).toBe('Báo B');
});

test('points with a version or CVE the article does not have are dropped', async () => {
  const id = add();
  reply = JSON.stringify({ points: [...POINTS, 'Bản 9.9.9 cũng bị ảnh hưởng.', 'Lỗi mang mã CVE-2026-99999.'] });
  await run();
  expect(shown(id)?.points).toEqual(POINTS);
});

test('an unreadable answer is asked again later, three times at most', async () => {
  const id = add();
  reply = 'no';
  for (let i = 0; i < 6; i++) {
    await run();
    now += 5 * HOUR;
  }
  expect(prompts).toHaveLength(3);
  expect(shown(id)).toBeNull();
});

test('a failing service is left alone for a while and the story keeps its turn', async () => {
  const id = add();
  broken = new LlmError('HTTP 503', 'provider');
  await run();
  await run();
  expect(prompts).toHaveLength(1);
  broken = null;
  now += 2 * MINUTE;
  await run();
  expect(shown(id)?.points).toEqual(POINTS);
});

test('half of the spare service is always left for translating, by tokens and by requests', async () => {
  add();
  countUsage(db, spare, 400_000, now);
  await run();
  expect(asked).toEqual([]);
  db.prepare('UPDATE ai_usage SET tokens = 0, requests = 200').run();
  await run();
  expect(asked).toEqual([]);
  db.prepare('UPDATE ai_usage SET requests = 199').run();
  await run();
  expect(prompts).toHaveLength(1);
});

test('at most 60 requests in 24 hours', async () => {
  for (let i = 0; i < 70; i++) add(`https://n.test/${i}`);
  for (let i = 0; i < 70; i++) {
    await run();
    now += MINUTE;
  }
  expect(prompts).toHaveLength(60);
});

test('a very long article is cut before it is sent', async () => {
  add();
  pages['https://n.test/a'] = ok(`<article>${Array.from({ length: 900 }, (_, i) => `<p>${i} ${PARAGRAPH}</p>`).join('')}</article>`);
  await run();
  expect(prompts[0]!.length).toBeLessThan(7000);
});

test('article text: scripts, menus and repeated lines are left out, entities are read', () => {
  const html = `<header><p>${PARAGRAPH}</p></header><main><p>Tom &amp; Jerry ${PARAGRAPH}</p><script>var a = "<p>${PARAGRAPH} evil</p>"</script>
    <!-- <p>${PARAGRAPH} hidden</p> --><p>Same line that is long enough to be kept once in the text.</p><p>Same line that is long enough to be kept once in the text.</p></main>`;
  expect(articleText(html)).toBe(`Tom & Jerry ${PARAGRAPH}\nSame line that is long enough to be kept once in the text.`);
});

test('hostile markup is read in a moment', () => {
  const start = performance.now();
  for (const part of ['<script', '<p', '<', '<!--', '<nav>', '<p>&', '<article>', '</p']) articleText(part.repeat(1_000_000 / part.length));
  expect(performance.now() - start).toBeLessThan(3000);
});
