import { z } from 'zod';
import type { Http } from './http.ts';
import { MINUTE } from './types.ts';

/** Reddit turns away programs that do not sign in, so subreddits are read through its official API with a key of the owner's. */
const API = 'https://oauth.reddit.com/';
const TOKEN_URL = 'https://www.reddit.com/api/v1/access_token';
const AGENT = 'web:newsradar:v1.0';
export const NO_REDDIT_KEY = 'Chưa có khóa Reddit. Xem mục Reddit trong README.md.';

export interface RedditKey {
  id: string;
  secret: string;
}

export function redditKey(env: NodeJS.ProcessEnv): RedditKey | null {
  const id = env.REDDIT_CLIENT_ID?.trim();
  const secret = env.REDDIT_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

/** Any address of a subreddit becomes its best posts of the day. */
export function redditFeed(address: string): string | null {
  const name = /^https?:\/\/(?:www\.|old\.|new\.)?reddit\.com\/r\/(\w{2,30})(?:[/?#].*)?$/i.exec(address)?.[1];
  return name ? `${API}r/${name}/top?t=day&limit=50&raw_json=1` : null;
}

/** Pages of Reddit itself, its pictures and its videos. */
export function onReddit(url: string): boolean {
  return URL.canParse(url) && /(^|\.)(reddit\.com|redd\.it)$/.test(new URL(url).hostname);
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });

/** Signs requests to the Reddit API; every other address goes through untouched. */
export function withReddit(http: Http, key: RedditKey | null, now: () => number): Http {
  let token: Promise<string> | null = null;
  let until = 0;

  async function signIn({ id, secret }: RedditKey): Promise<string> {
    const response = await http(TOKEN_URL, {
      body: 'grant_type=client_credentials',
      headers: { authorization: `Basic ${btoa(`${id}:${secret}`)}`, 'content-type': 'application/x-www-form-urlencoded', 'user-agent': AGENT },
    });
    if (response.status !== 200) throw new Error(`Reddit không nhận khóa (HTTP ${response.status})`);
    const parsed = tokenSchema.safeParse(JSON.parse(response.body));
    if (!parsed.success) throw new Error('Reddit không nhận khóa');
    until = now() + parsed.data.expires_in * 1000 - MINUTE;
    return parsed.data.access_token;
  }

  function currentToken(owner: RedditKey): Promise<string> {
    if (token && now() < until) return token;
    // Until the answer says how long it lasts, those who ask meanwhile share this one.
    until = Number.POSITIVE_INFINITY;
    const asked = signIn(owner);
    token = asked;
    asked.catch(() => {
      if (token === asked) token = null;
    });
    return asked;
  }

  return async (url, options) => {
    if (!url.startsWith(API)) return http(url, options);
    if (!key) throw new Error(NO_REDDIT_KEY);
    const ask = async () => {
      const used = currentToken(key);
      const headers = { ...options?.headers, authorization: `Bearer ${await used}`, 'user-agent': AGENT };
      return { used, response: await http(url, { ...options, headers }) };
    };
    const first = await ask();
    if (first.response.status !== 401) return first.response;
    if (token === first.used) token = null;
    return (await ask()).response;
  };
}
