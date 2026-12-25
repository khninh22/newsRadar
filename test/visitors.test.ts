import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { beforeEach, expect, test } from 'vitest';
import { backup } from '../src/backup.ts';
import { loadConfig } from '../src/config.ts';
import { type Db, openDb } from '../src/db.ts';
import { addArticle } from '../src/stories.ts';
import { DAY } from '../src/types.ts';
import { ensureVisitor, findVisitor, NOBODY, newToken } from '../src/visitors.ts';
import type { PageData } from '../src/web/page.ts';
import { createApp } from '../src/web/server.ts';
import { item, NOW, source } from './helpers.ts';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

const visitors = () => db.prepare('SELECT count(*) FROM visitors').pluck().get();

test('a browser is remembered while it is used and forgotten after 90 idle days', () => {
  const token = newToken();
  expect(findVisitor(db, token, NOW)).toBe(NOBODY);
  const id = ensureVisitor(db, token, NOW);
  expect(id).not.toBe(NOBODY);
  expect(ensureVisitor(db, token, NOW)).toBe(id);
  expect(findVisitor(db, token, NOW + 80 * DAY)).toBe(id);
  expect(findVisitor(db, token, NOW + 160 * DAY)).toBe(id);
  expect(findVisitor(db, token, NOW + 251 * DAY)).toBe(NOBODY);
  ensureVisitor(db, newToken(), NOW + 251 * DAY);
  expect(visitors()).toBe(1);
});

test('tokens are not readable in the database, and made-up ones are refused', () => {
  const token = newToken();
  ensureVisitor(db, token, NOW);
  expect(JSON.stringify(db.prepare('SELECT * FROM visitors').all())).not.toContain(token);
  for (const bad of ['', 'x', 'a'.repeat(5000)]) expect(ensureVisitor(db, bad, NOW)).toBe(NOBODY);
  expect(visitors()).toBe(1);
});

const HOST = 'https://tin.example.workers.dev';
const app = () => createApp({ db, sources: [source()], config: loadConfig('config.yaml'), now: () => NOW, open: true });
const get = (path: string, cookie = '') => app().request(HOST + path, { headers: cookie ? { cookie } : {} });
const stories = async (path: string, cookie: string) => {
  const page = (await (await app().request(HOST + path, { headers: { accept: 'application/json', ...(cookie && { cookie }) } })).json()) as PageData;
  return page.page === 'list' ? page.list.stories : [];
};
const save = (id: number, cookie = '') =>
  app().request(`${HOST}/s/${id}/save`, { method: 'POST', body: new URLSearchParams({ on: '1' }), headers: { origin: HOST, ...(cookie && { cookie }) } });
const cookieOf = (response: Response) => /visitor=[^;]+/.exec(response.headers.get('set-cookie') ?? '')?.[0] ?? '';

test('anyone can open every page without signing in', async () => {
  const { storyId } = addArticle(db, source(), item(), NOW, { silent: false });
  for (const path of ['/', `/s/${storyId}`, '/status', '/?cat=ai']) expect([path, (await get(path)).status]).toEqual([path, 200]);
  expect((await get('/login')).status).toBe(404);
});

test('the browser gets a private cookie once, and robots leave no trace', async () => {
  const { storyId } = addArticle(db, source(), item(), NOW, { silent: false });
  const first = await get(`/s/${storyId}`);
  expect(first.headers.get('set-cookie')).toMatch(/visitor=.*HttpOnly.*Secure.*SameSite=Lax/);
  expect(visitors()).toBe(0);
  expect(cookieOf(await get('/', cookieOf(first)))).toBe('');
});

test('each browser has its own saved and read stories', async () => {
  const { storyId } = addArticle(db, source(), item(), NOW, { silent: false });
  const one = cookieOf(await get('/'));
  const two = cookieOf(await get('/'));
  await save(storyId, one);
  await get(`/s/${storyId}`, two);
  const marks = async (cookie: string, path = '/') => (await stories(path, cookie)).map(({ read, saved }) => ({ read, saved }));
  expect(await marks(one, '/?view=saved')).toEqual([{ read: false, saved: true }]);
  expect(await marks(two, '/?view=saved')).toEqual([]);
  expect(await marks(two)).toEqual([{ read: true, saved: false }]);
  expect(await marks('')).toEqual([{ read: false, saved: false }]);
});

test('saving works on the very first visit', async () => {
  const { storyId } = addArticle(db, source(), item(), NOW, { silent: false });
  const response = await save(storyId);
  expect((await stories('/?view=saved', cookieOf(response))).map((story) => story.id)).toEqual([storyId]);
});

test('a database from the time of accounts opens with its stories', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'radar-')), 'radar.db');
  const old = openDb(path);
  const { storyId } = addArticle(old, source(), item(), NOW, { silent: false });
  old.exec(`DROP TABLE marks; DROP TABLE visitors;
    CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL); INSERT INTO people VALUES (1, 'x');
    CREATE TABLE login_codes (hash TEXT PRIMARY KEY, person_id INTEGER REFERENCES people (id), expires_at INTEGER);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, person_id INTEGER REFERENCES people (id), seen_at INTEGER); INSERT INTO sessions VALUES ('h', 1, 1);
    CREATE TABLE marks (person_id INTEGER REFERENCES people (id), story_id INTEGER REFERENCES stories (id), read_at INTEGER, saved_at INTEGER)`);
  old.prepare('INSERT INTO marks VALUES (1, ?, 5, NULL)').run(storyId);
  old.close();
  openDb(path).close();
  const opened = openDb(path);
  expect(opened.prepare('SELECT id FROM stories').pluck().all()).toEqual([storyId]);
  expect(opened.prepare("SELECT name FROM sqlite_master WHERE name IN ('people', 'login_codes', 'sessions')").all()).toEqual([]);
  expect(ensureVisitor(opened, newToken(), NOW)).toBeGreaterThan(0);
  opened.close();
});

test('a backup can be opened again, and only the newest 7 stay', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'radar-'));
  for (let day = 1; day <= 8; day++) writeFileSync(join(dir, `radar-2026-12-0${day}.db`), 'x');
  writeFileSync(join(dir, 'notes.txt'), 'x');
  addArticle(db, source(), item(), NOW, { silent: false });
  const path = await backup(db, dir, NOW);
  expect(path).toBe(join(dir, 'radar-2026-12-20.db'));
  const copy = new Database(path, { readonly: true });
  expect(copy.prepare('SELECT count(*) FROM stories').pluck().get()).toBe(1);
  copy.close();
  expect(readdirSync(dir).sort()).toEqual(['notes.txt', ...[3, 4, 5, 6, 7, 8].map((day) => `radar-2026-12-0${day}.db`), 'radar-2026-12-20.db']);
});

test('one address can make only 50 new browsers a day', async () => {
  const { storyId } = addArticle(db, source(), item(), NOW, { silent: false });
  let time = NOW;
  const one = createApp({ db, sources: [source()], config: loadConfig('config.yaml'), now: () => time, open: true });
  const saveFrom = (ip: string, cookie = '') =>
    one.request(`${HOST}/s/${storyId}/save`, { method: 'POST', body: new URLSearchParams({ on: '1' }), headers: { origin: HOST, 'x-client-ip': ip, ...(cookie && { cookie }) } });

  const first = await saveFrom('203.0.113.7');
  expect(first.status).toBe(303);
  for (let n = 2; n <= 50; n++) expect((await saveFrom('203.0.113.7')).status).toBe(303);
  expect((await saveFrom('203.0.113.7')).status).toBe(429);
  expect(visitors()).toBe(50);

  // A browser that is already known, and another address, are not held back.
  expect((await saveFrom('203.0.113.7', cookieOf(first))).status).toBe(303);
  expect((await saveFrom('203.0.113.8')).status).toBe(303);
  // Opening a story does not make a row either once the address is over its share.
  const token = `visitor=${newToken()}`;
  await one.request(`${HOST}/s/${storyId}`, { headers: { cookie: token, 'x-client-ip': '203.0.113.7' } });
  expect(visitors()).toBe(51);

  time = NOW + DAY;
  expect((await saveFrom('203.0.113.7')).status).toBe(303);
});

test('when the table is full, the browser idle longest without saved stories makes room', () => {
  const { storyId } = addArticle(db, source(), item(), NOW, { silent: false });
  const fill = db.prepare('INSERT INTO visitors (id, hash, seen_at) VALUES (?, ?, ?)');
  db.transaction(() => {
    for (let id = 1; id <= 20_000; id++) fill.run(id, `made-up-${id}`, NOW + id);
  })();
  db.prepare('INSERT INTO marks (visitor_id, story_id, saved_at) VALUES (1, ?, ?)').run(storyId, NOW);

  const reader = ensureVisitor(db, newToken(), NOW + DAY);
  expect(reader).not.toBe(NOBODY);
  expect(visitors()).toBe(20_000);
  expect(db.prepare('SELECT id FROM visitors WHERE id IN (1, 2, 3)').pluck().all()).toEqual([1, 3]);
});
