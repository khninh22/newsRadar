import { beforeEach, expect, test } from 'vitest';
import { briefing, queueBriefing } from '../src/briefing.ts';
import { type Db, openDb } from '../src/db.ts';
import { deliver } from '../src/notify.ts';
import { addArticle } from '../src/stories.ts';
import { changeTuning } from '../src/tuning.ts';
import { DAY, HOUR, MINUTE } from '../src/types.ts';
import { item, source } from './helpers.ts';

/** 7:00 in Vietnam on 21/12/2026. */
const SEVEN = Date.UTC(2026, 11, 21, 0);
let db: Db;
let count = 0;
beforeEach(() => {
  db = openDb(':memory:');
  count = 0;
});

function add(title: string, over: Record<string, unknown> = {}, at = SEVEN - HOUR): number {
  count++;
  const id = addArticle(db, source(), item({ title: `a${count} b${count} c${count}`, url: `https://n.test/${count}`, publishedAt: at }), at, { silent: false }).storyId;
  const fields = { ai_status: 'done', importance: 4, title_vi: title, ...over };
  db.prepare(`UPDATE stories SET ${Object.keys(fields).map((name) => `${name} = @${name}`).join(', ')} WHERE id = @id`).run({ ...fields, id });
  return id;
}
const queued = () => db.prepare("SELECT key, text FROM notifications WHERE kind = 'brief'").all() as { key: string; text: string }[];

test('the briefing holds the best of 24 hours and the deals about to end, with links into the web', () => {
  const id = add('Lỗi <script> nặng', { importance: 5 });
  add('Tin nhỏ', { importance: 2 });
  add('Hôm kia', {}, SEVEN - 2 * DAY);
  add('Giảm 50%', { category: 'deal', deal_type: 'tech', importance: 3, deal_value: '50%', deal_expires_at: SEVEN + DAY });
  const text = briefing(db, SEVEN, 'https://web.test') ?? '';
  expect(text).toContain('21/12/2026');
  expect(text).toContain(`<a href="https://web.test/s/${id}">Lỗi &lt;script&gt; nặng</a>`);
  expect(text).toContain('Giảm 50%');
  expect(text).not.toContain('Tin nhỏ');
  expect(text).not.toContain('Hôm kia');
});

test('without a web address the links lead to the articles', () => {
  add('Tin lớn');
  expect(briefing(db, SEVEN, null)).toContain('href="https://n.test/1"');
});

test('at most 8 stories, and it always fits one message', () => {
  for (let i = 0; i < 12; i++) add(`${'Tiêu đề & rất dài '.repeat(20)}${i}`);
  const text = briefing(db, SEVEN, 'https://web.test') ?? '';
  expect(text.match(/<a /g)).toHaveLength(8);
  expect(text.length).toBeLessThanOrEqual(4096);
});

test('it goes out once a day, at the chosen hour, also a little late, never long after', () => {
  add('Tin lớn');
  queueBriefing(db, SEVEN - MINUTE, null);
  expect(queued()).toEqual([]);
  queueBriefing(db, SEVEN + 4 * HOUR, null);
  expect(queued()).toEqual([]);
  queueBriefing(db, SEVEN + 90 * MINUTE, null);
  queueBriefing(db, SEVEN + 91 * MINUTE, null);
  expect(queued().map((row) => row.key)).toEqual(['brief:2026-12-21']);
});

test('nothing to say means no message, and it can be moved or switched off', () => {
  queueBriefing(db, SEVEN, null);
  expect(queued()).toEqual([]);
  add('Tin lớn');
  changeTuning(db, (now) => ({ ...now, briefing: { on: false, hour: 7 } }));
  queueBriefing(db, SEVEN, null);
  expect(queued()).toEqual([]);
  changeTuning(db, (now) => ({ ...now, briefing: { on: true, hour: 8 } }));
  queueBriefing(db, SEVEN, null);
  expect(queued()).toEqual([]);
  queueBriefing(db, SEVEN + HOUR, null);
  expect(queued()).toHaveLength(1);
});

test('it is sent with its links intact', async () => {
  add('Tin lớn');
  queueBriefing(db, SEVEN, 'https://web.test');
  const sent: string[] = [];
  await deliver({ db, messenger: { send: async (html) => sent.push(html), edit: async () => {} }, now: () => SEVEN });
  expect(sent[0]).toContain('<a href="https://web.test/s/1">Tin lớn</a>');
});
