export const CATEGORIES = ['security', 'ai', 'tech', 'deal'] as const;
export type Category = (typeof CATEGORIES)[number];

export const SOURCE_TYPES = [
  'rss',
  'cisa_kev',
  'github_advisories',
  'hf_papers',
  'openrouter_free',
  'github_trending',
  'telegram_public',
  'reddit',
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
  /** Added from the web. Its address was typed in there, so private networks stay out of reach. */
  own?: true;
}

/** One or two misses in a row are mostly a passing network fault, and the radar tries again by itself. */
export const FAILING_FROM = 3;
export type SourceState = 'failing' | 'retrying' | 'new' | 'ok';
export function sourceState({ failures, lastSuccessAt }: { failures: number; lastSuccessAt: number | null }): SourceState {
  if (failures >= FAILING_FROM) return 'failing';
  if (failures > 0) return 'retrying';
  return lastSuccessAt === null ? 'new' : 'ok';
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
