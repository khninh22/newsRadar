<div align="center">

<img src="docs/images/logo.png" width="96" height="96" alt="News Radar">

# News Radar

**Vulnerabilities, AI, tech news and deals for tech people, one story per event, in Vietnamese**

40 sources · 4 categories · importance rated 1 to 5 · urgent news on Telegram · free to run

**English** · [Tiếng Việt](README.vi.md)

<img alt="Node.js 24+" src="https://img.shields.io/badge/Node.js-%E2%89%A524-339933?logo=nodedotjs&logoColor=white"> <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white"> <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white"> <img alt="SQLite" src="https://img.shields.io/badge/SQLite-FTS5-003B57?logo=sqlite&logoColor=white"> <img alt="RSS, API, MCP" src="https://img.shields.io/badge/RSS%20%C2%B7%20API%20%C2%B7%20MCP-open-2563EB"> <img alt="Last commit" src="https://img.shields.io/github/last-commit/khninh22/newsRadar?color=2563EB">

**[Open the live site →](https://tinradar.pages.dev)**

</div>

<p align="center"><img src="docs/images/overview.png" width="900" alt="News Radar"></p>

News Radar collects news about vulnerabilities, AI, technology and deals for tech people from 40 feeds, joins articles about the same event into one story, writes a Vietnamese title and summary, rates each story from 1 to 5, and sends the few urgent ones to your Telegram. A web page holds everything, with filters and search.

It runs around the clock on one small server and costs nothing to operate.

- Live web: <https://tinradar.pages.dev> (no sign-in, anyone with the link can read)
- Design documents: [specification](docs/superpowers/specs/2026-12-20-news-radar-design.md), [phase 1 plan](docs/superpowers/plans/2026-12-20-news-radar-phase-1.md), [phase 2 plan](docs/superpowers/plans/2026-12-21-news-radar-phase-2.md), [product notes](PRODUCT.md), [look of the web](DESIGN.md)

The documents under `docs/`, the comments in `config.yaml` and `sources.yaml`, and everything the bot and the web say are in Vietnamese. Code and code comments are in English.

## Contents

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

## What it does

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

## How it works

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

## Sources

All 40 are listed in [sources.yaml](sources.yaml). Only sources with many readers are taken.

| Category | Sources |
|---|---|
| Vulnerabilities (11) | CISA KEV, GitHub Advisories, BleepingComputer, The Hacker News, Krebs on Security, SANS ISC, SecurityWeek, Aikido, The Record, CyberScoop, Dark Reading |
| AI (8) | OpenAI, Google DeepMind, Hugging Face, HF Daily Papers, Simon Willison, The Decoder, The Verge, MIT Technology Review |
| Tech (8) | Hacker News, TechCrunch, GitHub Changelog, InfoQ, Cloudflare, Ars Technica, GitHub Trending, one public Telegram channel |
| Deals (13) | OzBargain (4 feeds), V2EX Deals, OpenRouter free models, Vercel, Cloudflare Changelog, AWS, Google Developers, 9to5Google, Slickdeals, one public Telegram channel |

Source types: `rss`, `cisa_kev`, `github_advisories`, `hf_papers`, `openrouter_free`, `github_trending`, `telegram_public`. Each source has a trust of 1 (community), 2 (trusted press or voted news) or 3 (official), and may carry `block` (skip titles with these words) or `only` (take only titles with these words).

## Install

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

## The web

<p align="center"><img src="docs/images/news.png" width="900" alt="The list of news beside the highlights"></p>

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

## The Telegram bot and the Settings page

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

## RSS, API and MCP

Open to everyone, read only, no key.

- **RSS:** `/rss.xml`, with the same filters as the list, for example `/rss.xml?cat=security` or `/rss.xml?view=hot`.
- **API:** `/api/stories` takes `cat`, `view`, `q`, `day`, `source`, `sort` and `page`. One story is at `/api/stories/<number>`.
- **MCP** for AI assistants: `/mcp` (Streamable HTTP) with three tools, `search_news`, `get_story` and `get_highlights`. Example: `claude mcp add --transport http news-radar https://tinradar.pages.dev/mcp`

## Settings in files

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

## The server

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

## Cost

**Nothing.** Checked on 22 December 2026.

- **Oracle:** one machine and one disk, within the Always Free amount. Anything above that amount can be billed, so do not raise the shape, and do not add machines, disks or disk backups.
- **Cloudflare:** the Free plan. When 100,000 requests are used up, the web shows a resting page (`404.html`) until 7:00 in the morning, and nothing is charged. Do not turn on Workers Paid.
- **Gemini and Groq:** free tiers, without billing. Do not add a card. `config.yaml` also caps requests and tokens a day.

## Backup and restore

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

## Development

- `npm run check` runs the type check and every test. Tests never call the real network.
- The server is TypeScript that Node.js runs directly, without a build step.
- The web is a React app in `web/`. `npm run build` builds it into `dist/web`; `npm test` and `deploy/deploy.sh` do this by themselves. With `npm start` before a build, the web has no interface.
- How to build a similar dashboard for another project: [docs/khuon-dashboard.md](docs/khuon-dashboard.md).

Built with Node.js 24, TypeScript, SQLite (better-sqlite3), Hono, grammY, croner and zod on the server; React 19, Vite, Tailwind CSS 4, Motion and lucide in the browser; Vitest for tests. Some interface components in `web/components` and `web/lib` are copied from beUI under the MIT licence ([web/components/LICENSE-beui.txt](web/components/LICENSE-beui.txt)).

## Layout of the code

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
