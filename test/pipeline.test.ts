import { expect, test } from 'vitest';
import type { LlmProvider } from '../src/ai.ts';
import { loadConfig } from '../src/config.ts';
import { type CycleDeps, runCycle, statsText } from '../src/cycle.ts';
import { openDb } from '../src/db.ts';
import { HOUR, MINUTE } from '../src/types.ts';
import { kev, NOW, ok, rss, source } from './helpers.ts';

function setup() {
  let now = NOW;
  const pages: Record<string, string> = {};
  const sent: string[] = [];
  const logs: string[] = [];
  const llm: LlmProvider = {
    id: 'groq',
    maxRequests: 1000,
    maxTokens: 200_000,
    async complete(_system, user) {
      const ids = [...user.matchAll(/"id":(\d+)/g)].map((m) => Number(m[1]));
      return {
        tokens: 100,
        text: JSON.stringify({
          items: ids.map((id) => ({ id, title_vi: `Tin ${id}`, summary_vi: 'Tóm tắt.', category: 'security', importance: 5, reason_vi: '' })),
        }),
      };
    },
  };
  const deps: CycleDeps = {
    db: openDb(':memory:'),
    config: loadConfig('config.yaml'),
    sources: [source(), source({ id: 'cisa_kev', name: 'CISA KEV', type: 'cisa_kev', url: 'https://kev.test/', trust: 3 })],
    providers: [llm],
    http: async (url) => ok(pages[url] ?? ''),
    messenger: { send: async (html) => sent.push(html), edit: async () => {} },
    now: () => now,
    log: (message) => logs.push(message),
  };
  return { deps, pages, sent, logs, advance: (ms: number) => (now += ms) };
}

test('quiet first run, then one alert per piece of news', async () => {
  const { deps, pages, sent, advance } = setup();
  pages['https://feed.test/rss'] = rss([{ title: 'Old browser bug', link: 'https://n.test/old', date: NOW - HOUR }]);
  pages['https://kev.test/'] = kev([{ cve: 'CVE-2026-10001', added: '2026-12-19' }]);
  await runCycle(deps);
  advance(10 * MINUTE);
  await runCycle(deps);
  expect(sent).toEqual([]);

  pages['https://feed.test/rss'] = rss([{ title: 'Fresh kernel exploit', link: 'https://n.test/new', date: NOW }]);
  pages['https://kev.test/'] = kev([{ cve: 'CVE-2026-10001', added: '2026-12-19' }, { cve: 'CVE-2026-10002', added: '2026-12-20', name: 'Mail Server Takeover' }]);
  advance(10 * MINUTE);
  await runCycle(deps);
  expect(sent).toHaveLength(2);
  expect(sent[0]).toContain('đang bị khai thác · CVE-2026-10002');
  expect(sent[1]).toContain('Fresh kernel exploit');

  for (let i = 0; i < 5; i++) {
    advance(10 * MINUTE);
    await runCycle(deps);
  }
  expect(sent).toHaveLength(2);
});

test('a broken stage is logged and the others still run', async () => {
  const { deps, sent, logs } = setup();
  deps.db.prepare("INSERT INTO notifications (key, kind, text, created_at) VALUES ('source:x:1', 'system', 'cảnh báo', 0)").run();
  deps.sources = null as never;
  await runCycle(deps);
  expect(logs.join('\n')).toMatch(/collect: LỖI/);
  expect(sent).toEqual(['cảnh báo']);
});

test('stats report volumes, quota use and failing sources', async () => {
  const { deps, pages } = setup();
  pages['https://feed.test/rss'] = rss([{ title: 'A', link: 'https://n.test/a', date: NOW }]);
  await runCycle(deps);
  deps.db.prepare("INSERT INTO ai_usage VALUES ('2026-12-20', 'groq', 3, 4500)").run();
  // One miss is not worth a word yet, the third in a row is.
  expect(statsText(deps.db, deps.sources, NOW)).toContain('Nguồn lỗi (0/2)');
  deps.db.prepare('UPDATE sources_state SET failures = 3 WHERE failures > 0').run();
  const text = statsText(deps.db, deps.sources, NOW);
  expect(text).toContain('Tin mới 24 giờ: 1');
  expect(text).toContain('groq: 3 lượt, 4500 token');
  expect(text).toContain('Nguồn lỗi (1/2): CISA KEV');
});
