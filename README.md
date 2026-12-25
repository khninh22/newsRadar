# News Radar

**[English](#english)** · **[Tiếng Việt](#tiếng-việt)**

---

## English

News Radar collects news about vulnerabilities, AI, technology and deals for tech people from 40 feeds, joins articles about the same event into one story, writes a Vietnamese title and summary, rates each story from 1 to 5, and sends the few urgent ones to your Telegram. A web page holds everything, with filters and search.

It runs around the clock on one small server and costs nothing to operate.

- Live web: <https://tinradar.pages.dev> (no sign-in, anyone with the link can read)
- Design documents: [specification](docs/superpowers/specs/2026-12-20-news-radar-design.md), [phase 1 plan](docs/superpowers/plans/2026-12-20-news-radar-phase-1.md), [phase 2 plan](docs/superpowers/plans/2026-12-21-news-radar-phase-2.md), [product notes](PRODUCT.md), [look of the web](DESIGN.md)

The documents under `docs/`, the comments in `config.yaml` and `sources.yaml`, and everything the bot and the web say are in Vietnamese. Code and code comments are in English.

### Contents

1. [What it does](#what-it-does)
2. [How it works](#how-it-works)
3. [Sources](#sources)
4. [Install](#install)
5. [The web](#the-web)
6. [The Telegram bot and the Settings page](#the-telegram-bot-and-the-settings-page)
7. [RSS, API and MCP](#rss-api-and-mcp)
8. [Settings in files](#settings-in-files)
9. [The server](#the-server)
10. [Cost](#cost)
11. [Backup and restore](#backup-and-restore)
12. [Development](#development)
13. [Layout of the code](#layout-of-the-code)

### What it does

| Area | What you get |
|---|---|
| Four categories | Vulnerabilities, AI, Tech, Deals (cloud and AI credit, software, developer tools, courses, VPS, domains). Games and physical goods are left out |
| One story per event | Articles from several sources about the same event become one story that lists each article |
| Vietnamese | A title, a summary of 2 to 3 sentences and the reason for the rating, written by AI. The original is always one click away |
| Rating | Importance from 1 to 5. Stories rated 1 or 2 are hidden from the list unless you ask for them |
| Facts | CVE codes; for deals the value, the code, the last day and the region. Facts that are not in the source text are dropped |
| Telegram | An alert at once for news above a threshold, one briefing a day, and 👍 👎 buttons the radar learns from |
| Web | Overview, list with filters and search, story page, status of every source, Settings for the owner |
| Extras for important news | The main points of the article (3 to 5 points) and a summary of the Hacker News discussion |
| For other programs | RSS, a JSON API and an MCP server, read only |

### How it works

```
40 sources ──> collect ──> SQLite ──> AI (translate, rate) ──> join doubles ──> score ──> Telegram
                              │
                              └──> web server (Hono, port 4600) ──> tunnel ──> Cloudflare ──> browser
```

One Node.js program ([src/main.ts](src/main.ts)) does all of it. Every minute it runs one round ([src/cycle.ts](src/cycle.ts)). A round has these steps, in this order; a step that fails is logged and the others still run.

1. **Collect.** Each source is read on its own schedule (every 10, 15 or 60 minutes). Unchanged feeds are skipped with `ETag`. After a failure the wait doubles; from the third miss in a row the source counts as failing, and the bot warns when it stays that way. An article whose link is already known joins its story.
2. **Label.** Stories that hold a watched or blocked keyword are marked.
3. **Deliver.** Whatever is waiting goes to Telegram. This runs before the AI step, so urgent news never waits for AI: a new entry in the CISA list of exploited vulnerabilities is announced at once.
4. **Enrich.** Stories are sent to AI in batches of up to 10. A batch leaves when it is full or after 5 minutes (vulnerabilities, deals) or 20 minutes (AI, tech). The services in `config.yaml` are tried from top to bottom, each within its daily limits. A batch that fails is halved (10, 5, 2, 1). After the answer, two stories that tell the same event are joined ([src/twins.ts](src/twins.ts)).
5. **Label** again, because the Vietnamese title may hold words the original does not.
6. **Score.** `score = importance × 2 + trust of the source (1 to 3) + other sources that carry it (at most 3)`. A story at or above the threshold of its category is queued for Telegram, and so is every story with a watched keyword. Your 👍 and 👎 add or take away up to 2 points. A story whose AI answer is more than 30 minutes late is scored with importance 3.
7. **Briefing.** Once a day, at the hour you chose, the best 8 stories of the last 24 hours are queued as one message.
8. **Deliver** again.
9. **Discuss.** The radar looks up what Hacker News says about a story. Threads with 30 comments or more get an AI summary, at most 12 a day.
10. **Key points.** For one important story a round, the radar reads the original article and writes 3 to 5 points, at most 60 a day.

Other things worth knowing:

- **The first run is silent.** It stores what the feeds hold and announces nothing. From then on only new stories are announced.
- **Only one copy can run.** The program locks its database, so a second copy stops instead of sending everything twice.
- **Without an AI key** stories stay in their original language and are scored with importance 3.
- **Old stories go after 90 days** (`retention_days`), except the ones a reader saved.
- **Data** is one SQLite file, `data/radar.db`. Search uses SQLite FTS5 and ignores accents, so "lo hong" finds "Lỗ hổng".
- **Fetching is guarded.** Addresses typed into the Settings page cannot reach private networks; the check is on the connection itself.

### Sources

All 40 are listed in [sources.yaml](sources.yaml). Only sources with many readers are taken.

| Category | Sources |
|---|---|
| Vulnerabilities (11) | CISA KEV, GitHub Advisories, BleepingComputer, The Hacker News, Krebs on Security, SANS ISC, SecurityWeek, Aikido, The Record, CyberScoop, Dark Reading |
| AI (8) | OpenAI, Google DeepMind, Hugging Face, HF Daily Papers, Simon Willison, The Decoder, The Verge, MIT Technology Review |
| Tech (8) | Hacker News, TechCrunch, GitHub Changelog, InfoQ, Cloudflare, Ars Technica, GitHub Trending, one public Telegram channel |
| Deals (13) | OzBargain (4 feeds), V2EX Deals, OpenRouter free models, Vercel, Cloudflare Changelog, AWS, Google Developers, 9to5Google, Slickdeals, one public Telegram channel |

Source types: `rss`, `cisa_kev`, `github_advisories`, `hf_papers`, `openrouter_free`, `github_trending`, `telegram_public`. Each source has a trust of 1 (community), 2 (trusted press or voted news) or 3 (official), and may carry `block` (skip titles with these words) or `only` (take only titles with these words).

### Install

You need Node.js 24 or newer.

1. Install the libraries: `npm install`
2. Try it without any key: `npm run dry-run`. This reads the real feeds once and prints the state of each source. It sends nothing and stores nothing.
3. Copy `.env.example` to `.env`.
4. Make a bot: send `/newbot` to [@BotFather](https://t.me/BotFather) and put the token in `TELEGRAM_BOT_TOKEN`.
5. Make a free key at [console.groq.com](https://console.groq.com) and put it in `GROQ_API_KEY`. The Gemini key is optional.
6. Run `npm run build`, then `npm start`. Send `/start` to the bot to get your chat ID, put it in `TELEGRAM_CHAT_ID`, and run `npm start` again.

Then open <http://localhost:4600>. Look at the Limits page of your Groq account and set the limits in `config.yaml` to match.

| Variable in `.env` | Meaning |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token from @BotFather. Required |
| `TELEGRAM_CHAT_ID` | Your chat. The bot answers nobody else |
| `GROQ_API_KEY` | First AI service |
| `GEMINI_API_KEY` | Second AI service, optional. The key points use only the last service in `config.yaml`, which is this one |
| `WEB_URL` | Set on the server only: the public address. With a value, anyone who has the link can read the web |

| Command | What it does |
|---|---|
| `npm start` | Runs the radar and the web |
| `npm run dry-run` | One round against the real feeds, nothing sent or stored |
| `npm run build` | Builds the web app into `dist/web` |
| `npm test` | Builds the web app and runs every test |
| `npm run check` | Type check, then every test |

### The web

Pages: **Tin** (`/tin`, the list), **Tổng quan** (`/tong-quan`, overview), a story (`/s/<number>`), **Tình trạng** (`/status`, the state of the radar) and **Cài đặt** (`/cai-dat`, the owner only). The browser must have JavaScript on.

- **Overview** shows the count of the last 24 hours, a chart of 14 days, highlights, deals that end soon and the state of the sources.
- **Filters add up:** category, day, quick view and source. The number beside a choice is how many stories it would show. Choose it again to take it off. Search always looks in every story.
- **Quick views:** hot, important, exploited, has a code, ending soon, alerted on Telegram, saved.
- **Hot** ranks the stories of the last 3 days by the number of sources that carry them, then by points on Hacker News (from 100 points on, one source is enough).
- **The strip of days** above the list filters by day. The small number is the count of that day.
- **Saved and read marks** belong to each browser. One network address can start at most 50 new browsers a day. They are lost when cookies are cleared or the web is not opened for 90 days. A saved story is not removed after 90 days.
- **A flag** under the time means importance 4 of 5; a red flag means 5 of 5.
- **Minor stories** (1 or 2 of 5) are hidden. The switch **Tin nhỏ** shows them. Search and Saved always show everything.
- **A story page** shows the original title, the summary, the main points, the reason for the rating, the facts, every source, what the community says and related stories.
- An open page checks for new stories every 5 minutes and offers a button to load them.
- `Ctrl K` opens a palette to jump to a page, category or source, or to change the theme.
- Keys on a wide screen: `/` search, `j` and `k` next and previous story, `s` save, `Esc` close.

### The Telegram bot and the Settings page

The bot answers only the owner. A change works at once; nothing needs to be deployed.

| Command | What it does |
|---|---|
| `/start`, `/stats` | Count of stories, AI limits used, failing sources |
| `/web` | The address of the web |
| `/bantin` | The briefing of the last 24 hours. The bot also sends it every day at 7:00 |
| `/theodoi claude code` | Alert for every new story with this keyword in the title, whatever its score |
| `/chan crypto` | Hide every story with this keyword in the title, on the web and in alerts |
| `/bo crypto`, `/tukhoa` | Remove a keyword; list the keywords |
| `/sothich` | What the radar learned from 👍 👎 |
| `/caidat` | A link to sign in to Settings. It works once, within 10 minutes |

- **Settings** (`/cai-dat`) changes keywords, alert thresholds, the hour of the briefing, learning from votes, sources on and off, and adds RSS feeds or public Telegram channels. A session lasts 30 days; signing out ends it in every browser.
- **Keywords** match whole words, with accents, against both the original and the Vietnamese title.
- **Learning:** from 3 votes leaning one way for the same source or the same name in titles, the radar adds or takes away up to 2 points for similar stories. Stories rated 5 of 5 and CISA KEV entries are never lowered.
- What is changed here is stored in the database and wins over `config.yaml` and `sources.yaml`.

### RSS, API and MCP

Open to everyone, read only, no key.

- **RSS:** `/rss.xml`, with the same filters as the list, for example `/rss.xml?cat=security` or `/rss.xml?view=hot`.
- **API:** `/api/stories` takes `cat`, `view`, `q`, `day`, `source`, `sort` and `page`. One story is at `/api/stories/<number>`.
- **MCP** for AI assistants: `/mcp` (Streamable HTTP) with three tools, `search_news`, `get_story` and `get_highlights`. Example: `claude mcp add --transport http news-radar https://tinradar.pages.dev/mcp`

### Settings in files

| To change | Edit |
|---|---|
| Thresholds, keywords, briefing hour, sources on or off | The Settings page |
| Default thresholds | `thresholds` in `config.yaml` (raise for fewer alerts) |
| How long stories are kept | `retention_days` in `config.yaml` |
| The shipped list of sources | `sources.yaml` |
| Skip or require words in titles of one source | `block` or `only` of that source in `sources.yaml` |
| The web port | `web.port` in `config.yaml` |
| AI services, models and daily limits | `ai.providers` in `config.yaml`. Any service with an OpenAI-compatible API works |

After a change in a file, run `bash deploy/deploy.sh`.

### The server

The radar lives in `/opt/news-radar` on an Oracle Cloud machine and runs as the systemd service `news-radar`. It starts again after an error or a reboot. The commands below use the SSH name `radar-oracle`.

**Do not run `npm start` on your own computer while the server runs.** Every alert would arrive twice.

| Task | Command |
|---|---|
| Send new code, `config.yaml` or `sources.yaml` | `bash deploy/deploy.sh` (Git Bash) |
| Read the log | `ssh radar-oracle "sudo journalctl -u news-radar -n 50"` |
| See whether it runs | `ssh radar-oracle "systemctl status news-radar"` |

Deploying builds the web app on your computer, sends the files and restarts the service. It never touches `.env` or the data on the server.

**The address** is fixed and free. `tinradar.pages.dev` ([cloudflare/pages/](cloudflare/pages/)) hands each request to the Worker `tin` ([cloudflare/](cloudflare/)), and the Worker sends it through the tunnel `news-radar-tunnel` to port 4600. The server opens no port to the Internet.

- The tunnel key is in `/opt/news-radar/tunnel.env`, on the server only. For a new machine, get a new key with `npx cf tunnels token get <tunnel ID>`.
- After a change to the Worker, in the folder `cloudflare`: `npm install` once, then `npm run deploy`.
- After a change in `cloudflare/pages/site`, in the folder `cloudflare`: `npx wrangler pages deploy pages/site --project-name tinradar --branch main` (`npx wrangler login` the first time).
- Each page view counts as 2 requests (Pages and Worker) toward 100,000 a day. The front page `/` and `robots.txt` are static files and cost nothing: `/` only sends readers on to `/tin`, and crawlers stop there. So links inside the web always point to `/tin`, never to `/`. `_worker.js` turns crawlers away everywhere else, except `/rss.xml`, `/api/stories` and `/mcp`.
- For a domain of your own, attach it to the Worker in Cloudflare and change `WEB_URL` in `.env` on the server. The bot announces the new address.
- The link between the Worker and the tunnel (Workers VPC) is a free beta of Cloudflare.

### Cost

**Nothing.** Checked on 22 December 2026.

- **Oracle:** one machine and one disk, within the Always Free amount. Anything above that amount can be billed, so do not raise the shape, and do not add machines, disks or disk backups.
- **Cloudflare:** the Free plan. When 100,000 requests are used up, the web shows a resting page (`404.html`) until 7:00 in the morning, and nothing is charged. Do not turn on Workers Paid.
- **Gemini and Groq:** free tiers, without billing. Do not add a card. `config.yaml` also caps requests and tokens a day.

### Backup and restore

Every day at 10:17 (Vietnam time) the radar copies its database to `data/backups` and keeps 7 copies. At 10:40 the newest copy goes to the folder `NewsRadar` on Google Drive, where 14 are kept. The bot reports a failure. To run it now: `ssh radar-oracle "sudo systemctl start news-radar-backup"`.

To restore, with the day of the copy you want:

```bash
ssh radar-oracle
sudo systemctl stop news-radar
cd /opt/news-radar
sudo -u radar /opt/rclone/rclone --config drive/rclone.conf copy gdrive:NewsRadar/radar-2026-12-21.db /tmp/khoi-phuc
sudo mv data/radar.db data/radar.db.cu
sudo rm -f data/radar.db-wal data/radar.db-shm
sudo install -o radar -g radar -m 600 /tmp/khoi-phuc/radar-2026-12-21.db data/radar.db
sudo systemctl start news-radar
```

`.env` and `tunnel.env` are not in the backup. Keep a copy of `.env` on your own computer.

### Development

- `npm run check` runs the type check and every test. Tests never call the real network.
- The server is TypeScript that Node.js runs directly, without a build step.
- The web is a React app in `web/`. `npm run build` builds it into `dist/web`; `npm test` and `deploy/deploy.sh` do this by themselves. With `npm start` before a build, the web has no interface.
- How to build a similar dashboard for another project: [docs/khuon-dashboard.md](docs/khuon-dashboard.md).

Built with Node.js 24, TypeScript, SQLite (better-sqlite3), Hono, grammY, croner and zod on the server; React 19, Vite, Tailwind CSS 4, Motion and lucide in the browser; Vitest for tests. Some interface components in `web/components` and `web/lib` are copied from beUI under the MIT licence ([web/components/LICENSE-beui.txt](web/components/LICENSE-beui.txt)).

### Layout of the code

| Path | Holds |
|---|---|
| [src/main.ts](src/main.ts) | Start: settings, bot, web, the schedule |
| [src/cycle.ts](src/cycle.ts) | One round and its steps |
| [src/collect.ts](src/collect.ts), [src/fetchers.ts](src/fetchers.ts), [src/http.ts](src/http.ts) | Reading sources, one reader per source type, guarded requests |
| [src/stories.ts](src/stories.ts), [src/twins.ts](src/twins.ts) | Storing articles, joining the same event |
| [src/ai.ts](src/ai.ts) | Translating, rating, checking facts, daily limits |
| [src/score.ts](src/score.ts), [src/taste.ts](src/taste.ts), [src/keywords.ts](src/keywords.ts) | Who gets an alert: score, votes, keywords |
| [src/notify.ts](src/notify.ts), [src/telegram.ts](src/telegram.ts), [src/briefing.ts](src/briefing.ts), [src/commands.ts](src/commands.ts) | Telegram: alerts, briefing, commands |
| [src/discuss.ts](src/discuss.ts), [src/keypoints.ts](src/keypoints.ts) | Hacker News discussion, main points of the article |
| [src/db.ts](src/db.ts), [src/search.ts](src/search.ts), [src/backup.ts](src/backup.ts) | Database, search, daily copy |
| [src/tuning.ts](src/tuning.ts), [src/owner.ts](src/owner.ts), [src/visitors.ts](src/visitors.ts) | The owner's changes, sign-in, readers' marks |
| [src/web/](src/web/) | Web server: pages, filters, Settings, RSS, API, MCP |
| [web/](web/) | The React app: pages in `web/app`, components in `web/components` |
| [cloudflare/](cloudflare/) | The Pages site and the Worker in front of the server |
| [deploy/](deploy/) | Deploy script, systemd units, backup script |
| [test/](test/) | Tests, one file per module |
| [config.yaml](config.yaml), [sources.yaml](sources.yaml) | Thresholds, AI services, the list of sources |

---

## Tiếng Việt

News Radar gom tin về lỗ hổng, AI, công nghệ và ưu đãi cho dân công nghệ từ 40 luồng tin, gộp các bài cùng một sự kiện thành một tin, viết tiêu đề và tóm tắt tiếng Việt, chấm mỗi tin từ 1 đến 5, rồi báo vài tin khẩn về Telegram của bạn. Trang web chứa mọi tin, có lọc và tìm kiếm.

Radar chạy 24/24 trên một máy chủ nhỏ và không tốn đồng nào để vận hành.

- Web đang chạy: <https://tinradar.pages.dev> (không cần đăng nhập, ai có link cũng xem được)
- Tài liệu thiết kế: [đặc tả](docs/superpowers/specs/2026-12-20-news-radar-design.md), [kế hoạch giai đoạn 1](docs/superpowers/plans/2026-12-20-news-radar-phase-1.md), [kế hoạch giai đoạn 2](docs/superpowers/plans/2026-12-21-news-radar-phase-2.md), [ghi chú sản phẩm](PRODUCT.md), [giao diện web](DESIGN.md)

Tài liệu trong `docs/`, chú thích trong `config.yaml` và `sources.yaml`, cùng mọi câu chữ của bot và web đều bằng tiếng Việt. Mã và chú thích trong mã bằng tiếng Anh.

### Mục lục

1. [Radar làm gì](#radar-làm-gì)
2. [Cách hoạt động](#cách-hoạt-động)
3. [Nguồn tin](#nguồn-tin)
4. [Cài đặt](#cài-đặt)
5. [Trang web](#trang-web)
6. [Bot Telegram và trang Cài đặt](#bot-telegram-và-trang-cài-đặt)
7. [RSS, API và MCP](#rss-api-và-mcp)
8. [Chỉnh trong file](#chỉnh-trong-file)
9. [Máy chủ](#máy-chủ)
10. [Chi phí](#chi-phí)
11. [Sao lưu và khôi phục](#sao-lưu-và-khôi-phục)
12. [Phát triển](#phát-triển)
13. [Bố cục mã](#bố-cục-mã)

### Radar làm gì

| Phần | Bạn có gì |
|---|---|
| Bốn mục | Lỗ hổng, AI, Công nghệ, Ưu đãi (credit cloud và AI, phần mềm, công cụ dev, khóa học, VPS, tên miền). Không nhận game và đồ vật lý |
| Mỗi sự kiện một tin | Nhiều nguồn đưa cùng một sự kiện thì gộp thành một tin, có liệt kê từng bài |
| Tiếng Việt | Tiêu đề, tóm tắt 2 đến 3 câu và lý do chấm điểm, do AI viết. Bài gốc luôn cách một lần bấm |
| Chấm điểm | Mức quan trọng từ 1 đến 5. Tin 1 và 2 điểm không hiện trong danh sách, trừ khi bạn bật lên |
| Dữ kiện | Mã CVE; với ưu đãi là giá trị, mã, ngày hết hạn và vùng áp dụng. Dữ kiện không có trong bài gốc bị bỏ |
| Telegram | Báo ngay tin vượt ngưỡng, mỗi ngày một bản tin, và nút 👍 👎 để radar học |
| Web | Tổng quan, danh sách có lọc và tìm kiếm, trang từng tin, tình trạng từng nguồn, Cài đặt cho chủ radar |
| Thêm cho tin quan trọng | Ý chính của bài (3 đến 5 ý) và tóm tắt thảo luận trên Hacker News |
| Cho chương trình khác | RSS, API JSON và máy chủ MCP, chỉ đọc |

### Cách hoạt động

```
40 nguồn ──> lấy tin ──> SQLite ──> AI (dịch, chấm điểm) ──> gộp tin trùng ──> tính điểm ──> Telegram
                            │
                            └──> máy chủ web (Hono, cổng 4600) ──> đường hầm ──> Cloudflare ──> trình duyệt
```

Một chương trình Node.js ([src/main.ts](src/main.ts)) làm tất cả. Mỗi phút nó chạy một vòng ([src/cycle.ts](src/cycle.ts)). Một vòng gồm các bước dưới đây, theo đúng thứ tự; bước nào lỗi thì được ghi lại, các bước còn lại vẫn chạy.

1. **Lấy tin.** Mỗi nguồn được đọc theo lịch riêng (10, 15 hoặc 60 phút một lần). Luồng tin không đổi thì bỏ qua nhờ `ETag`. Sau mỗi lần lỗi, thời gian chờ tăng gấp đôi; từ lần hỏng thứ ba liên tiếp nguồn mới bị coi là lỗi, và bot sẽ báo nếu nó cứ lỗi mãi. Bài có link đã biết thì nhập vào tin sẵn có.
2. **Gắn nhãn.** Tin có từ khóa đang theo dõi hoặc đang chặn được đánh dấu.
3. **Gửi.** Cái gì đang chờ thì gửi lên Telegram. Bước này chạy trước bước AI nên tin khẩn không phải chờ AI: một lỗ hổng mới vào danh sách đang bị khai thác của CISA được báo ngay.
4. **AI.** Tin được gửi cho AI theo lô, mỗi lô tối đa 10 tin. Lô đi khi đầy, hoặc sau 5 phút (lỗ hổng, ưu đãi) hay 20 phút (AI, công nghệ). Các dịch vụ trong `config.yaml` được thử từ trên xuống, mỗi dịch vụ trong hạn mức ngày của nó. Lô lỗi thì chia đôi (10, 5, 2, 1). Có câu trả lời rồi, hai tin kể cùng một sự kiện sẽ được gộp ([src/twins.ts](src/twins.ts)).
5. **Gắn nhãn** lần nữa, vì tiêu đề tiếng Việt có thể chứa từ mà tiêu đề gốc không có.
6. **Tính điểm.** `điểm = mức quan trọng × 2 + độ tin cậy của nguồn (1 đến 3) + số nguồn khác cùng đưa (tối đa 3)`. Tin đạt ngưỡng của mục mình thì vào hàng chờ gửi Telegram, tin có từ khóa theo dõi cũng vậy. 👍 và 👎 của bạn cộng hoặc trừ tối đa 2 điểm. Tin chờ AI quá 30 phút thì được tính với mức quan trọng 3.
7. **Bản tin.** Mỗi ngày một lần, vào giờ bạn chọn, 8 tin hay nhất của 24 giờ qua được xếp thành một tin nhắn.
8. **Gửi** lần nữa.
9. **Thảo luận.** Radar tìm xem Hacker News nói gì về tin. Chủ đề từ 30 bình luận trở lên được AI tóm tắt, tối đa 12 tin mỗi ngày.
10. **Ý chính.** Mỗi vòng, radar đọc bài gốc của một tin quan trọng và viết 3 đến 5 ý, tối đa 60 lượt mỗi ngày.

Vài điều nên biết:

- **Lần chạy đầu không báo gì.** Radar chỉ lưu những gì các luồng tin đang có. Từ đó trở đi chỉ tin mới mới được báo.
- **Chỉ một bản được chạy.** Chương trình khóa cơ sở dữ liệu, nên bản thứ hai sẽ dừng thay vì gửi mọi thứ hai lần.
- **Không có khóa AI** thì tin giữ nguyên tiếng gốc và được tính với mức quan trọng 3.
- **Tin cũ bị xóa sau 90 ngày** (`retention_days`), trừ tin người đọc đã lưu.
- **Dữ liệu** là một file SQLite, `data/radar.db`. Tìm kiếm dùng SQLite FTS5 và không phân biệt dấu, nên gõ "lo hong" vẫn ra "Lỗ hổng".
- **Việc tải trang được chặn kỹ.** Địa chỉ gõ vào trang Cài đặt không thể chạm tới mạng nội bộ; việc kiểm tra nằm ngay trên kết nối.

### Nguồn tin

Cả 40 nguồn nằm trong [sources.yaml](sources.yaml). Radar chỉ nhận nguồn đông người đọc.

| Mục | Nguồn |
|---|---|
| Lỗ hổng (11) | CISA KEV, GitHub Advisories, BleepingComputer, The Hacker News, Krebs on Security, SANS ISC, SecurityWeek, Aikido, The Record, CyberScoop, Dark Reading |
| AI (8) | OpenAI, Google DeepMind, Hugging Face, HF Daily Papers, Simon Willison, The Decoder, The Verge, MIT Technology Review |
| Công nghệ (8) | Hacker News, TechCrunch, GitHub Changelog, InfoQ, Cloudflare, Ars Technica, GitHub Trending, một kênh Telegram công khai |
| Ưu đãi (13) | OzBargain (4 luồng), V2EX Deals, model miễn phí trên OpenRouter, Vercel, Cloudflare Changelog, AWS, Google Developers, 9to5Google, Slickdeals, một kênh Telegram công khai |

Các loại nguồn: `rss`, `cisa_kev`, `github_advisories`, `hf_papers`, `openrouter_free`, `github_trending`, `telegram_public`. Mỗi nguồn có độ tin cậy 1 (cộng đồng), 2 (báo uy tín hoặc tin đã qua bình chọn) hoặc 3 (chính thức), và có thể có `block` (bỏ bài có các từ này trong tiêu đề) hoặc `only` (chỉ nhận bài có các từ này trong tiêu đề).

### Cài đặt

Cần Node.js 24 trở lên.

1. Cài thư viện: `npm install`
2. Chạy thử, không cần khóa nào: `npm run dry-run`. Lệnh này đọc luồng tin thật một lượt rồi in tình trạng từng nguồn, không gửi và không lưu gì.
3. Chép `.env.example` thành `.env`.
4. Tạo bot: nhắn `/newbot` cho [@BotFather](https://t.me/BotFather), chép token vào `TELEGRAM_BOT_TOKEN`.
5. Tạo khóa miễn phí tại [console.groq.com](https://console.groq.com), chép vào `GROQ_API_KEY`. Khóa Gemini không bắt buộc.
6. Chạy `npm run build`, rồi `npm start`. Nhắn `/start` cho bot để lấy ID chat, điền vào `TELEGRAM_CHAT_ID`, rồi chạy `npm start` lần nữa.

Sau đó mở <http://localhost:4600>. Xem trang Limits trong tài khoản Groq và sửa hạn mức trong `config.yaml` cho khớp.

| Biến trong `.env` | Ý nghĩa |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token lấy từ @BotFather. Bắt buộc |
| `TELEGRAM_CHAT_ID` | Chat của bạn. Bot không trả lời ai khác |
| `GROQ_API_KEY` | Dịch vụ AI thứ nhất |
| `GEMINI_API_KEY` | Dịch vụ AI thứ hai, không bắt buộc. Phần Ý chính của bài chỉ dùng dịch vụ cuối danh sách trong `config.yaml`, tức dịch vụ này |
| `WEB_URL` | Chỉ điền trên máy chủ: địa chỉ công khai. Có giá trị thì ai có link cũng xem được web |

| Lệnh | Việc |
|---|---|
| `npm start` | Chạy radar và web |
| `npm run dry-run` | Một vòng với luồng tin thật, không gửi và không lưu gì |
| `npm run build` | Dựng ứng dụng web vào `dist/web` |
| `npm test` | Dựng ứng dụng web rồi chạy toàn bộ test |
| `npm run check` | Kiểm tra kiểu, rồi chạy toàn bộ test |

### Trang web

Các trang: **Tin** (`/tin`, danh sách), **Tổng quan** (`/tong-quan`), trang một tin (`/s/<số>`), **Tình trạng** (`/status`, tình trạng của radar) và **Cài đặt** (`/cai-dat`, chỉ chủ radar). Trình duyệt phải bật JavaScript.

- **Tổng quan** cho xem số tin 24 giờ, biểu đồ 14 ngày, tin nổi bật, ưu đãi sắp hết hạn và tình trạng nguồn.
- **Các bộ lọc cộng dồn:** mục, ngày, lọc nhanh và nguồn. Số bên cạnh là số tin sẽ hiện nếu bấm vào. Bấm lại để bỏ. Ô tìm kiếm luôn tìm trong mọi tin.
- **Lọc nhanh:** đang nóng, quan trọng, đang bị khai thác, có mã, sắp hết hạn, đã báo Telegram, đã lưu.
- **Đang nóng** xếp tin 3 ngày qua theo số nguồn cùng đưa, rồi tới số điểm trên Hacker News (từ 100 điểm trở lên thì một nguồn cũng tính).
- **Dải lịch** trên danh sách lọc theo ngày. Số nhỏ là số tin của ngày đó.
- **Tin đã lưu và đã đọc** là riêng của từng trình duyệt (mỗi địa chỉ mạng mở được tối đa 50 trình duyệt mới một ngày), mất khi xóa cookie hoặc không mở web quá 90 ngày. Tin đã lưu không bị xóa sau 90 ngày.
- **Lá cờ** dưới giờ đăng nghĩa là tin được chấm 4/5; cờ đỏ là 5/5.
- **Tin nhỏ** (1/5 hoặc 2/5) không hiện. Bật công tắc **Tin nhỏ** để xem. Tìm kiếm và mục Đã lưu luôn hiện mọi tin.
- **Trang một tin** có tiêu đề gốc, tóm tắt, ý chính, lý do chấm điểm, dữ kiện, từng nguồn đưa tin, cộng đồng nói gì và tin liên quan.
- Trang đang mở tự xem có tin mới mỗi 5 phút và hiện nút để tải.
- `Ctrl K` mở bảng đi nhanh tới trang, mục, nguồn hoặc đổi màu nền.
- Phím tắt trên màn hình rộng: `/` tìm kiếm, `j` và `k` chuyển tin, `s` lưu, `Esc` đóng tin.

### Bot Telegram và trang Cài đặt

Bot chỉ trả lời chủ radar. Đổi xong có hiệu lực ngay, không cần đưa mã lên lại.

| Lệnh | Việc |
|---|---|
| `/start`, `/stats` | Số tin, hạn mức AI đã dùng, nguồn đang lỗi |
| `/web` | Địa chỉ web |
| `/bantin` | Bản tin 24 giờ qua. Bot cũng tự gửi mỗi ngày lúc 7:00 |
| `/theodoi claude code` | Báo ngay mọi tin mới có từ khóa trong tiêu đề, không xét điểm |
| `/chan crypto` | Ẩn mọi tin có từ khóa trong tiêu đề, cả trên web lẫn thông báo |
| `/bo crypto`, `/tukhoa` | Bỏ một từ khóa; xem các từ khóa |
| `/sothich` | Radar học được gì từ 👍 👎 |
| `/caidat` | Link đăng nhập trang Cài đặt, dùng một lần trong 10 phút |

- **Cài đặt** (`/cai-dat`) chỉnh được từ khóa, ngưỡng báo, giờ gửi bản tin, việc học từ đánh giá, bật tắt nguồn và thêm nguồn RSS hoặc kênh Telegram công khai. Phiên đăng nhập kéo dài 30 ngày; bấm Đăng xuất là thoát ở mọi trình duyệt.
- **Từ khóa** khớp nguyên từ, có phân biệt dấu, so với cả tiêu đề gốc lẫn tiêu đề tiếng Việt.
- **Học từ đánh giá:** từ 3 lần nghiêng về một phía cho cùng một nguồn hoặc cùng một tên trong tiêu đề, radar cộng hoặc trừ tối đa 2 điểm cho tin tương tự. Tin 5/5 và lỗ hổng CISA KEV không bao giờ bị trừ.
- Những gì chỉnh ở đây nằm trong cơ sở dữ liệu và được ưu tiên hơn `config.yaml`, `sources.yaml`.

### RSS, API và MCP

Mở cho mọi người, chỉ đọc, không cần khóa.

- **RSS:** `/rss.xml`, thêm bộ lọc như trên danh sách, ví dụ `/rss.xml?cat=security` hoặc `/rss.xml?view=hot`.
- **API:** `/api/stories` nhận `cat`, `view`, `q`, `day`, `source`, `sort` và `page`. Từng tin ở `/api/stories/<số>`.
- **MCP** cho trợ lý AI: `/mcp` (Streamable HTTP) với ba công cụ `search_news`, `get_story` và `get_highlights`. Ví dụ: `claude mcp add --transport http news-radar https://tinradar.pages.dev/mcp`

### Chỉnh trong file

| Muốn đổi | Sửa |
|---|---|
| Ngưỡng báo, từ khóa, giờ bản tin, bật tắt nguồn | Trang Cài đặt |
| Ngưỡng mặc định | `thresholds` trong `config.yaml` (tăng để bớt tin) |
| Thời gian giữ tin | `retention_days` trong `config.yaml` |
| Danh sách nguồn có sẵn | `sources.yaml` |
| Bỏ hoặc chỉ nhận bài theo từ trong tiêu đề của một nguồn | `block` hoặc `only` của nguồn đó trong `sources.yaml` |
| Cổng web | `web.port` trong `config.yaml` |
| Dịch vụ AI, model và hạn mức ngày | `ai.providers` trong `config.yaml`. Dịch vụ nào có API kiểu OpenAI cũng dùng được |

Sửa file xong thì chạy `bash deploy/deploy.sh`.

### Máy chủ

Radar nằm ở `/opt/news-radar` trên một máy Oracle Cloud, chạy bằng dịch vụ systemd `news-radar`, tự bật lại khi lỗi hoặc khi máy khởi động lại. Các lệnh dưới dùng tên SSH `radar-oracle`.

**Đừng chạy `npm start` trên máy cá nhân khi máy chủ đang chạy.** Tin sẽ báo trùng.

| Việc | Lệnh |
|---|---|
| Đưa mã, `config.yaml` hoặc `sources.yaml` mới lên | `bash deploy/deploy.sh` (Git Bash) |
| Xem nhật ký | `ssh radar-oracle "sudo journalctl -u news-radar -n 50"` |
| Xem còn chạy không | `ssh radar-oracle "systemctl status news-radar"` |

Lệnh đưa lên dựng ứng dụng web trên máy bạn, gửi file đi và khởi động lại dịch vụ. Nó không đụng tới `.env` và dữ liệu trên máy chủ.

**Địa chỉ web** cố định và miễn phí. `tinradar.pages.dev` ([cloudflare/pages/](cloudflare/pages/)) chuyển yêu cầu cho Worker `tin` ([cloudflare/](cloudflare/)), Worker rồi chuyển qua đường hầm `news-radar-tunnel` tới cổng 4600. Máy chủ không mở cổng nào ra Internet.

- Khóa đường hầm nằm trong `/opt/news-radar/tunnel.env`, chỉ có trên máy chủ. Dựng lại máy thì lấy khóa mới bằng `npx cf tunnels token get <ID đường hầm>`.
- Sửa Worker thì chạy trong thư mục `cloudflare`: `npm install` một lần, rồi `npm run deploy`.
- Sửa file trong `cloudflare/pages/site` thì chạy trong thư mục `cloudflare`: `npx wrangler pages deploy pages/site --project-name tinradar --branch main` (lần đầu chạy `npx wrangler login`).
- Mỗi trang mở ra tính 2 lượt (Pages và Worker) vào hạn mức 100.000 lượt mỗi ngày. Trang gốc `/` và `robots.txt` là file tĩnh nên không tốn lượt: `/` chỉ chuyển người đọc sang `/tin`, còn bot dừng ở đó. Vì vậy link trong web luôn trỏ tới `/tin`, đừng trỏ về `/`. `_worker.js` chặn bot ở các trang còn lại, trừ `/rss.xml`, `/api/stories` và `/mcp`.
- Đổi tên miền riêng thì gắn vào Worker trên trang Cloudflare và sửa `WEB_URL` trong `.env` trên máy chủ. Bot sẽ báo địa chỉ mới.
- Phần nối Worker với đường hầm (Workers VPC) đang là bản thử nghiệm miễn phí của Cloudflare.

### Chi phí

**0 đồng.** Kiểm tra ngày 22/12/2026.

- **Oracle:** một máy và một ổ đĩa, nằm trong mức Always Free. Dùng quá mức đó có thể bị tính tiền, nên đừng tăng cấu hình, đừng tạo thêm máy, ổ đĩa hay bản sao lưu ổ đĩa.
- **Cloudflare:** gói Free. Hết 100.000 lượt thì web hiện trang tạm nghỉ (`404.html`) tới 7 giờ sáng, không tính tiền. Đừng bật Workers Paid.
- **Gemini và Groq:** hạng miễn phí, chưa bật thanh toán. Đừng thêm thẻ. `config.yaml` còn chặn cứng số lượt và token mỗi ngày.

### Sao lưu và khôi phục

Mỗi ngày lúc 10:17 (giờ Việt Nam) radar chép cơ sở dữ liệu vào `data/backups` và giữ 7 bản. Lúc 10:40 bản mới nhất được đưa vào thư mục `NewsRadar` trên Google Drive, ở đó giữ 14 bản. Lỗi thì bot báo. Chạy ngay: `ssh radar-oracle "sudo systemctl start news-radar-backup"`.

Khôi phục (thay ngày cho đúng bản cần lấy):

```bash
ssh radar-oracle
sudo systemctl stop news-radar
cd /opt/news-radar
sudo -u radar /opt/rclone/rclone --config drive/rclone.conf copy gdrive:NewsRadar/radar-2026-12-21.db /tmp/khoi-phuc
sudo mv data/radar.db data/radar.db.cu
sudo rm -f data/radar.db-wal data/radar.db-shm
sudo install -o radar -g radar -m 600 /tmp/khoi-phuc/radar-2026-12-21.db data/radar.db
sudo systemctl start news-radar
```

File `.env` và `tunnel.env` không nằm trong bản sao lưu. Hãy giữ bản `.env` trên máy cá nhân.

### Phát triển

- `npm run check` chạy kiểm tra kiểu và toàn bộ test. Test không gọi mạng thật.
- Phần máy chủ là TypeScript do Node.js chạy thẳng, không cần bước dựng.
- Giao diện web là ứng dụng React trong thư mục `web/`. `npm run build` dựng nó vào `dist/web`; `npm test` và `deploy/deploy.sh` tự chạy bước này. Chạy `npm start` mà chưa dựng thì web không có giao diện.
- Cách dựng một dashboard tương tự cho dự án khác: [docs/khuon-dashboard.md](docs/khuon-dashboard.md).

Dùng Node.js 24, TypeScript, SQLite (better-sqlite3), Hono, grammY, croner và zod ở máy chủ; React 19, Vite, Tailwind CSS 4, Motion và lucide ở trình duyệt; Vitest để test. Một số thành phần giao diện trong `web/components` và `web/lib` chép từ beUI theo giấy phép MIT ([web/components/LICENSE-beui.txt](web/components/LICENSE-beui.txt)).

### Bố cục mã

| Đường dẫn | Chứa gì |
|---|---|
| [src/main.ts](src/main.ts) | Khởi động: cấu hình, bot, web, lịch chạy |
| [src/cycle.ts](src/cycle.ts) | Một vòng và các bước của nó |
| [src/collect.ts](src/collect.ts), [src/fetchers.ts](src/fetchers.ts), [src/http.ts](src/http.ts) | Đọc nguồn, mỗi loại nguồn một bộ đọc, yêu cầu mạng có chặn |
| [src/stories.ts](src/stories.ts), [src/twins.ts](src/twins.ts) | Lưu bài, gộp các bài cùng sự kiện |
| [src/ai.ts](src/ai.ts) | Dịch, chấm điểm, kiểm dữ kiện, hạn mức ngày |
| [src/score.ts](src/score.ts), [src/taste.ts](src/taste.ts), [src/keywords.ts](src/keywords.ts) | Tin nào được báo: điểm, đánh giá, từ khóa |
| [src/notify.ts](src/notify.ts), [src/telegram.ts](src/telegram.ts), [src/briefing.ts](src/briefing.ts), [src/commands.ts](src/commands.ts) | Telegram: thông báo, bản tin, lệnh |
| [src/discuss.ts](src/discuss.ts), [src/keypoints.ts](src/keypoints.ts) | Thảo luận trên Hacker News, ý chính của bài |
| [src/db.ts](src/db.ts), [src/search.ts](src/search.ts), [src/backup.ts](src/backup.ts) | Cơ sở dữ liệu, tìm kiếm, bản sao hằng ngày |
| [src/tuning.ts](src/tuning.ts), [src/owner.ts](src/owner.ts), [src/visitors.ts](src/visitors.ts) | Thay đổi của chủ radar, đăng nhập, dấu của người đọc |
| [src/web/](src/web/) | Máy chủ web: trang, bộ lọc, Cài đặt, RSS, API, MCP |
| [web/](web/) | Ứng dụng React: trang trong `web/app`, thành phần trong `web/components` |
| [cloudflare/](cloudflare/) | Trang Pages và Worker đứng trước máy chủ |
| [deploy/](deploy/) | Lệnh đưa lên, các unit systemd, lệnh sao lưu |
| [test/](test/) | Test, mỗi module một file |
| [config.yaml](config.yaml), [sources.yaml](sources.yaml) | Ngưỡng, dịch vụ AI, danh sách nguồn |
