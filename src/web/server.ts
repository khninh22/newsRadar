import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { serve } from '@hono/node-server';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { NONCE, secureHeaders } from 'hono/secure-headers';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import type { Http } from '../http.ts';
import { isOwner, SESSION_LIFE, signIn, signOut } from '../owner.ts';
import { DAY, type Source } from '../types.ts';
import { ensureVisitor, findVisitor, isToken, NOBODY, newToken } from '../visitors.ts';
import { type Filter, filterQuery, HOME, NO_FILTER, OVERVIEW, parseFilter, SETTINGS, THEMES } from './filter.ts';
import { addOutputs } from './outputs.ts';
import { type PageData, shell } from './page.ts';
import { getDetail, getDigest, getMenu, getOverview, getStatus, getWaysOut, listStories, markRead, setSaved } from './queries.ts';
import { changeSettings, getSettings } from './settings.ts';

export interface WebDeps {
  db: Db;
  sources: Source[];
  config: Config;
  now: () => number;
  /** Off: only this machine is served. On: anyone who has the address. */
  open?: boolean;
  /** The public address, for links in the feed and the API. */
  address?: string;
  /** For trying a source before it is added. */
  http?: Http;
  log?: (message: string) => void;
}

type Env = { Variables: { visitor: number; token: string; secureHeadersNonce?: string } };
/** The part of a page that differs from one kind to the next. */
type Own = PageData extends infer Page ? (Page extends PageData ? Omit<Page, 'version' | 'now' | 'filter' | 'counts' | 'menu' | 'theme' | 'summaries' | 'owner'> : never) : never;

interface Asset {
  type: string;
  body: Uint8Array<ArrayBuffer>;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const STORY = '/s/:id{[0-9]{1,15}}';
const VISITOR = 'visitor';
const OWNER = 'owner';
const YEAR_SECONDS = 365 * 24 * 60 * 60;
/** Many phones share one address, so this is far above what a household needs. */
const NEW_BROWSERS_A_DAY = 50;
const CROWDED = 'crowded';
/** The forms here hold a few short fields and the path to go back to. */
const MAX_FORM_BYTES = 8 * 1024;
/** The browser app, made by `npm run build` from the folder `web`. */
const BUILT = join(import.meta.dirname, '..', '..', 'dist', 'web');
const TYPES: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#171c1a"/><g fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M8 24a16 16 0 0 1 16-16M14.500 24A9.500 9.500 0 0 1 24 14.500"/></g><circle cx="23" cy="23" r="2.800" fill="#66d3b2"/></svg>';

/** Only the files collected here can be served, so no request path ever reaches the disk. */
function loadAssets(): { files: Map<string, Asset>; version: string } {
  const files = new Map<string, Asset>([['icon.svg', { type: 'image/svg+xml', body: new TextEncoder().encode(ICON) }]]);
  for (const name of existsSync(BUILT) ? readdirSync(BUILT) : []) {
    const type = TYPES[extname(name)];
    if (type) files.set(name, { type, body: new Uint8Array(readFileSync(join(BUILT, name))) });
  }
  const hash = createHash('sha256');
  for (const asset of files.values()) hash.update(asset.body);
  return { files, version: hash.digest('hex').slice(0, 10) };
}

/** The path to go back to, or the front page when it would lead to another site. */
function localPath(back: unknown): string {
  const base = 'http://localhost';
  if (typeof back !== 'string' || !back.startsWith('/') || !URL.canParse(back, base)) return HOME;
  const url = new URL(back, base);
  return url.origin === base && !url.pathname.startsWith('//') ? url.pathname + url.search : HOME;
}

export function createApp({ db, sources, config, now, log, http, address = `http://localhost:${config.web.port}`, open = false }: WebDeps): Hono<Env> {
  const { files, version } = loadAssets();
  const app = new Hono<Env>();
  const byOwner = (c: Context<Env>) => isOwner(db, getCookie(c, OWNER) ?? '', now());
  if (!files.has('app.js')) log?.('Web: chưa có giao diện, hãy chạy "npm run build"');
  const joined = new Map<string, number>();
  let joinedOn = 0;
  /**
   * The row of this browser, made now if it has none. A made-up browser that saves a story is never cleared,
   * so one address may add only so many a day. The address is set by the Pages worker, never by the reader.
   */
  const visitorOf = (c: Context<Env>): number | typeof CROWDED => {
    if (c.var.visitor !== NOBODY) return c.var.visitor;
    const from = (open && c.req.header('x-client-ip')) || '';
    const day = Math.floor(now() / DAY);
    if (day !== joinedOn) {
      joined.clear();
      joinedOn = day;
    }
    const made = joined.get(from) ?? 0;
    if (from && made >= NEW_BROWSERS_A_DAY) return CROWDED;
    const visitor = ensureVisitor(db, c.var.token, now());
    if (from && visitor !== NOBODY) joined.set(from, made + 1);
    return visitor;
  };
  /** Data alone for the app that is already open, a whole page for a new visit. */
  const send = (c: Context<Env>, own: Own, filter: Filter = NO_FILTER, status: 200 | 404 = 200) => {
    const data = {
      version,
      now: now(),
      filter,
      counts: 'list' in own ? own.list.counts : listStories(db, filter, now(), c.var.visitor).counts,
      menu: getMenu(db, filter, now(), c.var.visitor),
      theme: THEMES.find((name) => name === getCookie(c, 'theme')) ?? 'auto',
      summaries: getCookie(c, 'summary') === '1',
      owner: byOwner(c),
      ...own,
    } as PageData;
    if (c.req.header('accept') !== 'application/json') return c.html(shell(data, c.get('secureHeadersNonce') ?? ''), status);
    // The same address also gives the page itself; going back must never show this text instead.
    c.header('cache-control', 'no-store');
    return c.json(data, status);
  };

  // A web page elsewhere could point its own domain at this machine; such requests carry that domain here.
  app.use(async (c, next) => {
    if (!open && !LOCAL_HOSTS.has(new URL(c.req.url).hostname)) return c.text('Chỉ mở được từ chính máy đang chạy radar.', 403);
    await next();
  });
  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        // The motion library adds a style element while something leaves the page.
        styleSrc: ["'self'", NONCE],
        scriptSrc: ["'self'"],
        fontSrc: ["'self'"],
        imgSrc: ["'self'"],
        connectSrc: ["'self'"],
        formAction: ["'self'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
      },
      // With 'no-referrer' browsers hide the origin of our own forms too, and csrf() would refuse them.
      referrerPolicy: 'same-origin',
    }),
  );

  app.get('/assets/*', (c) => {
    const asset = files.get(c.req.path.slice('/assets/'.length));
    if (!asset) return c.text('Không có file này.', 404);
    return c.body(asset.body, 200, { 'content-type': asset.type, 'cache-control': 'public, max-age=31536000, immutable' });
  });

  // Anyone can post, and a form is read into memory whole.
  app.use(bodyLimit({ maxSize: MAX_FORM_BYTES, onError: (c) => c.text('Biểu mẫu gửi lên quá lớn.', 413) }));
  // The tunnel speaks https outside and http to this program, so only the host is compared.
  app.use(csrf({ origin: (origin, c) => URL.canParse(origin) && new URL(origin).host === new URL(c.req.url).host }));
  app.use(async (c, next) => {
    await next();
    if (!c.res.headers.has('cache-control')) c.header('cache-control', 'private, no-cache');
    c.header('vary', 'accept');
    c.header('x-robots-tag', 'noindex');
  });

  // Before the cookies: programs keep none.
  addOutputs(app as unknown as Hono, { db, now, address });

  app.use(async (c, next) => {
    const known = getCookie(c, VISITOR) ?? '';
    const token = isToken(known) ? known : newToken();
    if (token !== known) setCookie(c, VISITOR, token, { path: '/', httpOnly: true, secure: open, sameSite: 'Lax', maxAge: YEAR_SECONDS });
    c.set('token', token);
    c.set('visitor', token === known ? findVisitor(db, token, now()) : NOBODY);
    await next();
  });

  app.on('GET', ['/', HOME], (c) => {
    const filter = parseFilter(new URL(c.req.url).searchParams);
    const list = listStories(db, filter, now(), c.var.visitor);
    const waysOut = list.total === 0 ? getWaysOut(db, filter, now(), c.var.visitor) : [];
    return send(c, { title: 'Tin mới', page: 'list', list, digest: getDigest(db, now(), c.var.visitor), waysOut }, filter);
  });

  app.get(STORY, (c) => {
    const id = Number(c.req.param('id'));
    if (!getDetail(db, id, c.var.visitor)) return c.notFound();
    // A program that opens links keeps no cookie and must not leave a row behind.
    const mine = getCookie(c, VISITOR) === c.var.token ? visitorOf(c) : NOBODY;
    if (mine !== CROWDED) c.set('visitor', mine);
    if (c.var.visitor !== NOBODY) markRead(db, c.var.visitor, id, now());
    const story = getDetail(db, id, c.var.visitor);
    if (!story) return c.notFound();
    const filter = parseFilter(new URL(c.req.url).searchParams);
    const list = listStories(db, filter, now(), c.var.visitor);
    return send(c, { title: story.title, page: 'detail', list, digest: getDigest(db, now(), c.var.visitor), story }, filter);
  });

  app.post(`${STORY}/save`, async (c) => {
    const id = Number(c.req.param('id'));
    if (!getDetail(db, id, c.var.visitor)) return c.notFound();
    const { on, back } = await c.req.parseBody();
    const visitor = visitorOf(c);
    if (visitor === CROWDED) return c.text('Mạng của bạn đã mở quá nhiều trình duyệt mới hôm nay, hãy thử lại vào ngày mai.', 429);
    if (visitor === NOBODY) return c.text('Đang có quá nhiều người lưu tin, hãy thử lại sau.', 503);
    setSaved(db, visitor, id, on === '1' ? now() : null);
    if (back !== undefined) return c.redirect(localPath(back), 303);
    const filter = parseFilter(new URL(c.req.url).searchParams);
    return c.redirect(`/s/${id}${filterQuery(filter, { page: filter.page })}`, 303);
  });

  app.post('/prefs', async (c) => {
    const form = await c.req.parseBody();
    const remember = (name: string, value: string) => setCookie(c, name, value, { path: '/', httpOnly: true, sameSite: 'Lax', maxAge: YEAR_SECONDS });
    const theme = THEMES.find((name) => name === form.theme);
    if (theme) remember('theme', theme);
    if (form.summary === '0' || form.summary === '1') remember('summary', form.summary);
    return c.redirect(localPath(form.back), 303);
  });

  app.get(OVERVIEW, (c) =>
    send(c, { title: 'Tổng quan', page: 'overview', overview: getOverview(db, now()), digest: getDigest(db, now(), c.var.visitor), status: getStatus(db, sources, config, now()) }),
  );
  app.get('/status', (c) => send(c, { title: 'Tình trạng', page: 'status', status: getStatus(db, sources, config, now()) }));

  app.get(SETTINGS, (c) => send(c, { title: 'Cài đặt', page: 'settings', settings: byOwner(c) ? getSettings(db, sources, config, now()) : null }));
  app.post('/vao', async (c) => {
    const { ma } = await c.req.parseBody();
    const token = signIn(db, typeof ma === 'string' ? ma : '', now());
    if (!token) return c.text('Link này đã dùng hoặc đã hết hạn. Nhắn /caidat cho bot để lấy link mới.', 422);
    setCookie(c, OWNER, token, { path: '/', httpOnly: true, secure: open, sameSite: 'Lax', maxAge: SESSION_LIFE / 1000 });
    return c.redirect(SETTINGS, 303);
  });
  app.post('/ra', (c) => {
    if (!byOwner(c)) return c.text('Bạn chưa đăng nhập.', 403);
    signOut(db);
    deleteCookie(c, OWNER, { path: '/' });
    return c.redirect(SETTINGS, 303);
  });
  app.post(SETTINGS, async (c) => {
    if (!byOwner(c)) return c.text('Phiên đăng nhập đã hết. Nhắn /caidat cho bot để vào lại.', 403);
    const form = Object.fromEntries(Object.entries(await c.req.parseBody()).filter((field): field is [string, string] => typeof field[1] === 'string'));
    const wrong = await changeSettings({ db, sources, config, http, now }, form);
    return wrong ? c.text(wrong, 422) : c.redirect(SETTINGS, 303);
  });

  app.notFound((c) => send(c, { title: 'Không có trang này', page: 'missing' }, NO_FILTER, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    log?.(`Web: LỖI ${error.message}`);
    return c.text('Radar gặp lỗi khi mở trang này. Hãy tải lại sau ít phút.', 500);
  });
  return app;
}

/** The radar keeps running when the port is taken; only the web is missing. */
export function startWeb(deps: WebDeps & { log: (message: string) => void }, port: number): { close: () => void } {
  const server = serve({ fetch: createApp(deps).fetch, hostname: '127.0.0.1', port }, () => deps.log(`Web: http://localhost:${port}`));
  server.on('error', (error: NodeJS.ErrnoException) => {
    deps.log(error.code === 'EADDRINUSE' ? `Web: cổng ${port} đang bận, đổi web.port trong config.yaml` : `Web: LỖI ${error.message}`);
  });
  return { close: () => void server.close() };
}
