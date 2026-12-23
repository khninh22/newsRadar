import type { Bot } from 'grammy';
import type { Db } from './db.ts';

const webText = (address: string) => `Web News Radar: ${address}\n\nĐịa chỉ cố định, mở là xem được ngay. Ai có link cũng xem được. Tin đã lưu và đã đọc là riêng của từng trình duyệt.`;

/** The message to send when the web has moved, or null when there is nothing new. */
export function addressNews(db: Db, address: string): string | null {
  if (db.prepare("SELECT value FROM settings WHERE name = 'web_address'").pluck().get() === address) return null;
  db.prepare("INSERT INTO settings (name, value) VALUES ('web_address', ?) ON CONFLICT DO UPDATE SET value = excluded.value").run(address);
  return `Web có địa chỉ mới.\n\n${webText(address)}`;
}

export const COMMANDS = [
  { command: 'web', description: 'Địa chỉ web' },
  { command: 'stats', description: 'Tình trạng radar' },
];

/** Everyone can find the bot, so messages from any other chat are dropped. */
export function onlyChat(bot: Bot, chatId: string): void {
  bot.use(async (ctx, next) => {
    if (String(ctx.chat?.id) === chatId) await next();
  });
}

export function addWebCommands(bot: Bot, address: string): void {
  bot.command('web', (ctx) => ctx.reply(webText(address), { link_preview_options: { is_disabled: true } }));
}
