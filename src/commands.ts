import type { Bot } from 'grammy';
import { briefing } from './briefing.ts';
import type { Db } from './db.ts';
import { addWord, removeWord, type WordList } from './keywords.ts';
import { newLink } from './owner.ts';
import { learnTaste } from './taste.ts';
import { readTuning } from './tuning.ts';
import { SETTINGS } from './web/filter.ts';

const webText = (address: string) => `Web News Radar: ${address}\n\nĐịa chỉ cố định, mở là xem được ngay. Ai có link cũng xem được. Tin đã lưu và đã đọc là riêng của từng trình duyệt.`;

/** The message to send when the web has moved, or null when there is nothing new. */
export function addressNews(db: Db, address: string): string | null {
  if (db.prepare("SELECT value FROM settings WHERE name = 'web_address'").pluck().get() === address) return null;
  db.prepare("INSERT INTO settings (name, value) VALUES ('web_address', ?) ON CONFLICT DO UPDATE SET value = excluded.value").run(address);
  return `Web có địa chỉ mới.\n\n${webText(address)}`;
}

export const COMMANDS = [
  { command: 'bantin', description: 'Bản tin 24 giờ qua' },
  { command: 'theodoi', description: 'Báo ngay khi có tin chứa từ khóa' },
  { command: 'chan', description: 'Ẩn mọi tin chứa từ khóa' },
  { command: 'bo', description: 'Bỏ một từ khóa' },
  { command: 'tukhoa', description: 'Xem các từ khóa' },
  { command: 'sothich', description: 'Radar học được gì từ 👍 👎' },
  { command: 'caidat', description: 'Link vào trang cài đặt' },
  { command: 'web', description: 'Địa chỉ web' },
  { command: 'stats', description: 'Tình trạng radar' },
];

/** Everyone can find the bot, so messages from any other chat are dropped. */
export function onlyChat(bot: Bot, chatId: string): void {
  bot.use(async (ctx, next) => {
    if (String(ctx.chat?.id) === chatId) await next();
  });
}

export interface OwnerDeps {
  db: Db;
  now: () => number;
  /** Where the settings page opens. */
  address: string;
  /** Where the briefing links to; null leads to the articles themselves. */
  links: string | null;
}

export function addOwnerCommands(bot: Bot, { db, now, address, links }: OwnerDeps): void {
  const plain = { link_preview_options: { is_disabled: true } };
  const listWords = () => {
    const { watch, mute } = readTuning(db);
    const show = (words: string[]) => words.join(', ') || 'chưa có';
    return `👀 Theo dõi: ${show(watch.map((entry) => entry.word))}\n🔇 Chặn: ${show(mute)}`;
  };
  const adder = (command: string, list: WordList, example: string, done: (word: string) => string) =>
    bot.command(command, (ctx) => {
      const word = ctx.match.trim();
      if (!word) return ctx.reply(`Nhắn kèm từ khóa, ví dụ: /${command} ${example}\n\n${listWords()}`);
      return ctx.reply(addWord(db, list, word, now()) ?? done(word));
    });
  adder('theodoi', 'watch', 'claude code', (word) => `Từ giờ có tin mới mà tiêu đề chứa “${word}” là mình báo, không xét điểm.`);
  adder('chan', 'mute', 'crypto', (word) => `Đã ẩn mọi tin mà tiêu đề chứa “${word}”, cả trên web lẫn thông báo. Nhắn /bo ${word} để hiện lại.`);
  bot.command('bo', (ctx) => {
    const word = ctx.match.trim();
    if (!word) return ctx.reply(`Nhắn kèm từ khóa muốn bỏ, ví dụ: /bo crypto\n\n${listWords()}`);
    return ctx.reply(removeWord(db, word) ? `Đã bỏ “${word}”.` : `Không có từ khóa “${word}”.\n\n${listWords()}`);
  });
  bot.command('tukhoa', (ctx) => ctx.reply(listWords()));
  bot.command('sothich', (ctx) => {
    const taste = learnTaste(db, now());
    const lines = [...taste.sources, ...taste.names].map(([name, { up, down, bias }]) => `${bias > 0 ? '+' : '−'}${Math.abs(bias)} điểm: ${name} (👍 ${up}, 👎 ${down})`);
    if (!readTuning(db).learn.on) return ctx.reply('Đang tắt việc học từ 👍 👎. Bật lại trong /caidat.');
    return ctx.reply(lines.length > 0 ? `Từ các nút bạn đã bấm:\n${lines.slice(0, 40).join('\n')}` : 'Chưa học được gì. Cần ít nhất 3 lần bấm 👍 hoặc 👎 nghiêng về một phía cho cùng một nguồn hoặc cùng một tên.');
  });
  bot.command('bantin', (ctx) => {
    const text = briefing(db, now(), links);
    return text ? ctx.reply(text, { ...plain, parse_mode: 'HTML' }) : ctx.reply('Chưa có tin nào đủ quan trọng trong 24 giờ qua.');
  });
  bot.command('caidat', (ctx) =>
    // After the # nothing is sent to any server on the way, so the code stays out of their logs.
    ctx.reply(`Mở link này để vào trang cài đặt (dùng một lần, trong 10 phút):\n${address}${SETTINGS}#ma=${newLink(db, now())}\n\nĐừng chuyển link cho ai.`, plain),
  );
}

export function addWebCommands(bot: Bot, address: string): void {
  bot.command('web', (ctx) => ctx.reply(webText(address), { link_preview_options: { is_disabled: true } }));
}
