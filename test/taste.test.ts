import { beforeEach, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb } from '../src/db.ts';
import { queueAlerts } from '../src/score.ts';
import { addArticle } from '../src/stories.ts';
import { learnTaste, tasteFor } from '../src/taste.ts';
import { changeTuning } from '../src/tuning.ts';
import type { Source } from '../src/types.ts';
import { item, NOW, source } from './helpers.ts';

const config = loadConfig('config.yaml');
let db: Db;
let count = 0;
beforeEach(() => {
  db = openDb(':memory:');
  count = 0;
});

function add(title_vi: string, from: Partial<Source> = {}, vote?: 'up' | 'down', importance = 4): number {
  count++;
  const id = addArticle(db, source({ trust: 3, ...from }), item({ title: `u${count} v${count} w${count}`, url: `https://n.test/${count}` }), NOW, { silent: false }).storyId;
  db.prepare("UPDATE stories SET ai_status = 'done', importance = ?, title_vi = ? WHERE id = ?").run(importance, title_vi, id);
  if (vote) {
    db.prepare('INSERT INTO feedback (story_id, vote, created_at) VALUES (?, ?, ?)').run(id, vote, NOW);
    db.prepare("INSERT INTO notifications (key, kind, story_id, created_at) VALUES (?, 'normal', ?, 0)").run(`story:${id}`, id);
  }
  return id;
}
const bad = { id: 'bad', name: 'Bad' };

test('two votes teach nothing, three against one source lower it by one, many by two', () => {
  add('tin một', bad, 'down');
  add('tin hai', bad, 'down');
  expect(tasteFor(learnTaste(db, NOW), 'Bad', 'tin mới')).toBe(0);
  add('tin ba', bad, 'down');
  expect(tasteFor(learnTaste(db, NOW), 'Bad', 'tin mới')).toBe(-1);
  for (let i = 0; i < 7; i++) add('tin nữa', bad, 'down');
  expect(tasteFor(learnTaste(db, NOW), 'Bad', 'tin mới')).toBe(-2);
  expect(tasteFor(learnTaste(db, NOW), 'Khác', 'tin mới')).toBe(0);
});

test('mixed votes cancel out', () => {
  for (const vote of ['up', 'down', 'up', 'down'] as const) add('tin', bad, vote);
  expect(tasteFor(learnTaste(db, NOW), 'Bad', 'tin mới')).toBe(0);
});

test('names in headlines are learned across sources', () => {
  for (const id of ['a', 'b', 'c']) add('Bản mới của WordPress', { id, name: id }, 'up');
  expect(tasteFor(learnTaste(db, NOW), 'z', 'Lỗi trong WordPress')).toBe(1);
});

test('dislike keeps a middling story quiet, never one rated 5, and can be switched off or forgotten', () => {
  for (let i = 0; i < 3; i++) add('tin', bad, 'down');
  add('tin vừa', bad);
  expect(queueAlerts(db, config, NOW)).toBe(0);
  add('tin lớn', bad, undefined, 5);
  expect(queueAlerts(db, config, NOW)).toBe(1);
  changeTuning(db, (now) => ({ ...now, learn: { on: true, since: NOW + 1 } }));
  expect(queueAlerts(db, config, NOW)).toBe(1);
  add('tin vừa nữa', bad);
  changeTuning(db, (now) => ({ ...now, learn: { on: false, since: 0 } }));
  expect(queueAlerts(db, config, NOW)).toBe(1);
});
