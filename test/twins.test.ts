import { beforeEach, expect, test } from 'vitest';
import { type Db, openDb } from '../src/db.ts';
import { addArticle } from '../src/stories.ts';
import { mergeAllTwins, mergeTwin, sameNews } from '../src/twins.ts';
import { DAY, HOUR } from '../src/types.ts';
import { item, NOW, source } from './helpers.ts';

// Pairs of Vietnamese titles as the radar really wrote them in December 2026.
test.each([
  ['Anthropic ra mắt Claude Opus 5.6 và Sonnet 5.6', 'Anthropic ra mắt Claude Opus 5.6 và Claude Sonnet 5.6'],
  ['Claude 5.6 Sonnet và Opus ra mắt', 'Anthropic ra mắt Claude Opus 5.6 và Sonnet 5.6'],
  ['Anthropic ra mắt Claude Opus 5.6 và Sonnet 5.6', 'Anthropic ra mắt Claude Opus 5.6 và Sonnet 5.6 kèm hạn chế nghiên cứu AI'],
  ['OpenAI ra mắt mô hình bảo mật GPT-6.2 Cyber', 'OpenAI ra mắt dòng mô hình bảo mật GPT-6.2 Cyber'],
  ['Ivanti tạm ngưng dịch vụ ITSM cloud do cuộc tấn công AI', 'Ivanti tạm dừng dịch vụ ITSM Cloud do cuộc tấn công bằng AI'],
  ['Tin tấn công mạng vào 2 công ty năng lượng Ba Lan gây gián đoạn', 'Các công ty năng lượng Ba Lan bị tấn công mạng gây gián đoạn bán hàng'],
  ['Hai lỗ hổng nâng quyền trong plugin sao lưu Acronis cPanel bị khai thác', 'Hai lỗ hổng Acronis Backup trong plugin cPanel được khai thác để leo quyền'],
  ['Anthropic Crypto-Notes mở kênh đóng góp trên GitHub', 'Anthropic mở dự án Crypto-Notes trên GitHub'],
  ['Worm NemesIIS tự lan truyền và tấn công các máy chủ IIS chưa vá', 'Worm NemesIIS tự lan truyền, tấn công các server có lỗ hổng .NET'],
])('the same news told twice: %s', (one, other) => {
  expect(sameNews(one, other, false)).toBe(true);
});

test.each([
  ['Voya Financial công bố vụ rò rỉ dữ liệu ảnh hưởng hàng nghìn người', 'Eurostar công bố vụ rò rỉ dữ liệu khách hàng'],
  ['Rò rỉ dữ liệu Quest Diagnostics ảnh hưởng 2,45 triệu người', 'Rò rỉ dữ liệu Guitar Center ảnh hưởng tới gần 4,4 triệu người'],
  ['SonicWall cảnh báo lỗ hổng SMA1000 nghiêm trọng đang bị khai thác', 'Drupal cảnh báo lỗ hổng JSON:API đang bị khai thác'],
  ['datasette-open-data-search 0.1a0 ra mắt', 'datasette-unsafe-root-for-all 0.1a0 ra mắt'],
  ['Cách phòng thủ trước các cuộc tấn công AI ARTEX', 'Bài học từ mặt trận: Phòng thủ trước các cuộc tấn công mạng dựa trên AI'],
  ['OpenAI ra mắt tính năng "Your Year with ChatGPT"', 'OpenAI ra mắt Intelligent UI cho ChatGPT'],
  ['Đánh giá tiến bộ AI nhúng trong thí nghiệm khoa học tự động', 'RealQ-Bench: Đánh giá AI trong phòng thí nghiệm lượng tử tự động'],
  ['Lỗ hổng bypass xác thực FortiWeb của Fortinet đang bị khai thác', 'Lỗ hổng bypass xác thực VMware vCenter bị khai thác để đánh cắp token SSO'],
  ['Anthropic ra mắt Claude Opus 5.6', 'Anthropic ra mắt Claude Opus 5.5'],
])('different news in similar words: %s', (one, other) => {
  expect(sameNews(one, other, false)).toBe(false);
});

let db: Db;
let serial: number;
beforeEach(() => {
  db = openDb(':memory:');
  serial = 0;
});

/** A story the AI has already answered. */
function story(title: string, over: { at?: number; category?: string; importance?: number } = {}): number {
  const n = ++serial;
  const { at = NOW, category = 'ai', importance = 3 } = over;
  const { storyId } = addArticle(db, source({ id: `s${n}`, name: `S${n}`, category: 'ai' }), item({ url: `https://n.test/${n}`, title: `zeta${n} omega${n} kappa${n}`, publishedAt: at }), at, { silent: false });
  db.prepare("UPDATE stories SET ai_status = 'done', title_vi = ?, category = ?, importance = ? WHERE id = ?").run(title, category, importance, storyId);
  return storyId;
}
const ids = () => db.prepare('SELECT id FROM stories ORDER BY id').pluck().all();
const LAUNCH = 'Anthropic ra mắt Claude Opus 5.6 và Sonnet 5.6';

test('a second telling joins the first story, which keeps the higher rating', () => {
  const first = story(LAUNCH, { importance: 4, category: 'tech' });
  const second = story(LAUNCH, { importance: 5, at: NOW + HOUR });
  expect(mergeTwin(db, second)).toBe(first);
  expect(ids()).toEqual([first]);
  expect(db.prepare('SELECT count(*) FROM articles WHERE story_id = ?').pluck().get(first)).toBe(2);
  expect(db.prepare('SELECT importance FROM stories WHERE id = ?').pluck().get(first)).toBe(5);
});

test('tellings more than two days apart stay two stories', () => {
  story(LAUNCH, { at: NOW - 3 * DAY });
  const late = story(LAUNCH);
  expect(mergeTwin(db, late)).toBeNull();
  expect(ids()).toHaveLength(2);
});

test('a deal never joins news, and hidden stories are left alone', () => {
  story(LAUNCH, { category: 'deal' });
  story(LAUNCH, { category: 'irrelevant' });
  const news = story(LAUNCH);
  expect(mergeTwin(db, news)).toBeNull();
});

test('the story that was announced is the one that stays, with marks and votes of both', () => {
  const first = story(LAUNCH);
  const announced = story(LAUNCH, { at: NOW + HOUR });
  db.prepare("INSERT INTO notifications (key, kind, story_id, status, created_at) VALUES ('story:x', 'normal', ?, 'sent', 0)").run(announced);
  db.prepare("INSERT INTO notifications (key, kind, story_id, created_at) VALUES ('story:y', 'normal', ?, 0)").run(first);
  db.prepare("INSERT INTO visitors (hash, seen_at) VALUES ('h', 0)").run();
  db.prepare('INSERT INTO marks (visitor_id, story_id, saved_at) VALUES (1, ?, 5)').run(first);
  db.prepare('INSERT INTO marks (visitor_id, story_id, read_at) VALUES (1, ?, 7)').run(announced);
  db.prepare("INSERT INTO feedback (story_id, vote, created_at) VALUES (?, 'up', 0)").run(first);
  expect(mergeTwin(db, announced)).toBe(announced);
  expect(ids()).toEqual([announced]);
  expect(db.prepare('SELECT read_at, saved_at FROM marks WHERE story_id = ?').get(announced)).toEqual({ read_at: 7, saved_at: 5 });
  expect(db.prepare('SELECT vote FROM feedback WHERE story_id = ?').pluck().get(announced)).toBe('up');
  // The waiting alert of the other telling would have announced the same news twice.
  expect(db.prepare('SELECT key FROM notifications').pluck().all()).toEqual(['story:x']);
});

test('search finds the story by the words of every telling', () => {
  const first = story(LAUNCH);
  const second = story(LAUNCH, { at: NOW + HOUR });
  mergeTwin(db, second);
  expect(db.prepare("SELECT rowid FROM story_search WHERE story_search MATCH 'zeta2'").pluck().all()).toEqual([first]);
});

test('old doubles are joined once, and a second pass finds nothing', () => {
  story(LAUNCH);
  story(LAUNCH, { at: NOW + HOUR });
  story('Claude 5.6 Sonnet và Opus ra mắt', { at: NOW + 2 * HOUR });
  story('Ivanti tạm ngưng dịch vụ ITSM cloud do cuộc tấn công AI');
  expect(mergeAllTwins(db)).toBe(2);
  expect(ids()).toHaveLength(2);
  expect(mergeAllTwins(db)).toBe(0);
});
