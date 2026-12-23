import Parser from 'rss-parser';
import { z } from 'zod';
import { onReddit } from './reddit.ts';
import { stripHtml, truncate } from './text.ts';
import type { RawItem, Source, SourceType } from './types.ts';

export const EXCERPT_LENGTH = 600;
const TITLE_LENGTH = 300;
const MAX_META_TAGS = 200;
const MAX_META_LENGTH = 4000;

const rssParser = new Parser<object, { 'content:encoded'?: string; summary?: string }>();

function toTime(value: string | null | undefined): number | null {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? null : time;
}

function makeItem(item: RawItem): RawItem {
  return {
    ...item,
    title: truncate(stripHtml(item.title), TITLE_LENGTH),
    excerpt: truncate(stripHtml(item.excerpt), EXCERPT_LENGTH),
  };
}

/** The feed library throws on an Atom date it cannot read, which would cost the source all its other entries. */
function dropBadDates(xml: string): string {
  return xml.replace(/<(published|updated)>([^<]*)<\/\1>/g, (tag, name: string, value: string) =>
    Number.isNaN(new Date(value).getTime()) ? `<${name}></${name}>` : tag,
  );
}

async function parseRss(body: string): Promise<RawItem[]> {
  const feed = await rssParser.parseString(dropBadDates(body));
  return feed.items
    // An empty typed title arrives as an object, not text.
    .filter((entry) => typeof entry.title === 'string' && entry.title && typeof entry.link === 'string' && entry.link)
    .map((entry) => {
      const text = stripHtml(entry['content:encoded'] || entry.content || entry.summary || '');
      return {
        title: entry.title ?? '',
        url: entry.link ?? '',
        // hnrss appends link and score lines that say nothing about the story.
        excerpt: text.replace(/(Article URL|Comments URL): \S+.*$/, '').trim(),
        publishedAt: toTime(entry.isoDate ?? entry.pubDate),
      };
    });
}

const kevSchema = z.object({
  vulnerabilities: z
    .array(z.object({ cveID: z.string(), vulnerabilityName: z.string(), shortDescription: z.string(), dateAdded: z.string() }))
    .nonempty(),
});

const advisorySchema = z
  .array(
    z.object({
      html_url: z.string(),
      summary: z.string(),
      description: z.string().nullish(),
      cve_id: z.string().nullish(),
      published_at: z.string(),
      github_reviewed_at: z.string().nullish(),
    }),
  )
  .nonempty();

/** About fifty papers are listed a day. Readers vote on them, and only one in five gets this many. */
const MIN_PAPER_VOTES = 20;

const papersSchema = z
  .array(z.object({ paper: z.object({ id: z.string(), title: z.string(), summary: z.string().nullish(), submittedOnDailyAt: z.string().nullish(), upvotes: z.number().nullish() }) }))
  .nonempty();

const modelsSchema = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string(), description: z.string().nullish() })).nonempty(),
});

/** Repositories with fewer new stars than this are not worth a word. */
const MIN_STARS_TODAY = 100;

function parseTrending(body: string): RawItem[] {
  const rows = body.split('<article class="Box-row"').slice(1);
  if (rows.length === 0) throw new Error('Không thấy dự án nào trong trang GitHub Trending');
  return rows.flatMap((row) => {
    const path = /<h2\b[\s\S]{0,4000}?\shref="\/([\w.-]+\/[\w.-]+)"/.exec(row)?.[1];
    const stars = Number(/([\d,]+)\s+stars today/.exec(row)?.[1]?.replaceAll(',', '') ?? 0);
    if (!path || stars < MIN_STARS_TODAY) return [];
    const about = stripHtml(/<p class="col-9[^>]*>([\s\S]*?)<\/p>/.exec(row)?.[1] ?? '');
    const language = /itemprop="programmingLanguage">([^<]+)</.exec(row)?.[1];
    return [
      {
        title: about ? `${path}: ${about}` : path,
        url: `https://github.com/${path}`,
        excerpt: `Dự án mã nguồn mở đang nổi trên GitHub Trending, thêm ${stars} sao hôm nay.${language ? ` Ngôn ngữ: ${language}.` : ''} ${about}`,
        publishedAt: null,
        key: path,
      },
    ];
  });
}

/** Posts with fewer votes than this are mostly questions and small talk. */
const MIN_REDDIT_VOTES = 50;

const redditSchema = z.object({
  data: z.object({
    children: z.array(
      z.object({
        data: z.object({
          title: z.string(),
          url: z.string().nullish(),
          permalink: z.string(),
          selftext: z.string().nullish(),
          score: z.number(),
          created_utc: z.number(),
          is_self: z.boolean(),
          over_18: z.boolean(),
          stickied: z.boolean(),
        }),
      }),
    ),
  }),
});

function parseReddit(body: string): RawItem[] {
  return redditSchema.parse(JSON.parse(body)).data.children.flatMap(({ data: post }) => {
    if (post.score < MIN_REDDIT_VOTES || post.over_18 || post.stickied) return [];
    const elsewhere = !post.is_self && post.url && URL.canParse(post.url) && !onReddit(post.url);
    return [
      {
        title: post.title,
        url: elsewhere && post.url ? post.url : `https://www.reddit.com${post.permalink}`,
        excerpt: post.selftext ?? '',
        publishedAt: post.created_utc * 1000,
      },
    ];
  });
}

function parseTelegram(body: string): RawItem[] {
  const posts = body.split('tgme_widget_message_wrap').slice(1);
  if (posts.length === 0) throw new Error('Không thấy bài nào trong trang Telegram');
  return posts.flatMap((post) => {
    const id = /data-post="([\w]+\/\d+)"/.exec(post)?.[1];
    const html = /js-message_text"[^>]*>([\s\S]*?)<\/div>/.exec(post)?.[1];
    if (!id || !html) return [];
    const [first = '', ...rest] = html.split(/<br\s*\/?>/i);
    const title = stripHtml(first);
    if (!title) return [];
    return [{ title, url: `https://t.me/${id}`, excerpt: rest.join(' '), publishedAt: toTime(/datetime="([^"]+)"/.exec(post)?.[1]) }];
  });
}

const PARSERS: Record<SourceType, (body: string) => RawItem[] | Promise<RawItem[]>> = {
  rss: parseRss,
  cisa_kev: (body) =>
    kevSchema.parse(JSON.parse(body)).vulnerabilities.map((v) => ({
      title: `${v.vulnerabilityName} (${v.cveID})`,
      url: `https://nvd.nist.gov/vuln/detail/${v.cveID}`,
      excerpt: v.shortDescription,
      publishedAt: toTime(v.dateAdded),
      key: v.cveID,
    })),
  github_advisories: (body) =>
    advisorySchema.parse(JSON.parse(body)).map((a) => ({
      title: a.cve_id ? `${a.summary} (${a.cve_id})` : a.summary,
      url: a.html_url,
      excerpt: a.description ?? '',
      // The feed lists an advisory once reviewed, which can be days after it was first published.
      publishedAt: toTime(a.github_reviewed_at ?? a.published_at),
    })),
  hf_papers: (body) =>
    papersSchema
      .parse(JSON.parse(body))
      .filter(({ paper }) => (paper.upvotes ?? 0) >= MIN_PAPER_VOTES)
      .map(({ paper }) => ({
      title: paper.title,
      url: `https://huggingface.co/papers/${paper.id}`,
      excerpt: paper.summary ?? '',
      publishedAt: toTime(paper.submittedOnDailyAt),
    })),
  openrouter_free: (body) =>
    modelsSchema
      .parse(JSON.parse(body))
      .data.filter((model) => model.id.endsWith(':free'))
      .map((model) => ({
        title: `OpenRouter mở miễn phí model ${model.name}`,
        url: `https://openrouter.ai/${model.id}`,
        excerpt: model.description ?? '',
        publishedAt: null,
        key: model.id,
      })),
  github_trending: parseTrending,
  telegram_public: parseTelegram,
  reddit: parseReddit,
};

/** Throws when the body is not what this source type should return, so a login page counts as a failure. */
export async function parseItems(source: Source, body: string): Promise<RawItem[]> {
  return (await PARSERS[source.type](body)).map(makeItem);
}

export function metaDescription(html: string): string {
  const found = new Map<string, string>();
  let scanned = 0;
  // Each tag is matched inside a short window, so unclosed tags cannot cost quadratic time.
  for (const { index } of html.matchAll(/<meta\b/gi)) {
    if (++scanned > MAX_META_TAGS) break;
    const tag = /^<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/i.exec(html.slice(index, index + MAX_META_LENGTH))?.[0] ?? '';
    const attributes = new Map<string, string>();
    for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attributes.set((match[1] ?? '').toLowerCase(), match[2] ?? match[3] ?? '');
    }
    const name = (attributes.get('property') ?? attributes.get('name') ?? '').toLowerCase();
    if (!found.has(name)) found.set(name, attributes.get('content') ?? '');
  }
  return truncate(stripHtml(found.get('og:description') || found.get('description') || ''), EXCERPT_LENGTH);
}
