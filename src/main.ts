import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { Cron } from 'croner';
import { Bot, GrammyError } from 'grammy';
import { createProviders } from './ai.ts';
import { backup } from './backup.ts';
import { addOwnerCommands, addressNews, addWebCommands, COMMANDS, onlyChat } from './commands.ts';
import { loadConfig, loadSources } from './config.ts';
import { type CycleDeps, runCycle, statsText } from './cycle.ts';
import { type Db, openDb, prune } from './db.ts';
import { mergeAllTwins } from './twins.ts';
import { createHttp } from './http.ts';
import { type Messenger, recordFeedback } from './notify.ts';
import { createMessenger } from './telegram.ts';
import { redditKey, withReddit } from './reddit.ts';
import { startWeb } from './web/server.ts';

const root = join(import.meta.dirname, '..');
const once = process.argv.includes('--once');
const dryRun = process.argv.includes('--dry-run');

/** Stories answered before the radar joined doubles are gone through once. */
function joinOldDoubles(db: Db): void {
  if (db.prepare("SELECT 1 FROM settings WHERE name = 'doubles_joined'").get()) return;
  const joined = mergeAllTwins(db);
  db.prepare("INSERT INTO settings (name, value) VALUES ('doubles_joined', ?)").run(String(joined));
  log(`Đã gộp ${joined} tin trùng cũ.`);
}

const log = (message: string) => console.log(`${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} ${message}`);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const envFile = join(root, '.env');
if (existsSync(envFile)) loadEnvFile(envFile);
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
/** Set on the server only: the public address. It opens the web to everyone who has the link. */
const webUrl = process.env.WEB_URL?.trim().replace(/\/+$/, '');

/** Without a chat id the bot only tells whoever writes to it what their id is. */
async function runSetup(bot: Bot): Promise<never> {
  bot.on('message', (ctx) => ctx.reply(`ID chat của bạn là: ${ctx.chat.id}\nĐiền số này vào TELEGRAM_CHAT_ID trong file .env rồi chạy lại.`));
  log('Chưa có TELEGRAM_CHAT_ID. Hãy nhắn /start cho bot của bạn trên Telegram để lấy ID. Nhấn Ctrl+C để thoát.');
  await bot.start();
  process.exit(0);
}

function openRadarDb() {
  if (dryRun) return openDb(':memory:');
  try {
    const db = openDb(join(root, 'data', 'radar.db'));
    // Held until exit, so a second copy cannot run and send everything twice.
    db.pragma('locking_mode = EXCLUSIVE');
    db.exec('BEGIN IMMEDIATE; COMMIT');
    return db;
  } catch (error) {
    if ((error as { code?: string }).code === 'SQLITE_BUSY') fail('News Radar đang chạy ở một cửa sổ khác.');
    throw error;
  }
}

let stopping = false;

/** Polling ends for good after some errors, so it is started again until the program stops. */
async function listen(bot: Bot): Promise<void> {
  while (!stopping) {
    try {
      await bot.start();
    } catch (error) {
      const code = error instanceof GrammyError ? error.error_code : 0;
      log(`Telegram: tạm không nhận được nút bấm (${code === 401 ? 'token sai' : code === 409 ? 'bot đang chạy ở nơi khác' : 'lỗi kết nối'})`);
    }
    if (!stopping) await sleep(60_000, undefined, { ref: false });
  }
}

async function main(): Promise<void> {
  const config = loadConfig(join(root, 'config.yaml'));
  const sources = loadSources(join(root, 'sources.yaml'));

  let bot: Bot | null = null;
  let messenger: Messenger;
  if (dryRun) {
    messenger = { send: async (html) => (console.log(`\n--- Telegram ---\n${html}\n`), 1), edit: async () => {} };
  } else {
    if (!token) fail('Thiếu TELEGRAM_BOT_TOKEN. Chép .env.example thành .env rồi điền, xem README.md. Muốn chạy thử: npm run dry-run');
    // Above the 30 s long poll, far below the library's 500 s default.
    bot = new Bot(token, { client: { timeoutSeconds: 60 } });
    if (!chatId) return runSetup(bot);
    messenger = createMessenger(bot, chatId);
  }

  const db = openRadarDb();
  const providers = createProviders(config, process.env);
  log(`Nguồn: ${sources.length}. AI: ${providers.map((provider) => provider.id).join(', ') || 'không có khóa, tin sẽ giữ nguyên tiếng gốc'}.`);
  const deps: CycleDeps = { db, config, sources, providers, http: withReddit(createHttp(), redditKey(process.env), Date.now), messenger, now: Date.now, log, address: webUrl || null };

  if (once) {
    await runCycle(deps);
    console.log(`\n${statsText(db, sources, Date.now())}`);
    db.close();
    return;
  }

  if (bot) {
    onlyChat(bot, chatId ?? '');
    bot.command('start', (ctx) =>
      ctx.reply(`News Radar đang chạy. Có tin đáng chú ý là mình báo ngay ở đây.\nNhắn /stats để xem tình trạng.\n\n${statsText(db, sources, Date.now())}`),
    );
    bot.command('stats', (ctx) => ctx.reply(statsText(db, sources, Date.now())));
    addOwnerCommands(bot, { db, now: Date.now, address: webUrl || `http://localhost:${config.web.port}`, links: webUrl || null });
    if (webUrl) {
      addWebCommands(bot, webUrl);
      bot.api.setMyCommands(COMMANDS).catch(() => log('Telegram: chưa đặt được danh sách lệnh'));
    }
    bot.on('callback_query:data', async (ctx) => {
      const saved = recordFeedback(db, ctx.callbackQuery.data, Date.now());
      await ctx.answerCallbackQuery(saved ? 'Đã ghi nhận' : 'Tin này không còn trong hệ thống');
    });
    bot.catch(() => log('Telegram: LỖI khi xử lý tin nhắn hoặc nút bấm'));
    void listen(bot);
  }

  prune(db, Date.now(), config.retention_days);
  joinOldDoubles(db);
  const web = startWeb({ db, sources, config, now: Date.now, log, http: deps.http, open: Boolean(webUrl), ...(webUrl ? { address: webUrl } : {}) }, config.web.port);
  const saveCopy = async () => {
    try {
      await backup(db, join(root, 'data', 'backups'), Date.now());
    } catch (error) {
      log(`Sao lưu: LỖI ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  void saveCopy();
  let current: Promise<void> | null = null;
  const tick = async () => {
    if (current) return;
    current = runCycle(deps)
      .then(async () => {
        const news = webUrl ? addressNews(db, webUrl) : null;
        if (news) await messenger.send(news);
      })
      .catch((error: Error) => log(`Địa chỉ web: LỖI ${error.message}`))
      .finally(() => {
        current = null;
      });
    await current;
  };
  const jobs = [
    new Cron('* * * * *', tick),
    new Cron('17 3 * * *', () => {
      prune(db, Date.now(), config.retention_days);
      return saveCopy();
    }),
  ];

  const stop = async () => {
    if (stopping) process.exit(1);
    stopping = true;
    log('Đang dừng, chờ vòng hiện tại xong. Nhấn Ctrl+C lần nữa để thoát ngay.');
    for (const job of jobs) job.stop();
    web.close();
    await bot?.stop().catch(() => {});
    await current;
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  await tick();
}

await main();
