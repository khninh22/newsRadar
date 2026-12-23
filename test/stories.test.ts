import { beforeEach, expect, test } from 'vitest';
import { type Db, openDb } from '../src/db.ts';
import { addArticle, mainArticle, otherSourceCount } from '../src/stories.ts';
import { DAY, HOUR, type RawItem, type Source } from '../src/types.ts';
import { item, NOW, source } from './helpers.ts';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

const A = source({ id: 'a', name: 'A' });
const B = source({ id: 'b', name: 'B' });
const add = (from: Source, over: Partial<RawItem>, now = NOW) => addArticle(db, from, item({ publishedAt: now, ...over }), now, { silent: false });
const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

test('one link from two sources is one story with two articles', () => {
  const first = add(A, { url: 'https://www.n.test/x/?utm_source=a', title: 'First title' });
  const second = add(B, { url: 'https://n.test/x', title: 'Completely different words' });
  expect(second).toEqual({ storyId: first.storyId, isNew: true });
  expect([count('stories'), count('articles')]).toEqual([1, 2]);
});

test('the same article twice from one source is stored once', () => {
  const first = add(A, {});
  expect(add(A, {})).toEqual({ storyId: first.storyId, isNew: false });
  expect(count('articles')).toBe(1);
});

test('the original link is kept for readers', () => {
  const { storyId } = add(A, { url: 'https://www.n.test/x/?utm_source=a' });
  expect(mainArticle(db, storyId).link).toBe('https://www.n.test/x/?utm_source=a');
});

test.each([
  [6, 1],
  [8, 2],
])('a shared CVE %i days apart gives %i stories', (days, stories) => {
  add(A, { url: 'https://n.test/1', title: 'Attackers abuse CVE-2026-11111' }, NOW - days * DAY);
  add(B, { url: 'https://n.test/2', title: 'Vendor ships fix for cve-2026-11111 today' });
  expect(count('stories')).toBe(stories);
});

test.each([
  ['47 hours', 47, B, 1],
  ['49 hours', 49, B, 2],
  ['another category', 1, source({ id: 'c', name: 'C', category: 'tech' }), 2],
])('similar titles, %s', (_name, hours, from, stories) => {
  add(A, { url: 'https://n.test/1', title: 'Node.js patches critical JSON.parse RCE' }, NOW - hours * HOUR);
  add(from, { url: 'https://n.test/2', title: 'Critical JSON.parse RCE patched in Node.js' });
  expect(count('stories')).toBe(stories);
});

test('deals need nearly identical titles', () => {
  const deal = (id: string) => source({ id, name: id, category: 'deal' });
  add(deal('d1'), { url: 'https://n.test/1', title: 'Acme VPS 2GB 50% off yearly plan coupon' });
  add(deal('d2'), { url: 'https://n.test/2', title: 'Acme VPS 4GB 50% off yearly plan coupon' });
  expect(count('stories')).toBe(2);
  add(deal('d3'), { url: 'https://n.test/3', title: 'Acme VPS 4GB 50% off yearly plan coupon!' });
  expect(count('stories')).toBe(2);
});

test('a KEV entry merges on its own CVE and never on a similar title', () => {
  const kev = source({ id: 'cisa_kev', name: 'CISA KEV', type: 'cisa_kev', trust: 3 });
  const flaw = (n: number) => ({ url: `https://nvd.test/${n}`, title: `Mitel MiCollab OS Command Injection Vulnerability (CVE-2026-1000${n})`, key: `CVE-2026-1000${n}` });
  add(kev, flaw(1));
  add(kev, flaw(2));
  expect(count('stories')).toBe(2);
  const report = add(A, { url: 'https://n.test/r', title: 'Mitel bug CVE-2026-10003 exploited' });
  expect(add(kev, flaw(3)).storyId).toBe(report.storyId);
});

test('advisories for different CVEs with the same wording stay apart', () => {
  add(A, { url: 'https://n.test/1', title: 'Acronis Backup Flaw Exploited (CVE-2026-10001)' });
  add(B, { url: 'https://n.test/2', title: 'Acronis Backup Flaw Exploited (CVE-2026-10002)' });
  expect(count('stories')).toBe(2);
});

test('the most trusted article leads whatever the order, and ties go to the first', () => {
  const official = source({ id: 'o', name: 'O', trust: 3 });
  const { storyId } = add(A, { title: 'From A' }, NOW - 2);
  add(B, { title: 'From B' }, NOW - 1);
  expect(mainArticle(db, storyId).title).toBe('From A');
  add(official, { title: 'Official' });
  expect(mainArticle(db, storyId).title).toBe('Official');
});

test('tags of one site count as a single source', () => {
  const tag = (id: string) => source({ id, name: 'OzBargain', category: 'deal' });
  const { storyId } = add(tag('t1'), {});
  add(tag('t2'), {});
  add(tag('t3'), {});
  expect(otherSourceCount(db, storyId)).toBe(0);
  add(source({ id: 'v', name: 'V2EX', category: 'deal' }), {});
  expect(otherSourceCount(db, storyId)).toBe(1);
});

const pair = (first: string, second: string) => {
  add(A, { url: 'https://n.test/p1', title: first });
  add(B, { url: 'https://n.test/p2', title: second });
  return count('stories');
};

test.each([
  ['1Password links November security breach to fake job interview', 'Fake Job Interview Led to 1Password Data Breach'],
  ['Introducing GPT-Live-1.2 with full-duplex video', 'OpenAI launches GPT-Live-1.2 with full-duplex video'],
  ['New Barracuda ESG vulnerability exploited in zero-day attacks', 'Barracuda Warns of Third Exploited ESG Vulnerability Since November'],
])('real coverage of one event merges: %s', (first, second) => {
  expect(pair(first, second)).toBe(1);
});

test.each([
  ['New Barracuda ESG vulnerability exploited in zero-day attacks', 'Critical Ping Identity Vulnerability Exploited in Attacks'],
  ['OpenAI launches Skydive', 'OpenAI launches Operator'],
  ['Anthropic launches Claude Code', 'Anthropic launches Claude Quick Write'],
  ['Google releases Gemini Decision 2 model', 'Google releases Gemini Decision 3 model'],
  ['datasette-import-from-url tool version 0.1a1', 'datasette-import-from-url tool version 0.1a2'],
])('different news stays apart: %s', (first, second) => {
  expect(pair(first, second)).toBe(2);
});

test('short identical headlines still merge', () => {
  expect(pair('Adobe Must Die', 'Adobe must die')).toBe(1);
});

test('two KEV entries named by one report stay separate stories', () => {
  const kev = source({ id: 'cisa_kev', name: 'CISA KEV', type: 'cisa_kev', trust: 3 });
  const entry = (cve: string) => ({ url: `https://nvd.test/${cve}`, title: `Ivanti Flaw (${cve})`, key: cve });
  const report = add(A, { url: 'https://n.test/r', title: 'Ivanti chain CVE-2026-10001 and CVE-2026-10002 exploited' });
  expect(add(kev, entry('CVE-2026-10001')).storyId).toBe(report.storyId);
  const second = add(kev, entry('CVE-2026-10002'));
  expect(second.storyId).not.toBe(report.storyId);
  expect(mainArticle(db, second.storyId).title).toContain('CVE-2026-10002');
});

test('keyed items and items of one source never merge by wording', () => {
  const models = source({ id: 'or', name: 'OpenRouter', category: 'deal', type: 'openrouter_free' });
  const model = (n: number, name: string) => ({ url: `https://or.test/${n}`, title: `OpenRouter mở miễn phí model Meta: Llama 5 ${name} (free)`, key: name });
  add(models, model(1, 'Scout'));
  add(models, model(2, 'Maverick'));
  add(A, { url: 'https://n.test/1', title: 'Weekly security review for enterprise teams part one' });
  add(A, { url: 'https://n.test/2', title: 'Weekly security review for enterprise teams part two' });
  expect(count('stories')).toBe(4);
});

test('a quiet story speaks up when an established source covers it', () => {
  const { storyId } = addArticle(db, A, item({}), NOW, { silent: true });
  addArticle(db, B, item({}), NOW, { silent: true });
  const silent = () => (db.prepare('SELECT silent FROM stories WHERE id = ?').get(storyId) as { silent: number }).silent;
  expect(silent()).toBe(1);
  add(source({ id: 'c', name: 'C' }), {});
  expect(silent()).toBe(0);
});
