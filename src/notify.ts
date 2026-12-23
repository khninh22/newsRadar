import type { Db } from './db.ts';
import { mainArticle, otherSourceCount } from './stories.ts';
import { escapeHtml, truncate } from './text.ts';
import { type Category, MINUTE } from './types.ts';

export const MESSAGE_LIMIT = 4096;
const MAX_ATTEMPTS = 5;
const COMBINE_OVER = 5;

export interface Button {
  text: string;
  data: string;
}

export interface Messenger {
  send(html: string, buttons?: Button[]): Promise<number>;
  edit(id: number, html: string, buttons?: Button[]): Promise<void>;
}

/** `retryAfterMs` and `temporary` mark problems that are not the message's fault, so they never use up its attempts. */
export class SendError extends Error {
  readonly retryAfterMs: number | undefined;
  readonly temporary: boolean;
  constructor(message: string, options: { retryAfterMs?: number; temporary?: boolean } = {}) {
    super(message);
    this.retryAfterMs = options.retryAfterMs;
    this.temporary = options.temporary ?? options.retryAfterMs !== undefined;
  }
}

export interface StoryView {
  category: Category;
  urgentCve: string | null;
  title: string;
  originalTitle: string;
  summary: string;
  sourceName: string;
  otherSources: number;
  link: string;
  dealCode: string | null;
  dealValue: string | null;
  dealRegion: string | null;
  dealExpiresAt: number | null;
  /** The word of the owner that brought this story here. */
  watched: string | null;
}

export const LABELS: Record<Category, string> = {
  security: '🔴 LỖ HỔNG',
  ai: '🤖 AI',
  tech: '💻 CÔNG NGHỆ',
  deal: '🎁 ƯU ĐÃI',
};

const calendarDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });

export function formatStory(view: StoryView): string {
  const short = (value: string) => escapeHtml(truncate(value, 80));
  const render = (summary: string) =>
    [
      `<b>${LABELS[view.category]}</b>${view.urgentCve ? ` · đang bị khai thác · ${escapeHtml(view.urgentCve)}` : ''}${view.watched ? ` · 👀 theo dõi “${short(view.watched)}”` : ''}`,
      `<b>${escapeHtml(truncate(view.title, 200))}</b>`,
      view.title === view.originalTitle ? '' : `<i>${escapeHtml(truncate(view.originalTitle, 200))}</i>`,
      escapeHtml(summary),
      view.dealValue ? `Giá trị: ${short(view.dealValue)}` : '',
      view.dealCode ? `Mã: <code>${short(view.dealCode)}</code>` : '',
      view.dealExpiresAt ? `Hết hạn: ${calendarDate.format(view.dealExpiresAt - 1)}` : '',
      view.dealRegion ? `Chỉ ghi áp dụng tại: ${short(view.dealRegion)}` : '',
      `Nguồn: ${escapeHtml(view.sourceName)}${view.otherSources > 0 ? ` (+${view.otherSources} nguồn khác)` : ''}`,
      `<a href="${escapeHtml(view.link)}">→ Đọc bài gốc</a>`,
    ]
      .filter(Boolean)
      .join('\n');

  let length = 1000;
  let html = render(truncate(view.summary, length));
  while (html.length > MESSAGE_LIMIT && length > 0) {
    length -= 100;
    html = render(length > 0 ? truncate(view.summary, length) : '');
  }
  return html;
}

interface NotificationRow {
  key: string;
  kind: 'urgent' | 'normal' | 'brief' | 'system';
  story_id: number | null;
  text: string | null;
  attempts: number;
  message_id: number | null;
}

interface StoryRow {
  category: Category | 'irrelevant';
  ai_status: string;
  title_vi: string | null;
  summary_vi: string | null;
  deal_code: string | null;
  deal_value: string | null;
  deal_region: string | null;
  deal_expires_at: number | null;
  watched: string | null;
}

function render(db: Db, row: NotificationRow): { html: string; buttons?: Button[]; translated: boolean } {
  // Written by briefing.ts, links and all.
  if (row.kind === 'brief') return { html: row.text ?? '', translated: true };
  if (row.story_id === null) return { html: escapeHtml(truncate(row.text ?? '', 1000)), translated: true };
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(row.story_id) as StoryRow;
  const article = mainArticle(db, row.story_id);
  const urgentCve = row.kind === 'urgent' ? row.key.slice('cve:'.length) : null;
  return {
    html: formatStory({
      category: urgentCve ? 'security' : story.category === 'irrelevant' ? article.category : story.category,
      urgentCve,
      title: story.title_vi ?? article.title,
      originalTitle: article.title,
      summary: story.summary_vi ?? truncate(article.excerpt, 400),
      sourceName: article.source_name,
      otherSources: otherSourceCount(db, row.story_id),
      link: article.link,
      dealCode: story.deal_code,
      dealValue: story.deal_value,
      dealRegion: story.deal_region,
      dealExpiresAt: story.deal_expires_at,
      watched: story.watched,
    }),
    buttons: [
      { text: '👍', data: `fb:${row.story_id}:up` },
      { text: '👎', data: `fb:${row.story_id}:down` },
    ],
    translated: story.ai_status !== 'pending',
  };
}

function combineUrgent(db: Db, rows: NotificationRow[]): string {
  const lines = rows.map((row) => {
    const article = mainArticle(db, row.story_id ?? 0);
    const cve = row.key.slice('cve:'.length);
    const title = truncate(article.title.replace(`(${cve})`, '').trim(), 100);
    return `• <a href="https://nvd.nist.gov/vuln/detail/${escapeHtml(cve)}">${escapeHtml(cve)}</a> ${escapeHtml(title)}`;
  });
  const header = `<b>${LABELS.security}</b> · ${rows.length} lỗi mới đang bị khai thác`;
  const footer = (hidden: number) => (hidden > 0 ? [`… và ${hidden} lỗi khác trong danh sách CISA KEV`] : []);
  let shown = lines.length;
  let html = [header, ...lines].join('\n');
  while (html.length > MESSAGE_LIMIT) {
    shown--;
    html = [header, ...lines.slice(0, shown), ...footer(lines.length - shown)].join('\n');
  }
  return html;
}

export interface DeliverDeps {
  db: Db;
  messenger: Messenger;
  now: () => number;
  log?: (message: string) => void;
}

/** Sends what is queued. Each success is recorded before the next message, so a crash repeats one message at most. */
export async function deliver({ db, messenger, now, log }: DeliverDeps): Promise<void> {
  const columns = 'key, kind, story_id, text, attempts, message_id';
  const waiting = db
    .prepare(
      `SELECT ${columns} FROM notifications WHERE status = 'pending' AND next_at <= ?
       ORDER BY CASE kind WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at, key`,
    )
    .all(now()) as NotificationRow[];
  const markSent = db.prepare("UPDATE notifications SET status = 'sent', attempts = 0, next_at = 0, message_id = ?, needs_edit = ? WHERE key = ?");

  /** Runs one Telegram call. Returns false when the whole round should stop. */
  async function attempt(rows: NotificationRow[], givenUp: string, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      const temporary = error instanceof SendError && error.temporary;
      const wait = error instanceof SendError ? error.retryAfterMs : undefined;
      log?.(`Telegram: LỖI ${error instanceof Error ? error.message : String(error)}`);
      for (const row of rows) {
        const attempts = row.attempts + (temporary ? 0 : 1);
        const nextAt = now() + (wait ?? (temporary ? MINUTE : MINUTE * 2 ** (attempts - 1)));
        db.prepare('UPDATE notifications SET attempts = ?, next_at = ? WHERE key = ?').run(attempts, nextAt, row.key);
        if (attempts >= MAX_ATTEMPTS) db.prepare(`UPDATE notifications SET ${givenUp} WHERE key = ?`).run(row.key);
      }
      return !temporary;
    }
  }

  const urgent = waiting.filter((row) => row.kind === 'urgent');
  const groups = urgent.length > COMBINE_OVER ? [urgent, ...waiting.filter((row) => row.kind !== 'urgent').map((row) => [row])] : waiting.map((row) => [row]);
  for (const group of groups) {
    const [first] = group;
    if (!first) continue;
    const proceed = await attempt(group, "status = 'failed'", async () => {
      if (group.length > 1) {
        const id = await messenger.send(combineUrgent(db, group));
        db.transaction(() => {
          for (const row of group) markSent.run(id, 0, row.key);
        })();
        return;
      }
      const { html, buttons, translated } = render(db, first);
      const id = await messenger.send(html, buttons);
      markSent.run(id, translated ? 0 : 1, first.key);
    });
    if (!proceed) return;
  }

  const outdated = db
    .prepare(
      `SELECT ${columns.replaceAll(/(\w+)/g, 'n.$1')} FROM notifications n JOIN stories s ON s.id = n.story_id
       WHERE n.status = 'sent' AND n.needs_edit = 1 AND n.next_at <= ? AND s.ai_status <> 'pending'`,
    )
    .all(now()) as NotificationRow[];
  for (const row of outdated) {
    const proceed = await attempt([row], 'needs_edit = 0', async () => {
      const { title_vi } = db.prepare('SELECT title_vi FROM stories WHERE id = ?').get(row.story_id) as Pick<StoryRow, 'title_vi'>;
      if (title_vi && row.message_id !== null) {
        const { html, buttons } = render(db, row);
        await messenger.edit(row.message_id, html, buttons);
      }
      db.prepare('UPDATE notifications SET needs_edit = 0 WHERE key = ?').run(row.key);
    });
    if (!proceed) return;
  }
}

export function recordFeedback(db: Db, data: string, now: number): boolean {
  const match = /^fb:(\d{1,15}):(up|down)$/.exec(data);
  if (!match) return false;
  const storyId = Number(match[1]);
  if (!db.prepare('SELECT 1 FROM stories WHERE id = ?').get(storyId)) return false;
  db.prepare(
    `INSERT INTO feedback (story_id, vote, created_at) VALUES (?, ?, ?)
     ON CONFLICT DO UPDATE SET vote = excluded.vote, created_at = excluded.created_at`,
  ).run(storyId, match[2], now);
  return true;
}
