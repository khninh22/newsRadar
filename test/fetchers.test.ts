import { describe, expect, test } from 'vitest';
import { metaDescription, parseItems } from '../src/fetchers.ts';
import { SOURCE_TYPES } from '../src/types.ts';
import { rss, source } from './helpers.ts';

test('rss items carry title, link, text excerpt and date', async () => {
  const date = Date.UTC(2026, 11, 19, 8);
  const body = rss([{ title: 'A & B', link: 'https://n.test/1', date, description: '<p>Hello <b>you</b></p>' }]);
  expect(await parseItems(source(), body)).toEqual([
    { title: 'A & B', url: 'https://n.test/1', excerpt: 'Hello you', publishedAt: date },
  ]);
});

test('atom feeds are read and an undated item has no date', async () => {
  const body =
    '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>f</title>' +
    '<entry><title>Post</title><link rel="alternate" href="https://n.test/2"/><content type="html">&lt;p&gt;Body&lt;/p&gt;</content></entry></feed>';
  expect(await parseItems(source(), body)).toEqual([
    { title: 'Post', url: 'https://n.test/2', excerpt: 'Body', publishedAt: null },
  ]);
});

test('the Hacker News boilerplate is not mistaken for an excerpt', async () => {
  const description =
    '<p>Article URL: <a href="https://n.test/1">https://n.test/1</a></p><p>Comments URL: <a href="https://news.ycombinator.com/item?id=1">x</a></p><p>Points: 90</p><p># Comments: 12</p>';
  const [first] = await parseItems(source({ id: 'hackernews' }), rss([{ title: 'T', link: 'https://n.test/1', description }]));
  expect(first?.excerpt).toBe('');
});

test('a KEV entry becomes an item keyed by its CVE', async () => {
  const body = JSON.stringify({
    vulnerabilities: [{ cveID: 'CVE-2026-1', vulnerabilityName: 'Acme Flaw', shortDescription: 'Bad.', dateAdded: '2026-12-18' }],
  });
  expect(await parseItems(source({ type: 'cisa_kev' }), body)).toEqual([
    {
      title: 'Acme Flaw (CVE-2026-1)',
      url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-1',
      excerpt: 'Bad.',
      publishedAt: Date.UTC(2026, 11, 18),
      key: 'CVE-2026-1',
    },
  ]);
});

test('a GitHub advisory shows its CVE when it has one', async () => {
  const advisory = { github_reviewed_at: '2026-12-18T00:00:00Z', html_url: 'https://github.com/advisories/GHSA-1', summary: 'Vite RCE', description: 'Text', published_at: '2026-12-16T00:00:00Z' };
  const items = await parseItems(
    source({ type: 'github_advisories' }),
    JSON.stringify([{ ...advisory, cve_id: 'CVE-2026-2' }, { ...advisory, cve_id: null, github_reviewed_at: null }]),
  );
  expect(items.map((i) => i.title)).toEqual(['Vite RCE (CVE-2026-2)', 'Vite RCE']);
  expect(items[0]).toMatchObject({ url: 'https://github.com/advisories/GHSA-1', publishedAt: Date.UTC(2026, 11, 18) });
  expect(items[1]?.publishedAt).toBe(Date.UTC(2026, 11, 16));
});

test('a paper uses the day it was listed', async () => {
  const body = JSON.stringify([
    { paper: { id: '2612.1', title: 'Paper', summary: 'Sum', publishedAt: '2026-12-01T00:00:00Z', submittedOnDailyAt: '2026-12-18T00:00:00Z', upvotes: 40 } },
  ]);
  expect(await parseItems(source({ type: 'hf_papers' }), body)).toEqual([
    { title: 'Paper', url: 'https://huggingface.co/papers/2612.1', excerpt: 'Sum', publishedAt: Date.UTC(2026, 11, 18) },
  ]);
});

test('only free OpenRouter models become items', async () => {
  const body = JSON.stringify({
    data: [
      { id: 'x/big', name: 'Big', description: 'd' },
      { id: 'x/small:free', name: 'Small (free)', description: 'Nice' },
    ],
  });
  expect(await parseItems(source({ type: 'openrouter_free' }), body)).toEqual([
    {
      title: 'OpenRouter mở miễn phí model Small (free)',
      url: 'https://openrouter.ai/x/small:free',
      excerpt: 'Nice',
      publishedAt: null,
      key: 'x/small:free',
    },
  ]);
});

test('a Telegram post uses its first line as title', async () => {
  const body =
    '<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="chan/104">' +
    '<div class="tgme_widget_message_text js-message_text" dir="auto"><a href="https://t.me/u">@u</a> 在 <a href="https://x.test">Free &#036;100</a><br/><br/><pre>Details here. <br/>More.</pre></div>' +
    '<a class="tgme_widget_message_date" href="https://t.me/chan/104"><time datetime="2026-12-20T07:49:23+00:00" class="time">07:49</time></a></div></div>';
  expect(await parseItems(source({ type: 'telegram_public' }), body)).toEqual([
    { title: '@u 在 Free $100', url: 'https://t.me/chan/104', excerpt: 'Details here. More.', publishedAt: Date.UTC(2026, 11, 20, 7, 49, 23) },
  ]);
});

describe.each(SOURCE_TYPES)('%s', (type) => {
  test.each(['<html><body>login</body></html>', '', '{}', '[]'])('rejects %j', async (body) => {
    await expect(parseItems(source({ type }), body)).rejects.toThrow();
  });
});

test('metaDescription prefers og:description in either attribute order', () => {
  expect(metaDescription('<meta name="description" content="b"><meta property="og:description" content="a &amp; c">')).toBe('a & c');
  expect(metaDescription("<meta content='It is \"ok\"' name='description'>")).toBe('It is "ok"');
  expect(metaDescription('<p>none</p>')).toBe('');
});

test('metaDescription stays fast on hostile markup', () => {
  const start = performance.now();
  for (const piece of ['<meta ', '<meta "', "<meta a='"]) metaDescription(piece.repeat(30_000));
  expect(performance.now() - start).toBeLessThan(500);
});

test('a Telegram reply is titled by its own text, not the quoted post', async () => {
  const body =
    '<div class="tgme_widget_message_wrap"><div data-post="chan/5"><a class="tgme_widget_message_reply"><div class="tgme_widget_message_text js-message_reply_text">Quoted</div></a>' +
    '<div class="tgme_widget_message_text js-message_text" dir="auto">Own text</div></div></div>';
  expect((await parseItems(source({ type: 'telegram_public' }), body))[0]?.title).toBe('Own text');
});

const atom = (...entries: string[]) => `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>f</title>${entries.join('')}</feed>`;
const GOOD_ENTRY = '<entry><title>Good</title><link rel="alternate" href="https://n.test/good"/><updated>2026-12-19T08:00:00Z</updated><summary>Body</summary></entry>';

test('an entry with an empty typed title is skipped without losing the rest of the feed', async () => {
  const body = atom('<entry><title type="html"></title><link rel="alternate" href="https://n.test/bad"/></entry>', GOOD_ENTRY);
  expect((await parseItems(source(), body)).map((entry) => entry.title)).toEqual(['Good']);
});

test('an entry with a date that is no date is kept as undated', async () => {
  const body = atom('<entry><title>Odd</title><link rel="alternate" href="https://n.test/odd"/><updated>soon</updated><published> never </published></entry>', GOOD_ENTRY);
  expect((await parseItems(source(), body)).map((entry) => [entry.title, entry.publishedAt])).toEqual([
    ['Odd', null],
    ['Good', Date.UTC(2026, 11, 19, 8)],
  ]);
});

test('papers with few votes are left out until they have gathered enough', async () => {
  const paper = (id: string, upvotes?: number) => ({ paper: { id, title: `Paper ${id}`, summary: 'Sum', submittedOnDailyAt: '2026-12-18T00:00:00Z', upvotes } });
  const body = JSON.stringify([paper('1', 19), paper('2', 20), paper('3')]);
  expect((await parseItems(source({ type: 'hf_papers' }), body)).map((found) => found.url)).toEqual(['https://huggingface.co/papers/2']);
});

test('GitHub Trending gives each repository with its text, language and stars, leaving out quiet ones', async () => {
  const repo = (path: string, text: string, stars: string) =>
    `<article class="Box-row"><a href="/login?return_to=x">Star</a><h2 class="h3 lh-condensed"><a data-x="{&quot;a&quot;}" href="/${path}" class="Link"><span>o /</span> r</a></h2>` +
    `<p class="col-9 color-fg-muted my-1">${text}</p><span itemprop="programmingLanguage">Rust</span><span>${stars} stars today</span></article>`;
  const body = `<html>${repo('acme/tool', 'Fast &amp; small tool', '2,976')}${repo('acme/quiet', 'x', '12')}</html>`;
  expect(await parseItems(source({ type: 'github_trending' }), body)).toEqual([
    {
      title: 'acme/tool: Fast & small tool',
      url: 'https://github.com/acme/tool',
      excerpt: 'Dự án mã nguồn mở đang nổi trên GitHub Trending, thêm 2976 sao hôm nay. Ngôn ngữ: Rust. Fast & small tool',
      publishedAt: null,
      key: 'acme/tool',
    },
  ]);
  await expect(parseItems(source({ type: 'github_trending' }), '<html>Sign in</html>')).rejects.toThrow();
});
