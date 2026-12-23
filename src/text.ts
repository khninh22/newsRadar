const TRACKING = /^(utm_.+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|cmpid)$/i;

/** Canonical form used only to compare links; the original link is what readers open. */
export function normalizeUrl(input: string): string | null {
  if (!URL.canParse(input)) return null;
  const url = new URL(input);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.hostname = url.hostname.replace(/^www\./, '');
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name);
  const query = url.searchParams.toString();
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}${query && `?${query}`}`;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (!name.startsWith('#')) return ENTITIES[name.toLowerCase()] ?? match;
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

const MAX_HTML = 20_000;

/** Reads only the start of very long input: excerpts are short, and hostile markup must not stall the process. */
export function stripHtml(html: string): string {
  const text = html
    .slice(0, MAX_HTML)
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?[a-z][^<>]*>/gi, ' ');
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

const STOP_WORDS = new Set(
  (
    'a an and are as at be by for from has have how in into is it its new now of on or that the this to up via was what when why will with you your ' +
    'adds announces announcing introduces introducing launch launches release releases says unveils'
  ).split(' '),
);
const HAN = /\p{Script=Han}+/gu;

export function titleTokens(title: string): Set<string> {
  const lower = title.toLowerCase();
  const tokens = new Set<string>();
  for (const run of lower.match(HAN) ?? []) {
    if (run.length === 1) tokens.add(run);
    for (let i = 0; i + 2 <= run.length; i++) tokens.add(run.slice(i, i + 2));
  }
  for (const word of lower.replace(HAN, ' ').match(/[\p{L}\p{N}]+(?:[.\-][\p{L}\p{N}]+)*/gu) ?? []) {
    if (!STOP_WORDS.has(word)) tokens.add(word);
  }
  return tokens;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  const shared = a.intersection(b).size;
  const total = a.size + b.size - shared;
  return total === 0 ? 0 : shared / total;
}

export function extractCves(text: string): string[] {
  return [...new Set((text.match(/\bCVE-\d{4}-\d{4,}\b/gi) ?? []).map((cve) => cve.toUpperCase()))];
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`;
}

export function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/** "free" matches "for FREE" but not "freeze"; Chinese words and "% off" have no word edge to check. */
export function hasWord(text: string, word: string): boolean {
  const edge = '[\\p{Script=Latin}\\p{N}]';
  const wanted = word.normalize('NFC');
  const start = /^[\p{Script=Latin}\p{N}]/u.test(wanted) ? `(?<!${edge})` : '';
  const end = /[\p{Script=Latin}\p{N}]$/u.test(wanted) ? `(?!${edge})` : '';
  return new RegExp(start + wanted.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + end, 'iu').test(text.normalize('NFC'));
}
