import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { openDb, prune } from '../src/db.ts';
import { addArticle } from '../src/stories.ts';
import { DAY } from '../src/types.ts';
import { item, NOW, source } from './helpers.ts';

test('opening the same file twice keeps its data', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'radar-')), 'nested', 'radar.db');
  const first = openDb(path);
  first.prepare("INSERT INTO seen_keys (source_id, key) VALUES ('a', 'b')").run();
  first.close();
  const second = openDb(path);
  expect(second.prepare('SELECT count(*) AS n FROM seen_keys').get()).toEqual({ n: 1 });
  second.close();
});

test('pruning removes stories past retention and never the seen list', () => {
  const db = openDb(':memory:');
  addArticle(db, source(), item({ url: 'https://n.test/old', title: 'Kernel flaw' }), NOW - 91 * DAY, { silent: false });
  addArticle(db, source(), item({ url: 'https://n.test/new', title: 'Browser update' }), NOW - 89 * DAY, { silent: false });
  db.prepare("INSERT INTO seen_keys (source_id, key) VALUES ('cisa_kev', 'CVE-2020-0001')").run();
  db.prepare("INSERT INTO feedback (story_id, vote, created_at) SELECT id, 'up', 0 FROM stories").run();

  prune(db, NOW, 90);

  expect(db.prepare('SELECT title FROM articles').all()).toEqual([{ title: 'Browser update' }]);
  expect(db.prepare('SELECT count(*) AS n FROM stories').get()).toEqual({ n: 1 });
  expect(db.prepare('SELECT count(*) AS n FROM seen_keys').get()).toEqual({ n: 1 });
});
