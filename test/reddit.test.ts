import { expect, test } from 'vitest';
import { collect } from '../src/collect.ts';
import { openDb } from '../src/db.ts';
import { parseItems } from '../src/fetchers.ts';
import { createHttp, type Http, type HttpOptions } from '../src/http.ts';
import { NO_REDDIT_KEY, redditFeed, withReddit } from '../src/reddit.ts';
import { HOUR } from '../src/types.ts';
import { NOW, ok, source } from './helpers.ts';

const FEED = 'https://oauth.reddit.com/r/selfhosted/top?t=day&limit=50&raw_json=1';
const post = (data: object) => ({
  kind: 't3',
  data: { title: 'A tool', url: 'https://tool.test/x', permalink: '/r/selfhosted/comments/1/a_tool/', selftext: '', score: 300, created_utc: NOW / 1000 - 3600, is_self: false, over_18: false, stickied: false, ...data },
});
const listing = (...posts: object[]) => JSON.stringify({ kind: 'Listing', data: { children: posts } });

test('an address of a subreddit is read through the official API', () => {
  for (const address of ['https://www.reddit.com/r/selfhosted', 'https://reddit.com/r/selfhosted/', 'https://old.reddit.com/r/selfhosted/top/.rss?t=day']) expect(redditFeed(address)).toBe(FEED);
  expect(redditFeed('https://www.reddit.com/user/someone')).toBeNull();
  expect(redditFeed('https://evil.test/r/selfhosted')).toBeNull();
});

test('posts with enough votes come in, linking to the article or to the talk', async () => {
  const body = listing(
    post({}),
    post({ title: 'My setup', is_self: true, url: 'https://www.reddit.com/r/selfhosted/comments/2/', permalink: '/r/selfhosted/comments/2/my_setup/', selftext: 'How I did it' }),
    post({ title: 'A picture', url: 'https://i.redd.it/x.png', permalink: '/r/selfhosted/comments/3/p/' }),
    post({ title: 'Quiet', score: 3 }),
    post({ title: 'Adult', over_18: true }),
    post({ title: 'Rules', stickied: true }),
  );
  const items = await parseItems(source({ type: 'reddit' }), body);
  expect(items.map((item) => [item.title, item.url, item.excerpt])).toEqual([
    ['A tool', 'https://tool.test/x', ''],
    ['My setup', 'https://www.reddit.com/r/selfhosted/comments/2/my_setup/', 'How I did it'],
    ['A picture', 'https://www.reddit.com/r/selfhosted/comments/3/p/', ''],
  ]);
  expect(items[0]?.publishedAt).toBe(NOW - HOUR);
  await expect(parseItems(source({ type: 'reddit' }), '{"error":403}')).rejects.toThrow();
});

function reddit(expired: string[] = []) {
  const calls: { url: string; options: HttpOptions | undefined }[] = [];
  let tokens = 0;
  const http: Http = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('access_token')) return ok(JSON.stringify({ access_token: `t${++tokens}`, expires_in: 3600 }));
    if (expired.includes(options?.headers?.authorization ?? '')) return { status: 401, body: '' };
    return ok(listing(post({})));
  };
  return { calls, http };
}

test('one sign-in serves every subreddit until it runs out', async () => {
  const { calls, http } = reddit();
  let now = NOW;
  const read = withReddit(http, { id: 'id', secret: 'secret' }, () => now);
  await Promise.all([read(FEED), read(FEED)]);
  expect(calls.map((call) => call.url)).toEqual(['https://www.reddit.com/api/v1/access_token', FEED, FEED]);
  expect(calls[0]?.options).toMatchObject({ body: 'grant_type=client_credentials', headers: { authorization: `Basic ${btoa('id:secret')}` } });
  expect(calls[1]?.options?.headers?.authorization).toBe('Bearer t1');
  now += HOUR;
  await read(FEED);
  expect(calls.at(-1)?.options?.headers?.authorization).toBe('Bearer t2');
});

test('a refused token is renewed once', async () => {
  const { calls, http } = reddit(['Bearer t1']);
  expect((await withReddit(http, { id: 'id', secret: 's' }, () => NOW)(FEED)).status).toBe(200);
  expect(calls).toHaveLength(4);
});

test('other sites never see the key, and without a key Reddit is not asked', async () => {
  const { calls, http } = reddit();
  await withReddit(http, { id: 'id', secret: 's' }, () => NOW)('https://n.test/feed');
  expect(calls).toEqual([{ url: 'https://n.test/feed', options: undefined }]);
  await expect(withReddit(http, null, () => NOW)(FEED)).rejects.toThrow(NO_REDDIT_KEY);
  expect(calls).toHaveLength(1);
});

test('a body is posted, and a redirect to another site drops the authorization', async () => {
  const seen: { url: string; method: string | undefined; auth: string | undefined }[] = [];
  const http = createHttp(async (url, init) => {
    seen.push({ url, method: init.method, auth: (init.headers as Record<string, string>).authorization });
    return url.includes('a.test') ? new Response(null, { status: 302, headers: { location: 'https://b.test/' } }) : new Response('x');
  });
  await http('https://a.test/', { body: 'q=1', headers: { authorization: 'Bearer t' } });
  expect(seen).toEqual([{ url: 'https://a.test/', method: 'POST', auth: 'Bearer t' }, { url: 'https://b.test/', method: undefined, auth: undefined }]);
});

test('pages of Reddit itself are never opened for a description', async () => {
  const { calls, http } = reddit();
  const talk: Http = async (url, options) => (url === FEED ? ok(listing(post({ is_self: true }))) : http(url, options));
  const db = openDb(':memory:');
  await collect({ db, sources: [source({ type: 'reddit', url: FEED })], http: talk, now: () => NOW });
  expect(db.prepare('SELECT count(*) FROM articles').pluck().get()).toBe(1);
  expect(calls).toEqual([]);
});
