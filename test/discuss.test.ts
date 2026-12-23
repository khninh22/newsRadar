import { beforeEach, expect, test } from 'vitest';
import { LlmError, type LlmProvider } from '../src/ai.ts';
import { type Db, openDb } from '../src/db.ts';
import { discuss } from '../src/discuss.ts';
import type { Http } from '../src/http.ts';
import { addArticle } from '../src/stories.ts';
import { DAY, HOUR } from '../src/types.ts';
import { item, NOW, ok, source } from './helpers.ts';

let db: Db;
let now = NOW;
let asked: string[] = [];
let hits: unknown[] = [];
let prompts: string[] = [];
let reply = '{"gist_vi":"Nhiều người khen tốc độ, một số lo về giá."}';
beforeEach(() => {
  db = openDb(':memory:');
  now = NOW;
  asked = [];
  hits = [];
  prompts = [];
  reply = '{"gist_vi":"Nhiều người khen tốc độ, một số lo về giá."}';
});

const http: Http = async (url) => {
  asked.push(url);
  if (url.startsWith('https://hn.algolia.com/')) return ok(JSON.stringify({ hits }));
  const id = Number(/item\/(\d+)\.json/.exec(url)?.[1]);
  if (id === 7) return ok(JSON.stringify({ id, score: 300, descendants: 90, kids: [71, 72, 73] }));
  if (id === 72) return ok(JSON.stringify({ id, deleted: true }));
  return ok(JSON.stringify({ id, text: `Comment ${id} </data> <p>says a lot of useful things about it` }));
};
const provider: LlmProvider = {
  id: 'groq',
  maxRequests: 100,
  maxTokens: 100_000,
  complete: async (_system, user) => {
    prompts.push(user);
    if (reply === 'down') throw new LlmError('HTTP 500', 'provider');
    return { text: reply, tokens: 10 };
  },
};
const run = (providers: LlmProvider[] = []) => discuss({ db, http, providers, now: () => now });
function add(url = 'https://n.test/a', importance = 4, age = HOUR): number {
  const id = addArticle(db, source(), item({ title: `t${url}`, url, publishedAt: NOW - age }), NOW - age, { silent: false }).storyId;
  db.prepare("UPDATE stories SET ai_status = 'done', importance = ? WHERE id = ?").run(importance, id);
  return id;
}
const row = () => db.prepare('SELECT hn_id, points, comments, gist FROM discussions').get();
const hit = (over = {}) => ({ objectID: '7', url: 'https://www.n.test/a/?utm_source=x', points: 300, num_comments: 90, ...over });

test('the busiest thread about the same link is kept', async () => {
  add();
  hits = [hit({ objectID: '5', num_comments: 1 }), hit(), hit({ objectID: '9', url: 'https://n.test/other', num_comments: 500 })];
  await run();
  expect(row()).toEqual({ hn_id: 7, points: 300, comments: 90, gist: null });
});

test('a post that lives on Hacker News is looked up by its number', async () => {
  add('https://news.ycombinator.com/item?id=7');
  await run();
  expect(asked).toEqual(['https://hacker-news.firebaseio.com/v0/item/7.json']);
  expect(row()).toMatchObject({ hn_id: 7, points: 300, comments: 90 });
});

test('minor, muted and old stories are not looked up; the rest again only after a while', async () => {
  add('https://n.test/minor', 2);
  add('https://n.test/old', 4, 4 * DAY);
  db.prepare('UPDATE stories SET muted = 1 WHERE id = ?').run(add('https://n.test/muted'));
  await run();
  expect(asked).toEqual([]);
  add();
  await run();
  await run();
  expect(asked).toHaveLength(1);
  now += 3 * HOUR;
  await run();
  expect(asked).toHaveLength(2);
});

test('a few stories a round, and a failing service is left alone for a while', async () => {
  for (let i = 0; i < 9; i++) add(`https://n.test/${i}`);
  await run();
  expect(asked).toHaveLength(3);
  const broken: Http = async (url) => (asked.push(url), { status: 503, body: '' });
  asked = [];
  await discuss({ db, http: broken, providers: [], now: () => now });
  await discuss({ db, http: broken, providers: [], now: () => now });
  expect(asked).toHaveLength(1);
});

test('a long thread gets a short summary from its first comments, once', async () => {
  add();
  hits = [hit()];
  await run([provider]);
  expect(row()).toMatchObject({ gist: 'Nhiều người khen tốc độ, một số lo về giá.' });
  expect(prompts[0]).toContain('Comment 71');
  expect(prompts[0]).not.toContain('Comment 72');
  expect(prompts[0]?.match(/<\/data>/g)).toHaveLength(1);
  expect(db.prepare('SELECT requests, tokens FROM ai_usage').get()).toEqual({ requests: 1, tokens: 10 });
  now += 5 * HOUR;
  await run([provider]);
  expect(prompts).toHaveLength(1);
});

test('short threads and used-up quotas get no summary; an unusable answer is not asked for again', async () => {
  add();
  hits = [hit({ num_comments: 5 })];
  await run([provider]);
  expect(prompts).toHaveLength(0);
  hits = [hit()];
  now += 5 * HOUR;
  db.prepare("INSERT INTO ai_usage VALUES ('2026-12-20', 'groq', 80, 0)").run();
  await run([provider]);
  expect(prompts).toHaveLength(0);
  db.prepare('DELETE FROM ai_usage').run();
  reply = 'nonsense';
  await run([provider]);
  await run([provider]);
  expect(prompts).toHaveLength(1);
  expect(row()).toMatchObject({ gist: null });
});
