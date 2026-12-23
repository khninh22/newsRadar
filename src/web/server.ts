import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { serve } from '@hono/node-server';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import type { Source } from '../types.ts';
import { ensureVisitor, findVisitor, isToken, NOBODY, newToken } from '../visitors.ts';
import { filterQuery, getDetail, getDigest, getMenu, getStatus, getWaysOut, listStories, markRead, parseFilter, setSaved } from './queries.ts';
import { HOME, messagePage, type Shell, statusPage, storiesPage, THEMES } from './views.ts';

export interface WebDeps {
  db: Db;
  sources: Source[];
  config: Config;
  now: () => number;
  /** Off: only this machine is served. On: anyone who has the address. */
  open?: boolean;
  log?: (message: string) => void;
}

type Env = { Variables: { visitor: number; token: string } };

interface Asset {
  type: string;
  body: Uint8Array<ArrayBuffer>;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const STORY = '/s/:id{[0-9]{1,15}}';
const VISITOR = 'visitor';
const YEAR_SECONDS = 365 * 24 * 60 * 60;
/** The forms here hold a few short fields and the path to go back to. */
const MAX_FORM_BYTES = 8 * 1024;
const FONT_WEIGHTS = [400, 500, 600, 700];
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#171c1a"/><g fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M8 24a16 16 0 0 1 16-16M14.500 24A9.500 9.500 0 0 1 24 14.500"/></g><circle cx="23" cy="23" r="2.800" fill="#66d3b2"/></svg>';

/** Only the files collected here can be served, so no request path ever reaches the disk. */
function loadAssets(): { files: Map<string, Asset>; version: string } {
  const files = new Map<string, Asset>();
  const fonts = dirname(createRequire(import.meta.url).resolve('@fontsource/be-vietnam-pro/400.css'));
  const faces = FONT_WEIGHTS.map((weight) => readFileSync(join(fonts, `${weight}.css`), 'utf8'))
    .join('\n')
    .replace(/url\(\.\/files\/([\w-]+\.woff2)\) format\('woff2'\)[^;]*;/g, (_match, name: string) => {
      files.set(`fonts/${name}`, { type: 'font/woff2', body: new Uint8Array(readFileSync(join(fonts, 'files', name))) });
      return `url(/assets/fonts/${name}) format('woff2');`;
    });
  const text = (type: string, body: string): Asset => ({ type, body: new TextEncoder().encode(body) });
  files.set('style.css', text('text/css; charset=utf-8', faces + readFileSync(join(import.meta.dirname, 'style.css'), 'utf8')));
  files.set('app.js', text('text/javascript; charset=utf-8', readFileSync(join(import.meta.dirname, 'app.js'), 'utf8')));
  files.set('icon.svg', text('image/svg+xml', ICON));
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

export function createApp({ db, sources, config, now, log, open = false }: WebDeps): Hono<Env> {
  const { files, version } = loadAssets();
  const app = new Hono<Env>();
  const plainFilter = parseFilter(new URLSearchParams());
  const shell = (c: Context<Env>, over: Partial<Shell> & Pick<Shell, 'title' | 'page'>): Shell => {
    const { pathname, search } = new URL(c.req.url);
    return {
      version,
      filter: plainFilter,
      counts: over.counts ?? listStories(db, plainFilter, now(), c.var.visitor).counts,
      menu: getMenu(db, over.filter ?? plainFilter, now(), c.var.visitor),
      theme: THEMES.find((name) => name === getCookie(c, 'theme')) ?? 'auto',
      summaries: getCookie(c, 'summary') === '1',
      here: c.req.method === 'GET' ? pathname + search : HOME,
      ...over,
    };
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
        styleSrc: ["'self'"],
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
    c.header('cache-control', 'private, no-cache');
    c.header('x-robots-tag', 'noindex');
  });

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
    return c.html(storiesPage(shell(c, { title: 'Tin mới', page: 'list', filter, counts: list.counts }), list, null, getDigest(db, now(), c.var.visitor), now(), list.total === 0 ? getWaysOut(db, filter, now(), c.var.visitor) : []));
  });

  app.get(STORY, (c) => {
    const id = Number(c.req.param('id'));
    if (!getDetail(db, id, c.var.visitor)) return c.notFound();
    // A program that opens links keeps no cookie and must not leave a row behind.
    if (getCookie(c, VISITOR) === c.var.token) c.set('visitor', ensureVisitor(db, c.var.token, now()));
    if (c.var.visitor !== NOBODY) markRead(db, c.var.visitor, id, now());
    const story = getDetail(db, id, c.var.visitor);
    const filter = parseFilter(new URL(c.req.url).searchParams);
    const list = listStories(db, filter, now(), c.var.visitor);
    return c.html(storiesPage(shell(c, { title: story?.title ?? '', page: 'detail', filter, counts: list.counts }), list, story, getDigest(db, now(), c.var.visitor), now()));
  });

  app.post(`${STORY}/save`, async (c) => {
    const id = Number(c.req.param('id'));
    if (!getDetail(db, id, c.var.visitor)) return c.notFound();
    const { on, back } = await c.req.parseBody();
    const visitor = ensureVisitor(db, c.var.token, now());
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

  app.get('/status', (c) => c.html(statusPage(shell(c, { title: 'Tình trạng', page: 'status' }), getStatus(db, sources, config, now()), now())));

  app.notFound((c) => c.html(messagePage(shell(c, { title: 'Không có trang này', page: 'status' }), 'Không có trang này', 'Tin có thể đã bị xóa vì quá 90 ngày, hoặc địa chỉ bị sai.'), 404));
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
