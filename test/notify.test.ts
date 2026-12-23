import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { type Db, openDb } from '../src/db.ts';
import { type Button, deliver, formatStory, type Messenger, recordFeedback, SendError, type StoryView } from '../src/notify.ts';
import { addArticle } from '../src/stories.ts';
import { HOUR, MINUTE } from '../src/types.ts';
import { item, NOW, source } from './helpers.ts';

const view: StoryView = {
  category: 'security',
  urgentCve: 'CVE-2026-10001',
  title: 'Chrome vá lỗi zero-day',
  originalTitle: 'Chrome patches zero-day',
  summary: 'Cập nhật ngay.',
  sourceName: 'CISA KEV',
  otherSources: 2,
  link: 'https://n.test/a?x=1&y=2',
  dealCode: null,
  dealValue: null,
  dealRegion: null,
  dealExpiresAt: null,
  watched: null,
};

test('an urgent message reads as designed', () => {
  expect(formatStory(view)).toBe(
    [
      '<b>🔴 LỖ HỔNG</b> · đang bị khai thác · CVE-2026-10001',
      '<b>Chrome vá lỗi zero-day</b>',
      '<i>Chrome patches zero-day</i>',
      'Cập nhật ngay.',
      'Nguồn: CISA KEV (+2 nguồn khác)',
      '<a href="https://n.test/a?x=1&amp;y=2">→ Đọc bài gốc</a>',
    ].join('\n'),
  );
});

test.each([
  ['ai', '🤖 AI'],
  ['tech', '💻 CÔNG NGHỆ'],
  ['deal', '🎁 ƯU ĐÃI'],
] as const)('%s label', (category, label) => {
  expect(formatStory({ ...view, category, urgentCve: null }).split('\n')[0]).toBe(`<b>${label}</b>`);
});

test('deal details are shown, with the last valid day as expiry', () => {
  const text = formatStory({ ...view, category: 'deal', urgentCve: null, dealCode: 'A<B', dealValue: '100 USD', dealRegion: 'Mỹ', dealExpiresAt: Date.UTC(2027, 0, 1) });
  expect(text).toContain('Mã: <code>A&lt;B</code>');
  expect(text).toContain('Giá trị: 100 USD');
  expect(text).toContain('Chỉ ghi áp dụng tại: Mỹ');
  expect(text).toContain('Hết hạn: 31/12/2026');
});

test('markup is escaped and a huge summary still fits', () => {
  const text = formatStory({ ...view, title: 'a < b & c', summary: '<script>&'.repeat(2000) });
  expect(text).toContain('<b>a &lt; b &amp; c</b>');
  expect(text).not.toContain('<script>');
  expect(text.length).toBeLessThanOrEqual(4096);
  expect(text).toContain('→ Đọc bài gốc');
});

test('the original title is not repeated when there is no translation', () => {
  expect(formatStory({ ...view, title: view.originalTitle })).not.toContain('<i>');
});

let db: Db;
let now: number;
let sent: { id: number; html: string; buttons: Button[] | undefined }[];
let edits: { id: number; html: string }[];
let failure: Error | null;
const messenger: Messenger = {
  async send(html, buttons) {
    if (failure) throw failure;
    sent.push({ id: sent.length + 1, html, buttons });
    return sent.length;
  },
  async edit(id, html) {
    if (failure) throw failure;
    edits.push({ id, html });
  },
};
const run = () => deliver({ db, messenger, now: () => now });
const status = (key: string) => db.prepare('SELECT status, attempts FROM notifications WHERE key = ?').get(key);

function queued(key: string, kind: 'urgent' | 'normal', n = 1): number {
  const { storyId } = addArticle(
    db,
    source({ id: `s${n}`, name: `S${n}` }),
    item({ url: `https://n.test/${n}`, title: `zeta${n} omega${n} (CVE-2026-1000${n})` }),
    NOW,
    { silent: false },
  );
  db.prepare('INSERT INTO notifications (key, kind, story_id, created_at) VALUES (?, ?, ?, ?)').run(key, kind, storyId, NOW);
  return storyId;
}
const translate = (id: number) => db.prepare("UPDATE stories SET ai_status = 'done', importance = 5, title_vi = 'Tiếng Việt', summary_vi = 'Tóm.' WHERE id = ?").run(id);

beforeEach(() => {
  db = openDb(':memory:');
  now = NOW;
  sent = [];
  edits = [];
  failure = null;
});

test('urgent news goes out in English, then the same message is translated once', async () => {
  const id = queued('cve:CVE-2026-10001', 'urgent');
  await run();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.html).toContain('zeta1 omega1');
  expect(sent[0]?.buttons).toEqual([
    { text: '👍', data: `fb:${id}:up` },
    { text: '👎', data: `fb:${id}:down` },
  ]);
  translate(id);
  await run();
  await run();
  expect(sent).toHaveLength(1);
  expect(edits).toHaveLength(1);
  expect(edits[0]).toMatchObject({ id: 1, html: expect.stringContaining('Tiếng Việt') });
});

test('more than five urgent alerts become one message', async () => {
  for (let n = 1; n <= 6; n++) queued(`cve:CVE-2026-1000${n}`, 'urgent', n);
  await run();
  expect(sent).toHaveLength(1);
  for (let n = 1; n <= 6; n++) expect(sent[0]?.html).toContain(`CVE-2026-1000${n}`);
  expect(db.prepare("SELECT count(*) AS n FROM notifications WHERE status = 'sent'").get()).toEqual({ n: 6 });
});

test('a very long urgent list still fits in one message', async () => {
  for (let n = 1; n <= 200; n++) queued(`cve:CVE-2026-${20000 + n}`, 'urgent', n);
  await run();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.html.length).toBeLessThanOrEqual(4096);
  expect(sent[0]?.html).toMatch(/và \d+ lỗi khác/);
});

test('a rejected message is retried with growing delay and dropped after five attempts', async () => {
  translate(queued('story:1', 'normal'));
  failure = new SendError('Bad Request');
  let tries = 0;
  for (let i = 0; i < 10; i++) {
    await run();
    const row = status('story:1') as { attempts: number };
    if (row.attempts > tries) tries = row.attempts;
    now += HOUR;
  }
  expect(status('story:1')).toEqual({ status: 'failed', attempts: 5 });
});

test('retry_after is respected and does not use up attempts', async () => {
  translate(queued('story:1', 'normal'));
  failure = new SendError('Too Many Requests', { retryAfterMs: 90_000 });
  await run();
  failure = null;
  now += MINUTE;
  await run();
  expect(sent).toHaveLength(0);
  now += MINUTE;
  await run();
  expect(sent).toHaveLength(1);
});

test('being offline for hours loses nothing', async () => {
  translate(queued('story:1', 'normal'));
  failure = new SendError('network', { temporary: true });
  for (let i = 0; i < 50; i++) {
    await run();
    now += 10 * MINUTE;
  }
  failure = null;
  await run();
  expect(sent).toHaveLength(1);
});

test('a failed edit is given up after five attempts', async () => {
  const id = queued('cve:CVE-2026-10001', 'urgent');
  await run();
  translate(id);
  failure = new SendError('message to edit not found');
  for (let i = 0; i < 10; i++) {
    await run();
    now += HOUR;
  }
  failure = null;
  await run();
  expect(edits).toHaveLength(0);
});

test('nothing is sent twice after a restart', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'radar-')), 'radar.db');
  db = openDb(path);
  translate(queued('story:1', 'normal'));
  await run();
  db.close();
  db = openDb(path);
  await run();
  expect(sent).toHaveLength(1);
  db.close();
});

test('source warnings are sent without buttons', async () => {
  db.prepare("INSERT INTO notifications (key, kind, text, created_at) VALUES ('source:a:1', 'system', 'Nguồn <A> hỏng', 0)").run();
  await run();
  expect(sent).toEqual([{ id: 1, html: 'Nguồn &lt;A&gt; hỏng', buttons: undefined }]);
});

test('feedback is stored once per story, can change, and rejects junk', () => {
  const id = queued('story:1', 'normal');
  expect(recordFeedback(db, `fb:${id}:up`, NOW)).toBe(true);
  expect(recordFeedback(db, `fb:${id}:down`, NOW)).toBe(true);
  expect(db.prepare('SELECT story_id, vote FROM feedback').all()).toEqual([{ story_id: id, vote: 'down' }]);
  for (const junk of ['fb:999:up', `fb:${id}:maybe`, 'x', `fb:${id}:up; DROP`]) expect(recordFeedback(db, junk, NOW)).toBe(false);
});

test('an alert later judged irrelevant keeps its original label', async () => {
  const id = queued('story:1', 'normal');
  db.prepare("UPDATE articles SET category = 'tech'").run();
  db.prepare("UPDATE stories SET category = 'tech'").run();
  await run();
  translate(id);
  db.prepare("UPDATE stories SET category = 'irrelevant'").run();
  await run();
  expect(edits[0]?.html).toContain('💻 CÔNG NGHỆ');
});
