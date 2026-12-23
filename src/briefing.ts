import type { Db } from './db.ts';
import { LABELS, MESSAGE_LIMIT } from './notify.ts';
import { mainArticle } from './stories.ts';
import { escapeHtml, truncate } from './text.ts';
import { readTuning } from './tuning.ts';
import { NOBODY } from './visitors.ts';
import { AHEAD, dayOf } from './web/filter.ts';
import { getDigest, type Story } from './web/queries.ts';

const STORIES = 8;
/** Hours after which the briefing of the day is stale and left out. */
const LATEST = 3;

const calendarDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
/** Deal expiry is stored as the UTC midnight that ends its last day. */
const lastDay = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', day: '2-digit', month: '2-digit' });

/** The best of the last 24 hours in one message, or null when there is nothing to tell. */
export function briefing(db: Db, now: number, address: string | null): string | null {
  const { top, ending } = getDigest(db, now, NOBODY, STORIES);
  if (top.length + ending.length === 0) return null;
  const render = (length: number) => {
    const link = (story: Story) => `<a href="${escapeHtml(address ? `${address}/s/${story.id}` : mainArticle(db, story.id).link)}">${escapeHtml(truncate(story.title, length))}</a>`;
    const icon = (story: Story) => LABELS[story.category].split(' ')[0];
    return [
      `<b>☀️ BẢN TIN ${calendarDate.format(now)}</b>`,
      ...(top.length > 0 ? ['', ...top.map((story, i) => `${i + 1}. ${icon(story)} ${link(story)}${story.otherSources > 0 ? ` (${story.otherSources + 1} nguồn)` : ''}`)] : []),
      ...(ending.length > 0
        ? ['', '<b>⏳ Ưu đãi sắp hết hạn</b>', ...ending.map((story) => `• ${link(story)}${story.expiresAt === null ? '' : `, đến hết ${lastDay.format(story.expiresAt - 1)}`}`)]
        : []),
    ].join('\n');
  };
  let length = 160;
  let text = render(length);
  while (text.length > MESSAGE_LIMIT && length > 20) {
    length -= 20;
    text = render(length);
  }
  return text;
}

/** Queues today's briefing once its hour has come. */
export function queueBriefing(db: Db, now: number, address: string | null): void {
  const { on, hour } = readTuning(db).briefing;
  const late = new Date(now + AHEAD).getUTCHours() - hour;
  if (!on || late < 0 || late >= LATEST) return;
  const key = `brief:${dayOf(now)}`;
  if (db.prepare('SELECT 1 FROM notifications WHERE key = ?').get(key)) return;
  const text = briefing(db, now, address);
  if (text) db.prepare("INSERT INTO notifications (key, kind, text, created_at) VALUES (?, 'brief', ?, ?)").run(key, text, now);
}
