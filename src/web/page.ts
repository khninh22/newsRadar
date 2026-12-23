import { html, raw } from 'hono/html';
import type { Category } from '../types.ts';
import type { Filter, Theme } from './filter.ts';
import type { Settings } from './settings.ts';
import type { Detail, Digest, Menu, Overview, Status, StoryList, WayOut } from './queries.ts';

interface Common {
  title: string;
  /** Changes with every release, so that an open tab knows it is out of date. */
  version: string;
  now: number;
  filter: Filter;
  counts: Record<Category, number>;
  menu: Menu;
  theme: Theme;
  summaries: boolean;
  /** Signed in with the link from the bot. */
  owner: boolean;
}

/** Everything the browser needs to draw one address. */
export type PageData = Common &
  (
    | { page: 'list'; list: StoryList; digest: Digest; waysOut: WayOut[] }
    | { page: 'detail'; list: StoryList; digest: Digest; story: Detail }
    | { page: 'overview'; overview: Overview; digest: Digest; status: Status }
    | { page: 'status'; status: Status }
    | { page: 'settings'; settings: Settings | null }
    | { page: 'missing' }
  );

/** The page around the app. Its data comes along as text that cannot end the script element early. */
export function shell(data: PageData, nonce: string) {
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return html`<!doctype html>
<html lang="vi" data-theme="${data.theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csp-nonce" content="${nonce}">
<title>${data.title} · News Radar</title>
<link rel="stylesheet" href="/assets/app.css?v=${data.version}">
<link rel="alternate" type="application/rss+xml" title="News Radar" href="/rss.xml">
<link rel="icon" href="/assets/icon.svg?v=${data.version}" type="image/svg+xml">
<script id="page" type="application/json">${raw(json)}</script>
<script type="module" src="/assets/app.js?v=${data.version}"></script>
</head>
<body><div id="app"></div><noscript>News Radar cần JavaScript để hiện tin. Hãy bật JavaScript rồi tải lại trang.</noscript></body>
</html>`;
}
