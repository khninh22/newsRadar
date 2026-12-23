import { beforeEach, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb } from '../src/db.ts';
import { queueAlerts, score } from '../src/score.ts';
import { addArticle } from '../src/stories.ts';
import { type Category, DAY, HOUR, MINUTE } from '../src/types.ts';
import { item, NOW, source } from './helpers.ts';

const config = loadConfig('config.yaml');
let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

const queue = (now = NOW) => queueAlerts(db, config, now);

function add(id: string, category: Category, trust: 1 | 2 | 3, over: { silent?: boolean; publishedAt?: number } = {}): number {
  return addArticle(db, source({ id, name: id, category, trust }), item({ publishedAt: over.publishedAt ?? NOW }), NOW, { silent: over.silent ?? false }).storyId;
}
const set = (id: number, fields: Record<string, unknown>) => {
  const names = Object.keys(fields);
  db.prepare(`UPDATE stories SET ${names.map((n) => `${n} = @${n}`).join(', ')} WHERE id = @id`).run({ ...fields, id });
};
const done = (importance: number, more = {}) => ({ ai_status: 'done', importance, ...more });

test('score formula', () => {
  expect(score(4, 3, 0)).toBe(11);
  expect(score(3, 2, 5)).toBe(11);
});

test.each([
  ['security', 3, 4, 1],
  ['security', 2, 4, 0],
  ['tech', 2, 5, 1],
  ['tech', 3, 4, 0],
  ['deal', 1, 4, 1],
  ['deal', 2, 3, 0],
] as const)('%s, trust %i, importance %i → %i', (category, trust, importance, expected) => {
  set(add('a', category, trust), done(importance, { deal_type: category === 'deal' ? 'tech' : null }));
  expect(queue()).toBe(expected);
});

test('a queued story is not queued again', () => {
  const id = add('a', 'security', 3);
  set(id, done(5));
  expect(queue()).toBe(1);
  expect(queue()).toBe(0);
  expect(db.prepare('SELECT key, kind, story_id FROM notifications').all()).toEqual([{ key: `story:${id}`, kind: 'normal', story_id: id }]);
});

test.each([
  ['irrelevant', { category: 'irrelevant' }],
  ['not a tech deal', { deal_type: 'other' }],
  ['expired', { deal_type: 'tech', deal_expires_at: NOW - 1 }],
])('a top deal is not sent when %s', (_name, fields) => {
  set(add('a', 'deal', 3), done(5, fields));
  expect(queue()).toBe(0);
});

test('backfilled, old and already urgent stories are not sent', () => {
  set(add('a', 'security', 3, { silent: true }), done(5));
  expect(queue()).toBe(0);
  db = openDb(':memory:');
  set(add('a', 'security', 3, { publishedAt: NOW - DAY - 1 }), done(5));
  expect(queue()).toBe(0);
  db = openDb(':memory:');
  const id = add('a', 'security', 3);
  set(id, done(5));
  db.prepare("INSERT INTO notifications (key, kind, story_id, created_at) VALUES ('cve:X', 'urgent', ?, 0)").run(id);
  expect(queue()).toBe(0);
});

test('widely covered news is sent after 30 minutes without AI', () => {
  for (const id of ['a', 'b', 'c', 'd']) add(id, 'security', 2);
  expect(queue(NOW + 29 * MINUTE)).toBe(0);
  expect(queue(NOW + 31 * MINUTE)).toBe(1);
});

test('a story whose AI step failed uses the same fallback', () => {
  const id = add('a', 'security', 2);
  for (const other of ['b', 'c', 'd']) add(other, 'security', 2);
  set(id, { ai_status: 'failed' });
  expect(queue(NOW + HOUR)).toBe(1);
});

test('another source can lift a story over the threshold', () => {
  set(add('a', 'security', 2), done(4));
  expect(queue()).toBe(0);
  add('b', 'security', 2);
  expect(queue()).toBe(1);
});
