export const CATEGORIES = ['security', 'ai', 'tech', 'deal'] as const;
export type Category = (typeof CATEGORIES)[number];

export const SOURCE_TYPES = [
  'rss',
  'cisa_kev',
  'github_advisories',
  'hf_papers',
  'openrouter_free',
  'telegram_public',
] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export interface Source {
  id: string;
  name: string;
  type: SourceType;
  url: string;
  category: Category;
  interval_minutes: number;
  trust: 1 | 2 | 3;
  block: string[];
  /** When not empty, a title must hold one of these as a whole word. */
  only: string[];
}

export interface RawItem {
  title: string;
  url: string;
  excerpt: string;
  publishedAt: number | null;
  /** CVE or model id, set by sources that are compared against a stored list. */
  key?: string;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
