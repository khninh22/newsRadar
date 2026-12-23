import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig, loadSources } from '../src/config.ts';

function tempFile(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'radar-')), 'file.yaml');
  writeFileSync(path, content);
  return path;
}

test('the shipped source list is complete and unique', () => {
  const sources = loadSources('sources.yaml');
  const count = (category: string) => sources.filter((s) => s.category === category).length;
  expect(sources).toHaveLength(39);
  expect(new Set(sources.map((s) => s.id)).size).toBe(39);
  expect([count('security'), count('ai'), count('tech'), count('deal')]).toEqual([10, 8, 7, 14]);
});

test('a duplicate source id is rejected by name', () => {
  const one = '- { id: twice, name: A, type: rss, category: ai, interval_minutes: 5, trust: 1, url: "https://a.test/" }\n';
  expect(() => loadSources(tempFile(one + one))).toThrow(/twice/);
});

test('a non-http source URL is rejected and names the source', () => {
  const bad = '- { id: local, name: A, type: rss, category: ai, interval_minutes: 5, trust: 1, url: "file:///etc/passwd" }\n';
  expect(() => loadSources(tempFile(bad))).toThrow(/local/);
});

test('the shipped config has the agreed thresholds', () => {
  const config = loadConfig('config.yaml');
  expect(config.thresholds).toEqual({ security: 11, ai: 11, tech: 12, deal: 9 });
  expect(config.retention_days).toBe(90);
  expect(config.ai.providers.map((p) => p.id)).toEqual(['groq', 'gemini']);
});
