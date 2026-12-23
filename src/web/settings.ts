import { createHash } from 'node:crypto';
import { type Config, perCategory, sourceSchema } from '../config.ts';
import type { Db } from '../db.ts';
import { parseItems } from '../fetchers.ts';
import type { Http } from '../http.ts';
import { addWord, removeWord } from '../keywords.ts';
import { NO_REDDIT_KEY, redditFeed } from '../reddit.ts';
import { learnTaste } from '../taste.ts';
import { allSources, changeTuning, readTuning, thresholdsOf } from '../tuning.ts';
import { CATEGORIES, type Category, type Source } from '../types.ts';

const MAX_ADDED = 30;
const NEW_INTERVAL = 15;

/** Everything the owner can change, as it is now. */
export interface Settings {
  thresholds: Record<Category, number>;
  /** From config.yaml. */
  defaults: Record<Category, number>;
  watch: string[];
  mute: string[];
  /** Stories hidden by the muted words. */
  hidden: number;
  briefing: { on: boolean; hour: number };
  learn: boolean;
  taste: { name: string; source: boolean; up: number; down: number; bias: number }[];
  sources: { id: string; name: string; address: string; category: Category; on: boolean; own: boolean }[];
}

export function getSettings(db: Db, sources: Source[], config: Config, now: number): Settings {
  const tuning = readTuning(db);
  const taste = learnTaste(db, now);
  return {
    thresholds: thresholdsOf(config, tuning),
    defaults: config.thresholds,
    watch: tuning.watch.map((entry) => entry.word),
    mute: tuning.mute,
    hidden: db.prepare('SELECT count(*) FROM stories WHERE muted = 1').pluck().get() as number,
    briefing: tuning.briefing,
    learn: tuning.learn.on,
    taste: [
      ...[...taste.sources].map(([name, leaning]) => ({ name, source: true, ...leaning })),
      ...[...taste.names].map(([name, leaning]) => ({ name, source: false, ...leaning })),
    ].sort((a, b) => b.bias - a.bias),
    sources: allSources(sources, tuning).map((source) => ({
      id: source.id,
      name: source.name,
      // Several feeds of one site share its name, so the path tells them apart.
      address: source.url.replace(/^https?:\/\/(www\.)?/, '').replace(/^oauth\.(reddit\.com\/r\/\w+).*/, '$1').replace(/\/$/, ''),
      category: source.category,
      on: !tuning.off.includes(source.id),
      own: source.own === true,
    })),
  };
}

export interface ChangeDeps {
  db: Db;
  sources: Source[];
  config: Config;
  http: Http | undefined;
  now: () => number;
}

/** A public channel is read from its preview page; anything else has to be a feed. */
function placeOf(address: string): Pick<Source, 'type' | 'url'> {
  const subreddit = redditFeed(address);
  if (subreddit) return { type: 'reddit', url: subreddit };
  const channel = /^https?:\/\/(?:www\.)?t\.me\/(?:s\/)?(\w{4,32})\/?$/i.exec(address)?.[1];
  return channel ? { type: 'telegram_public', url: `https://t.me/s/${channel}` } : { type: 'rss', url: address };
}

async function addSource({ db, sources, http }: ChangeDeps, form: Record<string, string>): Promise<string | null> {
  const place = placeOf((form.url ?? '').trim());
  const id = `own_${createHash('sha256').update(place.url).digest('hex').slice(0, 10)}`;
  const parsed = sourceSchema.safeParse({ id, name: (form.name ?? '').trim().slice(0, 60), ...place, category: form.category, interval_minutes: NEW_INTERVAL, trust: Number(form.trust) });
  if (!parsed.success) return 'Cần tên, địa chỉ http hoặc https, mục và độ tin cậy.';
  const source = parsed.data;
  const tuning = readTuning(db);
  if (allSources(sources, tuning).some((other) => other.url === source.url)) return 'Nguồn này đã có rồi.';
  if (tuning.added.length >= MAX_ADDED) return `Chỉ thêm được ${MAX_ADDED} nguồn từ web.`;
  if (!http) return 'Bản chạy này không tải được nguồn.';
  let body: string;
  try {
    const response = await http(source.url, { publicOnly: true, timeoutMs: 15_000 });
    if (response.status !== 200) return `Không mở được địa chỉ này (HTTP ${response.status}).`;
    body = response.body;
  } catch (error) {
    if (error instanceof Error && error.message === NO_REDDIT_KEY) return NO_REDDIT_KEY;
    return 'Không mở được địa chỉ này từ máy chủ.';
  }
  try {
    await parseItems(source, body);
  } catch {
    if (source.type === 'reddit') return 'Reddit không trả về bài viết nào từ nhóm này.';
    return source.type === 'rss' ? 'Địa chỉ này không phải RSS hay Atom. Hãy tìm link có chữ rss, feed hoặc atom của trang đó.' : 'Địa chỉ này không phải kênh Telegram công khai có bài viết.';
  }
  // Two presses at once may both get here.
  changeTuning(db, (now) => ({ ...now, added: [...now.added.filter((other) => other.id !== source.id), source] }));
  return null;
}

/** Makes one change. Returns what is wrong with it, or null when it is done. */
export async function changeSettings(deps: ChangeDeps, form: Record<string, string>): Promise<string | null> {
  const { db, sources, config, now } = deps;
  const on = form.on === '1';
  switch (form.action) {
    case 'watch':
    case 'mute':
      return addWord(db, form.action, form.word ?? '', now());
    case 'unword':
      return removeWord(db, form.word ?? '') ? null : 'Từ khóa này không có trong danh sách.';
    case 'briefing': {
      const hour = Number(form.hour);
      if (!form.hour || !Number.isInteger(hour) || hour < 0 || hour > 23) return 'Giờ gửi phải từ 0 đến 23.';
      changeTuning(db, (tuning) => ({ ...tuning, briefing: { on, hour } }));
      return null;
    }
    case 'learn':
      changeTuning(db, (tuning) => ({ ...tuning, learn: { ...tuning.learn, on } }));
      return null;
    case 'forget':
      changeTuning(db, (tuning) => ({ ...tuning, learn: { ...tuning.learn, since: now() + 1 } }));
      return null;
    case 'thresholds': {
      const wanted = perCategory.safeParse(Object.fromEntries(CATEGORIES.map((category) => [category, Number(form[category])])));
      if (!wanted.success || Object.values(wanted.data).some((value) => value > 20)) return 'Ngưỡng phải là số nguyên từ 1 đến 20.';
      const changed = CATEGORIES.filter((category) => wanted.data[category] !== config.thresholds[category]);
      changeTuning(db, (tuning) => ({ ...tuning, thresholds: Object.fromEntries(changed.map((category) => [category, wanted.data[category]])) }));
      return null;
    }
    case 'source': {
      const id = form.id ?? '';
      if (!allSources(sources, readTuning(db)).some((source) => source.id === id)) return 'Không có nguồn này.';
      changeTuning(db, (tuning) => ({ ...tuning, off: [...tuning.off.filter((other) => other !== id), ...(on ? [] : [id])] }));
      return null;
    }
    case 'add':
      return addSource(deps, form);
    case 'remove': {
      const id = form.id ?? '';
      if (!readTuning(db).added.some((source) => source.id === id)) return 'Chỉ gỡ được nguồn thêm từ web. Nguồn có sẵn thì tắt đi.';
      changeTuning(db, (tuning) => ({ ...tuning, added: tuning.added.filter((source) => source.id !== id), off: tuning.off.filter((other) => other !== id) }));
      return null;
    }
    default:
      return 'Không hiểu yêu cầu này.';
  }
}
