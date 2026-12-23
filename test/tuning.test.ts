import { beforeEach, expect, test } from 'vitest';
import { runCycle } from '../src/cycle.ts';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb } from '../src/db.ts';
import { addWord, labelStories, removeWord } from '../src/keywords.ts';
import { queueAlerts } from '../src/score.ts';
import { addArticle } from '../src/stories.ts';
import { hasWord } from '../src/text.ts';
import { activeSources, changeTuning, readTuning, thresholdsOf } from '../src/tuning.ts';
import { HOUR, MINUTE } from '../src/types.ts';
import { item, NOW, source } from './helpers.ts';

const config = loadConfig('config.yaml');
let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

function add(title: string, over: Record<string, unknown> = {}, at = NOW): number {
  const id = addArticle(db, source(), item({ title, url: `https://n.test/${encodeURIComponent(title)}`, publishedAt: at }), at, { silent: false }).storyId;
  const fields = { ai_status: 'done', importance: 1, ...over };
  db.prepare(`UPDATE stories SET ${Object.keys(fields).map((name) => `${name} = @${name}`).join(', ')} WHERE id = @id`).run({ ...fields, id });
  return id;
}
const alerts = () => db.prepare('SELECT story_id FROM notifications ORDER BY story_id').pluck().all();

test.each([
  ['Lỗi trong WordPress 7', 'wordpress', true],
  ['Mặc váy đẹp', 'vá', false],
  ['Microsoft vá lỗi', 'vá', true],
  ['Vá lỗi'.normalize('NFD'), 'vá lỗi', true],
  ['Freeze', 'free', false],
  ['免费AI额度', 'ai', true],
])('%s holds %s: %s', (text, word, expected) => {
  expect(hasWord(text, word)).toBe(expected);
});

test('without any change the files decide', () => {
  const tuning = readTuning(db);
  expect(thresholdsOf(config, tuning)).toEqual(config.thresholds);
  expect(activeSources([source()], tuning)).toEqual([source()]);
  expect(tuning.briefing).toEqual({ on: true, hour: 7 });
});

test('changes survive, are checked, and only override what they name', () => {
  changeTuning(db, (now) => ({ ...now, thresholds: { ai: 13 }, off: ['src'] }));
  const tuning = readTuning(db);
  expect(thresholdsOf(config, tuning)).toEqual({ ...config.thresholds, ai: 13 });
  expect(activeSources([source(), source({ id: 'b' })], tuning).map((s) => s.id)).toEqual(['b']);
  expect(() => changeTuning(db, (now) => ({ ...now, briefing: { on: true, hour: 24 } }))).toThrow();
  expect(readTuning(db).briefing.hour).toBe(7);
});

test('a source added by the owner is only fetched from public addresses', () => {
  const { own: _own, ...plain } = source({ id: 'own_x' });
  changeTuning(db, (now) => ({ ...now, added: [plain] }));
  expect(activeSources([source()], readTuning(db)).map((s) => [s.id, s.own ?? false])).toEqual([['src', false], ['own_x', true]]);
});

test('a word is kept once, in one list at a time, and can be removed', () => {
  expect(addWord(db, 'watch', '  Claude   Code ', NOW)).toBeNull();
  expect(addWord(db, 'watch', 'claude code', NOW)).toMatch(/đã có/);
  expect(addWord(db, 'mute', 'x', NOW)).toMatch(/ngắn/);
  expect(addWord(db, 'mute', 'claude code', NOW)).toBeNull();
  expect(readTuning(db)).toMatchObject({ watch: [], mute: ['claude code'] });
  expect(removeWord(db, 'CLAUDE CODE')).toBe(true);
  expect(removeWord(db, 'CLAUDE CODE')).toBe(false);
});

test('a watched word alerts whatever the score, but not for news from before it was added', () => {
  add('Zig 1.0 rumours', {}, NOW - HOUR);
  addWord(db, 'watch', 'zig', NOW - MINUTE);
  const id = add('Zig compiler is out');
  add('Something else');
  labelStories(db, NOW);
  expect(queueAlerts(db, config, NOW)).toBe(1);
  expect(alerts()).toEqual([id]);
});

test('a muted word hides a story by its original or Vietnamese title, drops its alert, and gives it back later', () => {
  const muted = add('Bitcoin exchange hacked', { importance: 5 });
  const translated = add('Coin thing', { importance: 5, title_vi: 'Sàn tiền số bị tấn công' });
  const kept = add('Kernel flaw', { importance: 5 });
  db.prepare("INSERT INTO notifications (key, kind, story_id, created_at) VALUES ('cve:X', 'urgent', ?, 0)").run(muted);
  addWord(db, 'mute', 'bitcoin', NOW);
  addWord(db, 'mute', 'tiền số', NOW);
  expect(db.prepare('SELECT id FROM stories WHERE muted = 1 ORDER BY id').pluck().all()).toEqual([muted, translated]);
  expect(alerts()).toEqual([]);
  queueAlerts(db, config, NOW);
  expect(alerts()).toEqual([kept]);
  removeWord(db, 'bitcoin');
  expect(db.prepare('SELECT id FROM stories WHERE muted = 1').pluck().all()).toEqual([translated]);
});

test('the threshold of the owner is the one that counts', () => {
  add('Kernel flaw', { importance: 4 });
  changeTuning(db, (now) => ({ ...now, thresholds: { security: 10 } }));
  expect(queueAlerts(db, config, NOW)).toBe(1);
});

test('the cycle labels news before it is announced, and skips sources that are off', async () => {
  const asked: string[] = [];
  changeTuning(db, (now) => ({ ...now, off: ['off'] }));
  await runCycle({
    db,
    config,
    sources: [source(), source({ id: 'off', url: 'https://off.test/' })],
    providers: [],
    http: async (url) => (asked.push(url), { status: 500, body: '' }),
    messenger: { send: async () => 1, edit: async () => {} },
    now: () => NOW,
    log: () => {},
  });
  expect(asked).toEqual(['https://feed.test/rss']);
});
