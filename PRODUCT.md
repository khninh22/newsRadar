# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One Vietnamese tech person first, then a small group of friends, possibly the public later. They work with AI tools and cloud services, prefer to read news in Vietnamese, and used to follow X every day by hand to find deals. They open the web on a phone and on a computer. They want to know quickly what is new, what is dangerous and what is worth claiming before it ends.

## Product Purpose

News Radar collects news from large, trusted sources around the clock, joins articles about the same event into one story, translates title and summary to Vietnamese, rates importance from 1 to 5, and shows everything on one web page. Telegram sends only the few urgent things; the web holds all of it. Success: the reader stops checking X and the source sites by hand.

## Positioning

Four kinds of tech news that are normally followed in separate places (vulnerabilities, AI, tech, deals for tech people) are merged per event, in Vietnamese, with a link to each original and with the reason for the rating.

## Operating Context

- Feeds are read every 10 to 15 minutes. New stories arrive all day.
- Vulnerabilities carry a CVE and may be marked as exploited in the wild according to CISA.
- Deals may carry a value, a code, an expiry day and a region.
- Stories are removed after 90 days unless saved.

## Capabilities and Constraints

- Views: all, four categories, hot (several sources or a lively discussion), important, exploited, has a code, ending soon, alerted on Telegram, saved. Search, time range, sort, per source filter, show or hide summaries, show or hide expired deals.
- Story page: original title, summary, the main points of the article for important news, reason, facts, every source, what the Hacker News community says, related stories, save, previous and next.
- Anyone with the link can read without signing in. Saved and read marks belong to each browser.
- Only the owner signs in, with a one-time link from the Telegram bot, to change settings: keywords to watch or block, alert thresholds, the daily briefing, learning from 👍👎, and sources on, off or added. Changes work at once.
- Telegram also sends one briefing a day.
- The same stories are open to other programs as RSS, a JSON API and an MCP server, read only.
- The Hono server sends the data of each page; a React app built with Vite draws it. JavaScript is required: without it the page only asks to turn it on. The content security policy allows only files of this site: no inline script, styles only from this site or with the nonce of the page, no outside images or fonts.
- Free to operate. No games and no physical goods.
- Stories have no pictures.

## Brand Commitments

- The name is News Radar. The interface is in Vietnamese, in short everyday words.
- On 2026-12-23 the user chose the clean dashboard look of PaceUI (one ground, cards with hairlines, one blue accent, compact menu) and approved it. The user liked how clean the freebie-radar project looks. The user rejected the earlier looks of this web as ugly, not full enough and not compact enough, and asked for tidy bars.

## Evidence on Hand

Real stories only, from the live database. No invented stories, numbers or testimonials.

## Product Principles

Working assumptions, not yet confirmed by the user.

1. The newest and the most serious thing is visible without scrolling or clicking.
2. A mark appears only when it changes what the reader does: exploited, important, ending, code.
3. The original source is always one click away.
4. Phone and computer get the same functions.

## Accessibility & Inclusion

Working target: WCAG 2.2 AA, full keyboard use on a computer, light and dark following the device unless the reader chooses.
