import { KeyRound, LogOut, Plus, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { CATEGORIES, type Category } from '../../src/types.ts';
import { HOME, SETTINGS } from '../../src/web/filter.ts';
import type { Settings as Values } from '../../src/web/settings.ts';
import { toast } from '@/components/motion/animated-toast-stack';
import { Switch } from '@/components/motion/switch';
import { SPRING_BOUNCE } from '@/lib/ease';
import { send } from '@/lib/store';
import { NAMES, number } from '@/lib/text';
import { cn } from '@/lib/utils';
import { Card } from './overview';
import { Button, ButtonLink, Panel } from './parts';

const FIELD = 'h-9 w-full rounded-lg border border-border-strong bg-background px-3 text-sm outline-none transition-shadow duration-200 placeholder:text-muted-foreground focus:border-primary focus:ring-3 focus:ring-primary/20 pointer-coarse:h-11';
const HINT = 'text-[0.8125rem] text-muted-foreground';
const CODE = /^#ma=([\w-]+)$/;

/** Sends one change. The page then shows what the server kept, so nothing is guessed here. */
async function change(fields: Record<string, string>, done: string): Promise<boolean> {
  try {
    await send(SETTINGS, fields);
    toast(done);
    return true;
  } catch (error) {
    toast.error((error instanceof Error && error.message) || 'Không lưu được, hãy thử lại');
    return false;
  }
}

/** Shown to everyone who is not the owner. Opened from the bot's link, it signs in by itself. */
function SignIn() {
  const [busy, setBusy] = useState(() => CODE.test(location.hash));
  const [wrong, setWrong] = useState('');
  useEffect(() => {
    const code = CODE.exec(location.hash)?.[1];
    if (!code) return;
    // The code works once, so it has no place in the history.
    history.replaceState(null, '', SETTINGS);
    send('/vao', { ma: code }).catch((error: Error) => {
      setBusy(false);
      setWrong(error.message || 'Không đăng nhập được, hãy thử lại.');
    });
  }, []);
  return (
    <Panel className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 p-10 text-center max-sm:mx-4 max-sm:p-6">
      <span className="grid size-11 place-items-center rounded-xl border bg-card text-primary">
        <KeyRound className="size-5" />
      </span>
      <h1 className="text-xl font-semibold">{busy ? 'Đang đăng nhập…' : 'Cài đặt dành cho chủ radar'}</h1>
      {busy ? null : (
        <>
          {wrong ? (
            <p role="alert" className="text-sm text-danger">
              {wrong}
            </p>
          ) : null}
          <p className="text-muted-foreground">
            Nhắn <code className="rounded border bg-card px-1.5 py-0.5 font-mono text-sm text-foreground">/caidat</code> cho bot Telegram của radar để nhận link vào trang này.
          </p>
          <ButtonLink look="primary" href={HOME}>
            Về danh sách tin
          </ButtonLink>
        </>
      )}
    </Panel>
  );
}

function Briefing({ on, hour }: Values['briefing']) {
  const save = (next: { on: boolean; hour: number }) => void change({ action: 'briefing', on: next.on ? '1' : '0', hour: String(next.hour) }, next.on ? `Bản tin gửi lúc ${next.hour}:00` : 'Đã tắt bản tin');
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <Switch checked={on} onCheckedChange={(next) => save({ on: next, hour })} label="Gửi mỗi ngày" />
      <label className={cn('flex items-center gap-2 text-sm transition-opacity', !on && 'opacity-50')}>
        Lúc
        <select value={hour} disabled={!on} onChange={(event) => save({ on, hour: Number(event.target.value) })} className={cn(FIELD, 'w-24 tabular-nums')}>
          {Array.from({ length: 24 }, (_, i) => (
            <option key={i} value={i}>
              {i}:00
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Words({ list, title, hint, words, example }: { list: 'watch' | 'mute'; title: string; hint: string; words: string[]; example: string }) {
  const [text, setText] = useState('');
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    if (await change({ action: list, word: text }, `Đã thêm “${text.trim()}”`)) setText('');
  };
  return (
    <section>
      <h3 className="text-sm font-medium">{title}</h3>
      <p className={HINT}>{hint}</p>
      <form onSubmit={add} className="mt-3 flex gap-2">
        <input value={text} onChange={(event) => setText(event.target.value)} maxLength={60} aria-label={`Thêm từ khóa: ${title}`} placeholder={example} autoComplete="off" className={FIELD} />
        <Button type="submit" className="h-9 pointer-coarse:h-11">
          <Plus />
          Thêm
        </Button>
      </form>
      {words.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          <AnimatePresence initial={false}>
            {words.map((word) => (
              <motion.li key={word} layout initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={SPRING_BOUNCE} className="max-w-full">
                <button
                  type="button"
                  aria-label={`Bỏ từ khóa ${word}`}
                  onClick={() => void change({ action: 'unword', word }, `Đã bỏ “${word}”`)}
                  className={cn('group inline-flex h-7 max-w-full items-center gap-1 rounded-full border pr-1.5 pl-2.5 text-xs font-medium transition-colors pointer-coarse:h-10', list === 'watch' ? 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/18' : 'bg-card text-foreground hover:border-border-strong')}
                >
                  <span className="truncate">{word}</span>
                  <X className="size-3.5 shrink-0 transition-transform duration-300 ease-out group-hover:rotate-90" />
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      ) : null}
    </section>
  );
}

function Thresholds({ now, defaults }: { now: Values['thresholds']; defaults: Values['defaults'] }) {
  const [values, setValues] = useState(now);
  // Every change on the page brings new objects, and those must not wipe what is being typed here.
  const kept = CATEGORIES.map((category) => now[category]).join();
  useEffect(() => setValues(now), [kept]);
  const changed = CATEGORIES.some((category) => values[category] !== now[category]);
  const save = (next: Record<Category, number>) => void change({ action: 'thresholds', ...Object.fromEntries(CATEGORIES.map((category) => [category, String(next[category])])) }, 'Đã lưu ngưỡng báo');
  return (
    <form
      className="flex flex-1 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save(values);
      }}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {CATEGORIES.map((category) => (
          <label key={category} className="space-y-1.5 text-sm">
            <span className="block font-medium">{NAMES[category]}</span>
            <input type="number" min={1} max={20} required value={values[category] || ''} onChange={(event) => setValues({ ...values, [category]: Number(event.target.value) })} className={cn(FIELD, 'tabular-nums')} />
            <span className="block text-xs text-muted-foreground">Mặc định {defaults[category]}</span>
          </label>
        ))}
      </div>
      <p className={HINT}>Điểm = mức quan trọng (1 đến 5) × 2 + độ tin cậy của nguồn (1 đến 3) + số nguồn khác cùng đưa (tối đa 3). Tăng ngưỡng để bớt thông báo.</p>
      <div className="flex gap-2">
        <Button type="submit" look="primary" disabled={!changed}>
          Lưu ngưỡng
        </Button>
        {CATEGORIES.some((category) => now[category] !== defaults[category]) ? (
          <Button look="ghost" onClick={() => save(defaults)}>
            Về mặc định
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function Taste({ on, taste }: { on: boolean; taste: Values['taste'] }) {
  return (
    <div className="space-y-4">
      <Switch checked={on} onCheckedChange={(next) => void change({ action: 'learn', on: next ? '1' : '0' }, next ? 'Radar sẽ học từ 👍 👎' : 'Đã tắt việc học')} label="Dùng 👍 👎 để chỉnh điểm" />
      {!on ? null : taste.length === 0 ? (
        <p className={HINT}>Chưa học được gì. Cần ít nhất 3 lần bấm nghiêng về một phía cho cùng một nguồn hoặc cùng một tên.</p>
      ) : (
        <>
          <ul className="divide-y text-sm">
            {taste.map(({ name, source, up, down, bias }) => (
              <li key={`${source}${name}`} className="flex items-baseline gap-3 py-2">
                <span className="min-w-0 flex-1 truncate">
                  {name} <small className="text-xs text-muted-foreground">{source ? 'nguồn' : 'trong tiêu đề'}</small>
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  👍 {up} · 👎 {down}
                </span>
                <b className={cn('w-14 text-right font-medium tabular-nums', bias > 0 ? 'text-success' : 'text-danger')}>
                  {bias > 0 ? '+' : '−'}
                  {Math.abs(bias)} điểm
                </b>
              </li>
            ))}
          </ul>
          <Button look="ghost" onClick={() => void change({ action: 'forget' }, 'Radar bắt đầu học lại từ đầu')}>
            Quên hết, học lại
          </Button>
        </>
      )}
    </div>
  );
}

function AddSource() {
  const [busy, setBusy] = useState(false);
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, String(value)]));
    setBusy(true);
    if (await change({ action: 'add', ...fields }, `Đã thêm nguồn ${fields.name}`)) form.reset();
    setBusy(false);
  };
  const field = (name: string, input: ReactNode) => (
    <label className="space-y-1.5 text-sm">
      <span className="block font-medium">{name}</span>
      {input}
    </label>
  );
  return (
    <form onSubmit={add} className="grid gap-3 rounded-xl border bg-card/50 p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1.6fr_9rem_9rem_auto] xl:items-end">
      {field('Tên nguồn', <input name="name" required maxLength={60} autoComplete="off" className={FIELD} />)}
      {field('Địa chỉ RSS, kênh Telegram hoặc subreddit', <input name="url" type="url" required maxLength={500} autoComplete="off" placeholder="https://" className={FIELD} />)}
      {field(
        'Mục',
        <select name="category" className={FIELD}>
          {CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {NAMES[category]}
            </option>
          ))}
        </select>,
      )}
      {field(
        'Độ tin cậy',
        <select name="trust" defaultValue="2" className={FIELD}>
          <option value="1">1, thấp</option>
          <option value="2">2, vừa</option>
          <option value="3">3, cao</option>
        </select>,
      )}
      <Button type="submit" look="primary" disabled={busy} className="h-9 pointer-coarse:h-11">
        <Plus />
        {busy ? 'Đang thử…' : 'Thêm nguồn'}
      </Button>
    </form>
  );
}

function SourceList({ sources }: { sources: Values['sources'] }) {
  return (
    <div className="mt-5 grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-4">
      {CATEGORIES.map((category) => (
        <section key={category} className="min-w-0">
          <h3 className="mb-1 text-xs font-medium text-muted-foreground">{NAMES[category]}</h3>
          <ul className="divide-y">
            {sources
              .filter((source) => source.category === category)
              .map((source) => (
                <li key={source.id} className="flex min-h-12 items-center gap-2 py-1.5">
                  <span className={cn('min-w-0 flex-1 text-sm transition-opacity', !source.on && 'opacity-50')}>
                    <span className="block truncate">{source.name}</span>
                    <small title={source.address} className="block truncate text-xs text-muted-foreground">
                      {source.address}
                    </small>
                  </span>
                  {source.own ? (
                    <Button look="ghost" square aria-label={`Gỡ nguồn ${source.name}`} title="Gỡ nguồn" onClick={() => void change({ action: 'remove', id: source.id }, `Đã gỡ ${source.name}`)}>
                      <Trash2 />
                    </Button>
                  ) : null}
                  <Switch checked={source.on} ariaLabel={`Lấy tin từ ${source.name}, ${source.address}`} onCheckedChange={(on) => void change({ action: 'source', id: source.id, on: on ? '1' : '0' }, on ? `Đã bật ${source.name}` : `Đã tắt ${source.name}`)} />
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function Settings({ settings }: { settings: Values | null }) {
  if (!settings) return <SignIn />;
  const on = settings.sources.filter((source) => source.on).length;
  return (
    <div className="thin-scroll relative h-full overflow-x-hidden overflow-y-auto">
      <div className="mx-auto max-w-[84rem] space-y-4 p-4 lg:p-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Cài đặt</h1>
            <p className={HINT}>Đổi xong có hiệu lực ngay, không cần khởi động lại.</p>
          </div>
          <Button look="ghost" onClick={() => void send('/ra', {}).then(() => toast('Đã đăng xuất ở mọi trình duyệt'), () => toast.error('Không đăng xuất được, hãy thử lại'))}>
            <LogOut />
            Đăng xuất
          </Button>
        </header>
        <div className="grid gap-3 *:min-w-0 lg:gap-4 xl:grid-cols-2">
          <Card order={0} title="Từ khóa" note="So với tiêu đề gốc và tiêu đề tiếng Việt, khớp nguyên từ.">
            <div className="grid gap-6 sm:grid-cols-2">
              <Words list="watch" title="Theo dõi" hint="Có tin mới là báo, không xét điểm." words={settings.watch} example="claude code" />
              <Words list="mute" title="Chặn" hint={settings.hidden > 0 ? `Đang ẩn ${number(settings.hidden)} tin.` : 'Ẩn cả trên web lẫn thông báo.'} words={settings.mute} example="crypto" />
            </div>
          </Card>
          <Card order={1} title="Ngưỡng báo Telegram" note="Tin đạt từng này điểm thì báo.">
            <Thresholds now={settings.thresholds} defaults={settings.defaults} />
          </Card>
          <Card order={2} title="Bản tin hằng ngày" note="Tối đa 8 tin quan trọng nhất 24 giờ qua và ưu đãi sắp hết hạn, gửi qua Telegram theo giờ Việt Nam.">
            <Briefing {...settings.briefing} />
          </Card>
          <Card order={3} title="Học từ đánh giá" note="Cộng hoặc trừ tối đa 2 điểm. Tin mức 5/5 không bao giờ bị trừ.">
            <Taste on={settings.learn} taste={settings.taste} />
          </Card>
        </div>
        <Card order={4} title="Nguồn tin" note={`${on} trong ${settings.sources.length} nguồn đang bật. Tin đã lấy từ nguồn bị tắt vẫn còn.`}>
          <AddSource />
          <SourceList sources={settings.sources} />
        </Card>
      </div>
    </div>
  );
}
