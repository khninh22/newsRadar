import { html } from 'hono/html';
import { CATEGORIES, type Category, DAY, HOUR, MINUTE } from '../types.ts';
import { dayOf, type Detail, type Digest, type Filter, filterQuery, type getWaysOut, type Menu, moveDay, type Status, STRIP_DAYS, type Story, type StoryList, type View } from './queries.ts';

type Html = ReturnType<typeof html>;

const NAMES: Record<Category, string> = { security: 'Lỗ hổng', ai: 'AI', tech: 'Công nghệ', deal: 'Ưu đãi' };
const VIEW_NAMES: Record<View, string> = {
  important: 'Quan trọng',
  exploited: 'Đang bị khai thác',
  code: 'Có mã giảm giá',
  ending: 'Sắp hết hạn',
  alerted: 'Đã báo Telegram',
  saved: 'Đã lưu',
};
/** The list. The bare address `/` is a free static page on the web (cloudflare/pages/site), so no page links there. */
export const HOME = '/tin';
export const THEMES = ['auto', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
const THEME_NAMES: Record<Theme, string> = { auto: 'Theo máy', light: 'Sáng', dark: 'Tối' };

const vn = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...options });
const fullTime = vn({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Deal expiry is stored as the UTC midnight that ends its last day. */
const lastDay = vn({ timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
const number = new Intl.NumberFormat('vi-VN');
const clock = vn({ hour: '2-digit', minute: '2-digit' });

const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const WEEKDAYS_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** The parts of a date such as 2026-12-21. Vietnamese tear-off calendars print Sundays red and Saturdays blue. */
function dateParts(day: string) {
  const [, month, date] = day.split('-').map(Number) as [number, number, number];
  const weekday = new Date(day).getUTCDay();
  return { month, date, name: WEEKDAYS[weekday], short: WEEKDAYS_SHORT[weekday] };
}

export function ago(time: number, now: number): string {
  const gap = Math.max(0, now - time);
  if (gap < MINUTE) return 'vừa xong';
  if (gap < HOUR) return `${Math.floor(gap / MINUTE)} phút trước`;
  if (gap < DAY) return `${Math.floor(gap / HOUR)} giờ trước`;
  return `${Math.floor(gap / DAY)} ngày trước`;
}

function timeLeft(expiresAt: number, now: number): string {
  if (expiresAt <= now) return 'đã hết hạn';
  const days = Math.floor((expiresAt - now) / DAY);
  return days < 1 ? 'hết hạn trong hôm nay' : `còn ${days} ngày`;
}

const timeTag = (time: number, now: number) => html`<time datetime="${new Date(time).toISOString()}" title="${fullTime.format(time)}">${ago(time, now)}</time>`;
const label = (category: Category) => html`<span class="cat cat-${category}">${NAMES[category]}</span>`;
const language = (text: string) => (/\p{Script=Han}/u.test(text) ? 'zh' : 'en');

const ICONS = {
  alerted: html`<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7 2.500 7h-17S6 15 6 9M10 20a2 2 0 0 0 4 0" />`,
  close: html`<path d="M6 6l12 12M18 6 6 18" />`,
  code: html`<path d="M4 7h16v3.500a1.500 1.500 0 0 0 0 3V17H4v-3.500a1.500 1.500 0 0 0 0-3zM14 7v10" />`,
  done: html`<path d="m5 12.500 4.500 4.500L19 7.500" />`,
  down: html`<path d="m7 10 5 5 5-5" />`,
  ending: html`<circle cx="12" cy="12" r="8.500" /><path d="M12 7v5l3 2" />`,
  exploited: html`<path d="M12 3 2.500 20h19zM12 10v4M12 17v.01" />`,
  important: html`<path d="M5 21V4h13l-3 4.500 3 4.500H5" />`,
  link: html`<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.200 1.200M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.200-1.200" />`,
  menu: html`<path d="M4 7h16M4 12h16M4 17h16" />`,
  next: html`<path d="m9 6 6 6-6 6" />`,
  out: html`<path d="M7 17 17 7M8 7h9v9" />`,
  prev: html`<path d="m15 18-6-6 6-6" />`,
  saved: html`<path d="M6 3.500h12V21l-6-4.500L6 21z" />`,
  radar: html`<path d="M4 20A16 16 0 0 1 20 4M11 20a9 9 0 0 1 9-9" /><circle cx="18.500" cy="18.500" r="2" />`,
  search: html`<circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" />`,
};
const icon = (name: keyof typeof ICONS) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

/** Two drawings on top of each other; the style sheet moves from the first to the second. */
const pair = (name: string, first: keyof typeof ICONS, second: keyof typeof ICONS) => html`<i class="${name}">${icon(first)}${icon(second)}</i>`;

/** Only what is worth stopping for gets a flag. The number itself is on the story. */
const flag = (importance: number | null) =>
  importance !== null && importance >= 4
    ? html`<span class="flag${importance === 5 ? ' top' : ''}" title="Quan trọng ${importance}/5">${icon('important')}<span class="sr">Quan trọng ${importance} trên 5</span></span>`
    : '';

/** The last day of a deal, drawn as a calendar page. */
function lastPage(expiresAt: number): Html {
  const { date, month } = dateParts(new Date(expiresAt - 1).toISOString().slice(0, 10));
  return html`<span class="page" aria-hidden="true"><i>Th ${month}</i><b>${date}</b></span>`;
}

const sourceLine = (story: Story) => `${story.sourceName}${story.otherSources > 0 ? ` và ${story.otherSources} nguồn khác` : ''}`;

function meta(story: Story, now: number, showCategory: boolean, showTime: boolean): Html {
  return html`<p class="meta">${showCategory ? label(story.category) : ''}<span>${sourceLine(story)}</span>${story.alerted ? html`<span>đã báo Telegram</span>` : ''}${showTime ? timeTag(story.publishedAt, now) : ''}</p>`;
}

/** Things that change what the reader does next. */
function tags(story: Story, now: number): Html | string {
  if (!story.exploited && !story.dealValue && !story.dealCode && story.expiresAt === null) return '';
  return html`<p class="tags">${story.exploited ? html`<span class="tag hot">Đang bị khai thác</span>` : ''}${story.dealValue ? html`<span class="tag value">${story.dealValue}</span>` : ''}${
    story.dealCode ? html`<span class="tag code">Mã <code>${story.dealCode}</code></span>` : ''
  }${story.expiresAt === null ? '' : html`<span class="tag ends">${timeLeft(story.expiresAt, now)}</span>`}</p>`;
}

export interface Shell {
  title: string;
  version: string;
  filter: Filter;
  counts: Record<Category, number>;
  menu: Menu;
  theme: Theme;
  summaries: boolean;
  /** This page's own path, to come back to after a setting is changed. */
  here: string;
  page: 'list' | 'detail' | 'status';
}

/** The rest of the filter, so that a form changes only its own fields. */
const keep = (filter: Filter, ...own: string[]) =>
  [...new URLSearchParams(filterQuery(filter))].filter(([name]) => !own.includes(name)).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`);

const NO_FILTER: Filter = { category: null, view: null, sort: 'new', source: '', day: '', q: '', expired: false, page: 1 };
const linkTo = (change: Partial<Filter>) => `${HOME}${filterQuery(NO_FILTER, change)}`;
type WaysOut = ReturnType<typeof getWaysOut>;

/** One link per quick view. It adds to the filter; choosing it once more takes it off. */
function quickViews({ filter, menu, page }: Shell): Html {
  const onList = page !== 'status';
  return html`${menu.views.map(({ view, count }) => {
    const chosen = onList && filter.view === view;
    return html`<li><a ${count === 0 && !chosen ? html`class="none"` : ''} href="${HOME}${filterQuery(filter, { view: chosen ? null : view })}" ${chosen ? html`aria-current="true" title="Bấm để bỏ"` : ''}>${icon(view)}<span>${VIEW_NAMES[view]}</span> <span class="count">${number.format(count)}</span></a></li>`;
  })}`;
}

function rail(shell: Shell): Html {
  const { filter, menu, theme, here, page } = shell;
  const onList = page !== 'status';
  return html`<header class="rail">
  <a class="brand" href="${HOME}">${icon('radar')}<span>News Radar</span></a>
  <form class="search" action="${HOME}" method="get" role="search">
    ${icon('search')}<input type="search" name="q" value="${filter.q}" maxlength="100" placeholder="Tìm mọi tin, CVE" aria-label="Tìm trong mọi tin" autocomplete="off"><kbd aria-hidden="true">/</kbd>
  </form>
  <button class="menu-button" type="button" popovertarget="menu" aria-label="Mở menu">${icon('menu')}</button>
  <nav id="menu" popover aria-label="Xem nhanh và nguồn tin">
    <button class="menu-close" type="button" popovertarget="menu" popovertargetaction="hide">${icon('close')}Đóng menu</button>
    <h2>Lọc nhanh</h2>
    <ul class="views">${quickViews(shell)}</ul>
    <details class="by-source" ${filter.source ? html`open` : ''}><summary>${icon('next')}<span>Lọc theo nguồn</span><span class="count">${menu.sources.length}</span></summary>
      <ul>${menu.sources.map(({ name, count }) => {
        const chosen = onList && name === filter.source;
        return html`<li><a href="${HOME}${filterQuery(filter, { source: chosen ? '' : name })}" ${chosen ? html`aria-current="true" title="Bấm để bỏ"` : ''}>${name} <span class="count">${number.format(count)}</span></a></li>`;
      })}</ul></details>
    <div class="rail-end">
      <a href="/status" ${page === 'status' ? html`aria-current="page"` : ''}>Tình trạng radar</a>
      <form class="theme" action="/prefs" method="post" aria-label="Màu nền"><input type="hidden" name="back" value="${here}">${THEMES.map(
        (name) => html`<button name="theme" value="${name}" aria-pressed="${String(name === theme)}">${THEME_NAMES[name]}</button>`,
      )}</form>
    </div>
  </nav>
</header>`;
}

const head = (title: string, version: string) => html`<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#eef1f4">
<title>${title} · News Radar</title>
<link rel="stylesheet" href="/assets/style.css?v=${version}">
<link rel="icon" href="/assets/icon.svg?v=${version}" type="image/svg+xml">`;

function layout(shell: Shell, content: Html): Html {
  return html`<!doctype html>
<html lang="vi" data-theme="${shell.theme}">
<head>
${head(shell.title, shell.version)}
<script type="module" src="/assets/app.js?v=${shell.version}"></script>
</head>
<body class="page-${shell.page}">
<a class="skip" href="#main">Tới nội dung chính</a>
${rail(shell)}
${content}
</body>
</html>`;
}

function tabs(filter: Filter, counts: Record<Category, number>): Html {
  const tab = (category: Category | null, name: string, count: number) =>
    html`<li><a href="${HOME}${filterQuery(filter, { category, expired: category === 'deal' && filter.expired })}" ${count === 0 ? html`class="none"` : ''} ${filter.category === category ? html`aria-current="true"` : ''}>${name} <span class="count">${number.format(count)}</span></a></li>`;
  const all = CATEGORIES.reduce((sum, category) => sum + counts[category], 0);
  return html`<nav class="tabs" aria-label="Mục tin"><ul>${tab(null, 'Tất cả', all)}${CATEGORIES.map((category) => tab(category, NAMES[category], counts[category]))}</ul></nav>`;
}

/** On a phone the quick views sit in reach, above the stories; a computer has them in the side column. */
const quickRow = (shell: Shell) =>
  html`<nav class="quick" aria-label="Lọc nhanh"><ul>${quickViews(shell)}<li><button class="to-sources" type="button" popovertarget="menu">Nguồn${icon('down')}</button></li></ul></nav>`;

/** A week of calendar pages. The chosen page opens that day; choosing it again brings all days back. */
function strip(filter: Filter, list: StoryList, now: number): Html {
  const today = dayOf(now);
  const first = list.days[0]?.day ?? today;
  const last = list.days.at(-1)?.day ?? today;
  const later = moveDay(last, STRIP_DAYS);
  // Stories live 90 days. Without an end here a crawler would walk back for ever.
  const oldest = moveDay(today, -90);
  return html`<nav class="strip" aria-label="Chọn ngày">
    ${first > oldest ? html`<a class="step" rel="nofollow" href="${HOME}${filterQuery(filter, { day: moveDay(first, -1) })}" aria-label="Tuần trước" title="Tuần trước">${icon('prev')}</a>` : ''}
    <ol>${list.days.map(({ day, count }) => {
      const { date, month, name, short } = dateParts(day);
      const chosen = day === filter.day;
      return html`<li><a rel="nofollow" class="${day === today ? 'today' : ''}" data-day="${day}" href="${HOME}${filterQuery(filter, { day: chosen ? '' : day })}" ${chosen ? html`aria-current="true"` : ''} title="${chosen ? 'Bấm để xem lại mọi ngày' : `Chỉ xem ${name} ${date}/${month}`}"><span class="sr">${name} ${date}/${month}, số tin:</span><i aria-hidden="true">${short}</i><b aria-hidden="true">${date}</b><small>${number.format(count)}</small></a></li>`;
    })}</ol>
    ${last < today ? html`<a class="step" href="${HOME}${filterQuery(filter, { day: later >= today ? '' : later })}" aria-label="Tuần sau" title="Tuần sau">${icon('next')}</a>` : ''}
  </nav>`;
}

function toolbar(shell: Shell, list: StoryList, isMain: boolean): Html {
  const { filter } = shell;
  const option = (value: string, name: string, current: string) => html`<option value="${value}" ${value === current ? html`selected` : ''}>${name}</option>`;
  const chip = (text: string, change: Partial<Filter>) => html`<a class="chip" href="${HOME}${filterQuery(filter, change)}" aria-label="Bỏ điều kiện: ${text}"><span>${text}</span>${icon('close')}</a>`;
  const name = filter.category ? NAMES[filter.category] : 'Tất cả tin';
  const { date, month } = dateParts(filter.day || dayOf(0));
  return html`<div class="toolbar">
    <div class="scope">
      ${isMain ? html`<h1 class="sr">${name}</h1>` : ''}<span class="total">${number.format(list.total)} tin</span>
      ${filter.q ? chip(`Tìm “${filter.q}”`, { q: '' }) : ''}${filter.day ? chip(`Ngày ${date}/${month}`, { day: '' }) : ''}${filter.view ? chip(VIEW_NAMES[filter.view], { view: null }) : ''}${filter.source ? chip(filter.source, { source: '' }) : ''}${
        [filter.q, filter.day, filter.view, filter.source].filter(Boolean).length > 1 ? html`<a class="clear" href="${linkTo({ category: filter.category })}">Xóa hết</a>` : ''
      }
    </div>
    <div class="options">
      ${filter.category === 'deal' && filter.view !== 'saved' ? html`<a class="toggle${filter.expired ? ' on' : ''}" href="${HOME}${filterQuery(filter, { expired: !filter.expired })}" title="${filter.expired ? 'Ẩn' : 'Hiện cả'} ưu đãi đã hết hạn">Hết hạn<span class="sr">: ${filter.expired ? 'đang hiện, bấm để ẩn' : 'đang ẩn, bấm để hiện'}</span></a>` : ''}
      <form action="/prefs" method="post"><input type="hidden" name="back" value="${shell.here}"><button class="toggle" name="summary" value="${shell.summaries ? 0 : 1}" aria-pressed="${String(shell.summaries)}">Tóm tắt</button></form>
      <form class="filters" action="${HOME}" method="get">
        ${keep(filter, 'sort')}
        <span class="select"><select name="sort" aria-label="Sắp xếp">${option('new', 'Mới nhất', filter.sort)}${option('top', 'Quan trọng nhất', filter.sort)}</select>${icon('down')}</span>
        <button type="submit">Xếp</button>
      </form>
    </div>
  </div>`;
}

function row(shell: Shell, story: Story, selected: boolean, byDay: boolean, now: number): Html {
  const { filter } = shell;
  const { date, month } = dateParts(dayOf(story.publishedAt));
  return html`<li class="item${story.read ? ' read' : ''}" data-story="${story.id}">
      <div class="when"><time datetime="${new Date(story.publishedAt).toISOString()}" title="${fullTime.format(story.publishedAt)}">${byDay ? clock.format(story.publishedAt) : `${date}/${month}`}</time>${flag(story.importance)}</div>
      <div class="what">
        <h3><a href="/s/${story.id}${filterQuery(filter, { page: filter.page })}" ${selected ? html`aria-current="true"` : ''} ${story.translated ? '' : html`lang="${language(story.title)}"`}>${story.title}</a></h3>
        ${tags(story, now)}
        ${shell.summaries && story.summary ? html`<p class="summary">${story.summary}</p>` : ''}
        ${meta(story, now, filter.category === null, false)}
      </div>
      <form class="keep" action="/s/${story.id}/save" method="post"><input type="hidden" name="back" value="${shell.page === 'detail' ? `${HOME}${filterQuery(filter, { page: filter.page })}` : shell.here}"><button name="on" value="${story.saved ? 0 : 1}" aria-pressed="${String(story.saved)}" title="${story.saved ? 'Bỏ lưu' : 'Lưu tin'}"><span class="sr">Lưu: ${story.title}</span>${pair('ink', 'saved', 'saved')}</button></form>
    </li>`;
}

function dayTitle(day: string, today: string): Html {
  const { date, month, name } = dateParts(day);
  const near = day === today ? 'Hôm nay' : day === moveDay(today, -1) ? 'Hôm qua' : '';
  return html`<h2 class="day"><b>${date}</b><span>${near || name}</span><small>${near ? `${name}, ` : ''}tháng ${month}</small></h2>`;
}

function rows(shell: Shell, list: StoryList, selected: number | null, now: number): Html {
  const byDay = shell.filter.sort === 'new' && shell.filter.view !== 'ending';
  const show = (stories: Story[]) => html`<ol class="items">${stories.map((story) => row(shell, story, story.id === selected, byDay, now))}</ol>`;
  if (!byDay) return show(list.stories);
  const today = dayOf(now);
  return html`${[...Map.groupBy(list.stories, (story) => dayOf(story.publishedAt))].map(([day, stories]) => html`<section>${dayTitle(day, today)}${show(stories)}</section>`)}`;
}

function listPane(shell: Shell, list: StoryList, selected: number | null, now: number, waysOut: WaysOut): Html {
  const { filter } = shell;
  const isMain = shell.page === 'list';
  const filtered = filterQuery({ ...filter, category: null, sort: 'new' }) !== '';
  const { date, month } = dateParts(filter.day || dayOf(0));
  const drops = {
    category: () => ({ text: `Bỏ mục ${filter.category ? NAMES[filter.category] : ''}`, change: { category: null } }),
    view: () => ({ text: `Bỏ “${filter.view ? VIEW_NAMES[filter.view] : ''}”`, change: { view: null } }),
    day: () => ({ text: `Xem mọi ngày, không chỉ ${date}/${month}`, change: { day: '' } }),
    source: () => ({ text: `Bỏ nguồn ${filter.source}`, change: { source: '' } }),
  };
  const ways = waysOut.map(({ drop, count }) => {
    const { text, change } = drops[drop]();
    return html`<li><a class="button" href="${HOME}${filterQuery(filter, change)}">${text}: ${number.format(count)} tin</a></li>`;
  });
  const empty =
    ways.length > 0
      ? html`<div class="empty"><p>Không có tin nào khớp tất cả điều kiện.</p><ul class="ways">${ways}</ul></div>`
      : filter.view === 'saved'
        ? html`<div class="empty"><p>Chưa có tin đã lưu nào ở đây.</p><p>Bấm dấu trang bên phải một tin để lưu. Tin đã lưu không bị xóa sau 90 ngày và chỉ hiện trên trình duyệt này.</p></div>`
        : filtered
          ? html`<div class="empty"><p>Không tìm thấy tin nào khớp.</p><p>Thử từ khóa ngắn hơn hoặc bỏ bớt điều kiện.</p><a class="button" href="${linkTo({ category: filter.category })}">Xóa bộ lọc</a></div>`
          : html`<div class="empty"><p>Chưa có tin nào ở mục này.</p><p>Radar lấy tin mỗi 10 đến 15 phút.</p></div>`;
  return html`<section class="list" ${isMain ? html`id="main"` : ''} aria-label="Danh sách tin">
    ${strip(filter, list, now)}
    ${toolbar(shell, list, isMain)}
    ${list.stories.length === 0 ? empty : rows(shell, list, selected, now)}
    ${
      list.pages > 1
        ? html`<nav class="pager" aria-label="Phân trang">
      ${filter.page > 1 ? html`<a class="button" href="${HOME}${filterQuery(filter, { page: filter.page - 1 })}" rel="prev">Trang trước</a>` : html`<span></span>`}
      <span>Trang ${filter.page} / ${list.pages}</span>
      ${filter.page < list.pages ? html`<a class="button" href="${HOME}${filterQuery(filter, { page: filter.page + 1 })}" rel="next">Trang sau</a>` : html`<span></span>`}
    </nav>`
        : ''
    }
  </section>`;
}

/** Fills the place beside the list until a story is opened. On a phone it leads the plain front page. */
function digestPane(filter: Filter, { top, ending }: Digest, now: number): Html {
  const [lead, ...others] = top;
  const query = filterQuery(filter, { page: filter.page });
  const title = (story: Story) => html`<h3><a href="/s/${story.id}${query}" ${story.translated ? '' : html`lang="${language(story.title)}"`}>${story.title}</a></h3>`;
  return html`<aside class="digest" ${filterQuery(filter) === '' && filter.page === 1 ? html`data-front` : ''} aria-label="Đáng xem trước">
    <section class="top">
      <h2>Nổi bật 24 giờ</h2>
      ${lead ? html`<article class="lead">${title(lead)}${tags(lead, now)}<p>${lead.summary}</p>${meta(lead, now, true, true)}</article>` : html`<p class="hint">Chưa có tin nào đủ quan trọng trong 24 giờ qua.</p>`}
      ${others.length > 0 ? html`<ol>${others.map((story) => html`<li>${title(story)}${meta(story, now, true, true)}</li>`)}</ol>` : ''}
    </section>
    ${
      ending.length > 0
        ? html`<section class="ending"><h2>Ưu đãi sắp hết hạn</h2><ol>${ending.map((story) => html`<li>${lastPage(story.expiresAt ?? now)}<div>${title(story)}<p class="meta">${story.dealValue ? html`<span class="value">${story.dealValue}</span>` : ''}<span>${timeLeft(story.expiresAt ?? now, now)}</span></p></div></li>`)}</ol></section>`
        : ''
    }
    <p class="keys">Phím tắt: <kbd>j</kbd> <kbd>k</kbd> chuyển tin, <kbd>s</kbd> lưu, <kbd>/</kbd> tìm, <kbd>Esc</kbd> đóng</p>
  </aside>`;
}

function detailPane(shell: Shell, list: StoryList, story: Detail, now: number): Html {
  const { filter } = shell;
  const query = filterQuery(filter, { page: filter.page });
  const place = list.stories.findIndex((other) => other.id === story.id);
  const step = (other: Story | undefined, rel: 'prev' | 'next', name: string) => (place >= 0 && other ? html`<a class="tool" href="/s/${other.id}${query}" rel="${rel}" aria-label="${name}" title="${name}">${icon(rel)}</a>` : '');
  const isDeal = story.dealValue !== null || story.dealCode !== null || story.expiresAt !== null;
  return html`<main class="detail" id="main">
    <div class="detail-bar">
      <a class="tool back" href="${HOME}${query}">${icon('close')}Đóng</a>
      ${step(list.stories[place - 1], 'prev', 'Tin trước')}${step(list.stories[place + 1], 'next', 'Tin sau')}
    </div>
    <article>
    ${meta(story, now, true, true)}
    <h1 ${story.translated ? '' : html`lang="${language(story.title)}"`}>${story.title}</h1>
    ${story.translated ? html`<p class="original" lang="${language(story.originalTitle)}">${story.originalTitle}</p>` : ''}
    ${story.exploited ? html`<p class="alert">${icon('exploited')}<span>Đang bị khai thác ngoài thực tế, theo CISA. Nếu bạn dùng phần mềm này, hãy cập nhật ngay.</span></p>` : ''}
    ${story.waiting ? html`<p class="note">Tin này đang chờ dịch, tạm hiện bản gốc.</p>` : ''}
    ${
      isDeal
        ? html`<div class="ticket">
      <div class="offer">${story.dealValue ? html`<b>${story.dealValue}</b>` : ''}${story.dealRegion ? html`<span>Chỉ ghi áp dụng tại ${story.dealRegion}</span>` : ''}${
        story.dealCode ? html`<span class="coupon"><code>${story.dealCode}</code><button class="copy" type="button" data-copy="${story.dealCode}">Chép mã</button></span>` : ''
      }</div>
      ${story.expiresAt === null ? '' : html`<div class="until">${lastPage(story.expiresAt)}<span>Đến hết ${lastDay.format(story.expiresAt - 1)}<br>${timeLeft(story.expiresAt, now)}</span></div>`}
    </div>`
        : ''
    }
    <p class="body">${story.summary}</p>
    <div class="actions">
      <a class="button primary" href="${story.link}" target="_blank" rel="noopener noreferrer">Đọc bài gốc${pair('go', 'out', 'out')}</a>
      <form class="save" action="/s/${story.id}/save${query}" method="post"><button class="tool" name="on" value="${story.saved ? 0 : 1}" aria-pressed="${String(story.saved)}">${pair('ink', 'saved', 'saved')}<span>${story.saved ? 'Đã lưu' : 'Lưu'}</span></button></form>
      <button class="tool copy" type="button" data-copy-path="/s/${story.id}" title="Chép link tin này">${pair('swap', 'link', 'done')}<span>Chép link</span></button>
    </div>
    ${story.reason || story.importance !== null ? html`<section class="why"><h2>Vì sao đáng chú ý</h2>${story.reason ? html`<p>${story.reason}</p>` : ''}${story.importance === null ? '' : html`<p class="hint">Mức quan trọng ${story.importance}/5, do AI chấm.</p>`}</section>` : ''}
    ${story.cves.length > 0 ? html`<section><h2>Mã lỗ hổng</h2><ul class="cves">${story.cves.map((cve) => html`<li><a class="chip" href="${HOME}?q=${cve}" title="Tìm mọi tin về ${cve}">${cve}</a></li>`)}</ul></section>` : ''}
    <section><h2>Nguồn đưa tin</h2><ul class="sources">${story.articles.map(
      (article) =>
        html`<li><a href="${article.link}" target="_blank" rel="noopener noreferrer"><b>${article.source_name}</b> <span lang="${language(article.title)}">${article.title}</span></a>${timeTag(article.published_at, now)}</li>`,
    )}</ul></section>
    ${
      story.related.length > 0
        ? html`<section><h2>Tin liên quan</h2><ul class="related">${story.related.map((other) => html`<li><a href="/s/${other.id}${query}">${other.title}</a>${meta(other, now, true, true)}</li>`)}</ul></section>`
        : ''
    }
  </article></main>`;
}

export function storiesPage(shell: Shell, list: StoryList, story: Detail | null, digest: Digest, now: number, waysOut: WaysOut = []): Html {
  return layout(shell, html`${tabs(shell.filter, shell.counts)}${quickRow(shell)}${digestPane(shell.filter, digest, now)}${listPane(shell, list, story?.id ?? null, now, waysOut)}${story ? detailPane(shell, list, story, now) : ''}`);
}

export function statusPage(shell: Shell, status: Status, now: number): Html {
  const failing = status.sources.filter((source) => source.failures > 0).length;
  const share = (used: number, max: number) => `${number.format(used)} / ${number.format(max)}`;
  return layout(
    shell,
    html`<main class="wide" id="main">
    <h1>Tình trạng radar</h1>
    <dl class="figures">
      <div><dt>Tin đang lưu</dt><dd>${number.format(status.stories)}</dd></div>
      <div><dt>Tin mới 24 giờ</dt><dd>${number.format(status.today)}</dd></div>
      <div><dt>Đã báo 24 giờ</dt><dd>${number.format(status.alerted)}</dd></div>
      <div><dt>Đang chờ dịch</dt><dd>${number.format(status.waiting)}</dd></div>
    </dl>
    <h2>AI hôm nay</h2>
    <p class="hint">Hạn mức tính lại lúc 7 giờ sáng. Radar chỉ dùng tới 80%.</p>
    <div class="table"><table>
      <thead><tr><th scope="col">Nhà cung cấp</th><th scope="col">Lượt gọi</th><th scope="col">Token</th></tr></thead>
      <tbody>${status.ai.map((ai) => html`<tr><th scope="row">${ai.id}</th><td>${share(ai.requests, ai.maxRequests)}</td><td>${share(ai.tokens, ai.maxTokens)}</td></tr>`)}</tbody>
    </table></div>
    <h2>Nguồn tin</h2>
    <p class="hint">${failing === 0 ? `Cả ${status.sources.length} nguồn đều ổn.` : `${failing} trong ${status.sources.length} nguồn đang lỗi. Radar tự thử lại.`}</p>
    <div class="table sources-table"><table>
      <thead><tr><th scope="col">Nguồn</th><th scope="col">Mục</th><th scope="col">Lấy được gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
      <tbody>${status.sources.map(
        (source) => html`<tr>
        <th scope="row">${source.name}<small>${source.host}</small></th>
        <td>${label(source.category)}</td>
        <td>${source.lastSuccessAt === null ? 'chưa lần nào' : timeTag(source.lastSuccessAt, now)}</td>
        <td>${source.failures > 0 ? html`<span class="bad">Lỗi${source.failingSince === null ? '' : ` từ ${ago(source.failingSince, now)}`}</span><small>${source.error ?? ''}</small>` : source.lastSuccessAt === null ? 'Chưa chạy' : 'Ổn'}</td>
      </tr>`,
      )}</tbody>
    </table></div>
  </main>`,
  );
}

export function messagePage(shell: Shell, title: string, text: string): Html {
  return layout(shell, html`<main class="wide" id="main"><h1>${title}</h1><p>${text}</p><a class="button" href="${HOME}">Về danh sách tin</a></main>`);
}
