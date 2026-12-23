import { CATEGORIES, type Category, DAY, HOUR } from '../types.ts';

// Shared by the server and the browser, so nothing here may touch the database.

/** The list. The bare address `/` is a free static page on the web (cloudflare/pages/site), so no page links there. */
export const HOME = '/tin';
export const OVERVIEW = '/tong-quan';
export const SETTINGS = '/cai-dat';
export const THEMES = ['auto', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const STRIP_DAYS = 7;
/** Stories are removed after this long unless saved. */
const KEPT_DAYS = 90;
const MAX_QUERY = 100;
/** Readers are in Vietnam, 7 hours ahead of UTC all year. */
export const AHEAD = 7 * HOUR;

/** The date in Vietnam, as 2026-12-21. */
export const dayOf = (time: number) => new Date(time + AHEAD).toISOString().slice(0, 10);
export const startOf = (day: string) => Date.parse(day) - AHEAD;
export const moveDay = (day: string, by: number) => new Date(Date.parse(day) + by * DAY).toISOString().slice(0, 10);
const isDay = (text: string) => /^20\d\d-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text)) && moveDay(text, 0) === text;

/** Quick views, in menu order. */
export const VIEW_NAMES = ['hot', 'important', 'saved', 'exploited', 'code', 'ending', 'alerted'] as const;
export type View = (typeof VIEW_NAMES)[number];

export interface Filter {
  category: Category | null;
  view: View | null;
  sort: 'new' | 'top';
  source: string;
  /** One day in Vietnam, or empty for all of them. */
  day: string;
  q: string;
  expired: boolean;
  /** Also stories rated 1 or 2, which the list leaves out by itself. */
  minor: boolean;
  page: number;
}

export const NO_FILTER: Filter = { category: null, view: null, sort: 'new', source: '', day: '', q: '', expired: false, minor: false, page: 1 };

export function parseFilter(params: URLSearchParams): Filter {
  const day = params.get('day') ?? '';
  const page = Number(params.get('page'));
  return {
    category: CATEGORIES.find((category) => category === params.get('cat')) ?? null,
    view: VIEW_NAMES.find((view) => view === params.get('view')) ?? null,
    sort: params.get('sort') === 'top' ? 'top' : 'new',
    source: params.get('source') ?? '',
    day: isDay(day) ? day : '',
    q: (params.get('q') ?? '').trim().slice(0, MAX_QUERY),
    expired: params.get('expired') === '1',
    minor: params.get('minor') === '1',
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
  };
}

/** The query string that brings this filter back, with defaults left out. */
export function filterQuery(filter: Filter, change: Partial<Filter> = {}): string {
  const next = { ...filter, page: 1, ...change };
  const params = new URLSearchParams();
  if (next.category) params.set('cat', next.category);
  if (next.view) params.set('view', next.view);
  if (next.source) params.set('source', next.source);
  if (next.day) params.set('day', next.day);
  if (next.q) params.set('q', next.q);
  if (next.sort !== 'new') params.set('sort', next.sort);
  if (next.expired) params.set('expired', '1');
  if (next.minor) params.set('minor', '1');
  if (next.page > 1) params.set('page', String(next.page));
  const query = params.toString();
  return query && `?${query}`;
}

/** Where the arrows beside the week lead: a day to choose, '' for the present week, null for nowhere. */
export function weekSteps(first: string, last: string, today: string): { before: string | null; after: string | null } {
  const later = moveDay(last, STRIP_DAYS);
  return {
    before: first > moveDay(today, -KEPT_DAYS) ? moveDay(first, -1) : null,
    after: last >= today ? null : later >= today ? '' : later,
  };
}
