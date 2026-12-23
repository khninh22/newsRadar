import type { HttpResult } from '../src/http.ts';
import type { RawItem, Source } from '../src/types.ts';

/** 2026-12-20T09:00:00Z */
export const NOW = Date.UTC(2026, 11, 20, 9);

export function source(over: Partial<Source> = {}): Source {
  return {
    id: 'src',
    name: 'Nguồn',
    type: 'rss',
    url: 'https://feed.test/rss',
    category: 'security',
    interval_minutes: 10,
    trust: 2,
    block: [],
    only: [],
    ...over,
  };
}

const LONG = 'Đoạn trích đủ dài để không phải tải thêm mô tả từ trang gốc. '.repeat(3);

export function item(over: Partial<RawItem> = {}): RawItem {
  return { title: 'Một tiêu đề', url: 'https://news.test/a', excerpt: LONG, publishedAt: NOW, ...over };
}

export function ok(body: string, extra: Partial<HttpResult> = {}): HttpResult {
  return { status: 200, body, ...extra };
}

export function rss(items: { title: string; link: string; date?: number; description?: string }[]): string {
  const entries = items.map(
    (i) =>
      `<item><title><![CDATA[${i.title}]]></title><link>${i.link}</link>` +
      `<description><![CDATA[${i.description ?? LONG}]]></description>` +
      (i.date === undefined ? '' : `<pubDate>${new Date(i.date).toUTCString()}</pubDate>`) +
      '</item>',
  );
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><link>https://feed.test</link>${entries.join('')}</channel></rss>`;
}

export function kev(entries: { cve: string; added: string; name?: string }[]): string {
  return JSON.stringify({
    vulnerabilities: entries.map((e) => ({
      cveID: e.cve,
      vulnerabilityName: e.name ?? 'Acme Server Command Injection Vulnerability',
      shortDescription: LONG,
      dateAdded: e.added,
    })),
  });
}
