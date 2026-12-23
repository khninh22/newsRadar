import { ChevronLeft, ChevronRight, Flag, X } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useEffect } from 'react';
import { CATEGORIES, type Category } from '../../src/types.ts';
import { dayOf, type Filter, weekSteps } from '../../src/web/filter.ts';
import type { Story, StoryList, WayOut } from '../../src/web/queries.ts';
import { toast } from '@/components/motion/animated-toast-stack';
import { BookmarkButton } from '@/components/motion/bookmark-button';
import { NumberTicker } from '@/components/motion/number-ticker';
import { Switch } from '@/components/motion/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/motion/tabs';
import { EASE_OUT, SPRING_BOUNCE, SPRING_LAYOUT } from '@/lib/ease';
import { go, here, type ListPage, patch, peek, send } from '@/lib/store';
import { clock, dateParts, dayName, fullTime, NAMES, number, VIEW_NAMES } from '@/lib/text';
import { cn } from '@/lib/utils';
import { ButtonLink, categoryHref, Link, listHref, Meta, Panel, setSaved, storyHref, Tags, titleLang } from './parts';
import { DigestPane, StoryPane } from './story';

const CHECK_EVERY = 5 * 60_000;

function CategoryTabs({ filter, counts }: { filter: Filter; counts: Record<Category, number> }) {
  const all = CATEGORIES.reduce((sum, category) => sum + counts[category], 0);
  const tab = (value: Category | 'all', name: string, count: number) => (
    <TabsTrigger key={value} value={value} className="h-8 gap-1.5 px-3 pointer-coarse:h-10">
      {name} <span className={cn('text-xs tabular-nums', count === 0 ? 'opacity-40' : 'opacity-65')}>{number(count)}</span>
    </TabsTrigger>
  );
  return (
    <Tabs value={filter.category ?? 'all'} onValueChange={(value) => void go(categoryHref(filter, value === 'all' ? null : value))}>
      <TabsList aria-label="Mục tin">
        {tab('all', 'Tất cả', all)}
        {CATEGORIES.map((category) => tab(category, NAMES[category], counts[category]))}
      </TabsList>
    </Tabs>
  );
}

/** A week of days. Each carries a bar for how much came in; the chosen one opens that day, choosing it again brings all days back. */
function Week({ filter, days, now }: { filter: Filter; days: StoryList['days']; now: number }) {
  const today = dayOf(now);
  const { before, after } = weekSteps(days[0]?.day ?? today, days.at(-1)?.day ?? today, today);
  const most = Math.max(1, ...days.map(({ count }) => count));
  const step = (day: string | null, name: string, back: boolean) =>
    day === null ? (
      <span className="w-9 shrink-0 pointer-coarse:w-11" />
    ) : (
      <ButtonLink look="ghost" square href={listHref(filter, { day })} rel="nofollow" aria-label={name} title={name}>
        {back ? <ChevronLeft /> : <ChevronRight />}
      </ButtonLink>
    );
  return (
    <nav aria-label="Chọn ngày" className="flex items-center gap-1">
      {step(before, 'Tuần trước', true)}
      <ol className="grid min-w-0 flex-1 grid-cols-7 gap-1">
        {days.map(({ day, count }) => {
          const { date, month, name, short } = dateParts(day);
          const chosen = day === filter.day;
          return (
            <li key={day}>
              <Link
                href={listHref(filter, { day: chosen ? '' : day })}
                rel="nofollow"
                aria-current={chosen ? 'true' : undefined}
                title={chosen ? 'Bấm để xem lại mọi ngày' : `Chỉ xem ${name} ${date}/${month}`}
                className={cn('group relative flex flex-col items-center rounded-lg px-1 pt-1.5 pb-2 transition-colors duration-200', chosen ? 'text-primary-foreground' : 'hover:bg-card')}
              >
                {chosen ? <motion.span layoutId="day" transition={SPRING_LAYOUT} className="absolute inset-0 rounded-lg bg-primary" /> : null}
                <span className="sr-only">
                  {name} {date}/{month}, số tin:
                </span>
                <i aria-hidden="true" className={cn('relative text-[0.6875rem] not-italic', chosen ? 'opacity-80' : day === today ? 'font-medium text-primary' : 'text-muted-foreground')}>
                  {day === today ? 'Nay' : short}
                </i>
                <b aria-hidden="true" className="relative text-lg leading-tight font-semibold tabular-nums">
                  {date}
                </b>
                <span aria-hidden="true" className="relative mt-1.5 flex h-7 w-full items-end justify-center">
                  <motion.span
                    initial={false}
                    animate={{ height: `${Math.max(8, (count / most) * 100)}%` }}
                    transition={SPRING_BOUNCE}
                    className={cn('w-1/2 max-w-8 rounded-t-[4px] transition-colors', count === 0 ? 'bg-border-strong' : chosen ? 'bg-primary-foreground/70' : 'bg-accent-soft group-hover:bg-primary')}
                  />
                </span>
                <small className={cn('relative mt-0.5 text-[0.6875rem] tabular-nums', chosen ? 'opacity-90' : 'text-muted-foreground')}>{number(count)}</small>
              </Link>
            </li>
          );
        })}
      </ol>
      {step(after, 'Tuần sau', false)}
    </nav>
  );
}

function Chips({ filter }: { filter: Filter }) {
  const { date, month } = dateParts(filter.day || '2026-01-01');
  const chips: [string, string, Partial<Filter>][] = [];
  if (filter.q) chips.push(['q', `Tìm “${filter.q}”`, { q: '' }]);
  if (filter.day) chips.push(['day', `Ngày ${date}/${month}`, { day: '' }]);
  if (filter.view) chips.push(['view', VIEW_NAMES[filter.view], { view: null }]);
  if (filter.source) chips.push(['source', filter.source, { source: '' }]);
  return (
    <AnimatePresence initial={false}>
      {chips.map(([key, text, change]) => (
        <motion.span key={key} layout initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={SPRING_BOUNCE} className="inline-flex">
          <Link href={listHref(filter, change)} aria-label={`Bỏ điều kiện: ${text}`} className="group inline-flex h-7 max-w-56 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 pr-1.5 pl-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/18 pointer-coarse:h-9">
            <span className="truncate">{text}</span>
            <X className="size-3.5 shrink-0 transition-transform duration-300 ease-out group-hover:rotate-90" />
          </Link>
        </motion.span>
      ))}
      {chips.length > 1 ? (
        <motion.span key="clear" layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <Link href={listHref({ ...filter, q: '', day: '', view: null, source: '' })} className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Xóa hết
          </Link>
        </motion.span>
      ) : null}
    </AnimatePresence>
  );
}

function Toolbar({ filter, total, summaries }: { filter: Filter; total: number; summaries: boolean }) {
  const setSummaries = (on: boolean) => {
    patch((data) => ({ ...data, summaries: on }));
    void send('/prefs', { summary: on ? '1' : '0' }).catch(() => void go(here(), 'none'));
  };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:basis-full sm:flex-1">
        <h1 className="flex items-baseline gap-1 text-sm font-medium whitespace-nowrap">
          <span className="sr-only">{filter.category ? NAMES[filter.category] : 'Tất cả tin'}:</span>
          <NumberTicker value={total} locale="vi-VN" duration={0.5} startOnView={false} animateOnMount={false} /> tin
        </h1>
        <Chips filter={filter} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {filter.category === 'deal' && filter.view !== 'saved' ? <Switch checked={filter.expired} onCheckedChange={(expired) => void go(listHref(filter, { expired }))} label="Hết hạn" /> : null}
        <Switch checked={filter.minor} onCheckedChange={(minor) => void go(listHref(filter, { minor }))} label="Tin nhỏ" />
        <Switch checked={summaries} onCheckedChange={setSummaries} label="Tóm tắt" />
        {filter.view === 'hot' ? null : (
          <Tabs value={filter.sort} onValueChange={(sort) => void go(listHref(filter, { sort }))} variant="segment">
            <TabsList aria-label="Sắp xếp">
              <TabsTrigger value="new" className="h-7 px-2.5 text-xs pointer-coarse:h-9" indicatorClassName="border bg-background shadow-lift" labelClassName="text-foreground">
                Mới nhất
              </TabsTrigger>
              <TabsTrigger value="top" className="h-7 px-2.5 text-xs pointer-coarse:h-9" indicatorClassName="border bg-background shadow-lift" labelClassName="text-foreground">
                Quan trọng
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </div>
    </div>
  );
}

function Row({ story, filter, selected, byDay, summaries, now }: { story: Story; filter: Filter; selected: boolean; byDay: boolean; summaries: boolean; now: number }) {
  const { date, month } = dateParts(dayOf(story.publishedAt));
  const flagged = story.importance !== null && story.importance >= 4;
  return (
    <li data-story={story.id} className={cn('group relative grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-start gap-x-2 rounded-lg px-3 py-2.5 transition-colors duration-200', selected ? 'bg-card' : 'hover:bg-card/60')}>
      {selected ? <motion.span layoutId="row" transition={SPRING_LAYOUT} className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-primary" /> : null}
      <div className="flex flex-col items-start gap-1 pt-0.5 text-xs text-muted-foreground tabular-nums">
        <time dateTime={new Date(story.publishedAt).toISOString()} title={fullTime.format(story.publishedAt)}>
          {byDay ? clock.format(story.publishedAt) : `${date}/${month}`}
        </time>
        {flagged ? (
          <span title={`Quan trọng ${story.importance}/5`} className={story.importance === 5 ? 'text-danger' : 'text-foreground'}>
            <Flag className="size-3.5" fill={story.importance === 5 ? 'currentColor' : 'none'} />
            <span className="sr-only">Quan trọng {story.importance} trên 5</span>
          </span>
        ) : null}
      </div>
      <div className="min-w-0 space-y-1.5">
        <h3 className="leading-snug">
          <Link
            href={storyHref(story.id, filter)}
            lang={titleLang(story)}
            aria-current={selected ? 'true' : undefined}
            className={cn('font-medium transition-colors after:absolute after:inset-0 after:rounded-lg', story.read && !selected ? 'text-muted-foreground' : 'text-foreground', 'group-hover:text-primary')}
          >
            {story.title}
          </Link>
        </h3>
        <Tags story={story} now={now} />
        {summaries && story.summary ? <p className="line-clamp-3 text-sm text-muted-foreground">{story.summary}</p> : null}
        <Meta story={story} now={now} category={filter.category === null} time={false} />
      </div>
      <BookmarkButton
        saved={story.saved}
        onSavedChange={(on) => void setSaved(story, on)}
        showLabel={false}
        name={story.title}
        title={story.saved ? 'Bỏ lưu' : 'Lưu tin'}
        className={cn('relative z-1 size-8 justify-center px-0 pointer-coarse:size-11', !story.saved && 'border-transparent opacity-60 group-hover:opacity-100 focus-visible:opacity-100')}
      />
    </li>
  );
}

function Rows({ list, filter, selected, summaries, now }: { list: StoryList; filter: Filter; selected: number | null; summaries: boolean; now: number }) {
  const byDay = filter.sort === 'new' && filter.view !== 'ending' && filter.view !== 'hot';
  const show = (stories: Story[]) => (
    <ol>
      {stories.map((story) => (
        <Row key={story.id} story={story} filter={filter} selected={story.id === selected} byDay={byDay} summaries={summaries} now={now} />
      ))}
    </ol>
  );
  if (!byDay) return show(list.stories);
  return [...Map.groupBy(list.stories, (story) => dayOf(story.publishedAt))].map(([day, stories]) => {
    const { name, rest } = dayName(day, now);
    return (
      <section key={day}>
        <h2 className="sticky top-0 z-2 flex items-baseline gap-2 bg-background/90 px-3 py-2 backdrop-blur-md">
          <b className="text-xl font-semibold tabular-nums">{dateParts(day).date}</b>
          <span className="text-sm font-medium">{name}</span>
          <small className="text-xs text-muted-foreground">{rest}</small>
        </h2>
        {show(stories)}
      </section>
    );
  });
}

function Empty({ filter, waysOut }: { filter: Filter; waysOut: WayOut[] }) {
  const { date, month } = dateParts(filter.day || '2026-01-01');
  const drops: Record<WayOut['drop'], [string, Partial<Filter>]> = {
    category: [`Bỏ mục ${filter.category ? NAMES[filter.category] : ''}`, { category: null }],
    view: [`Bỏ “${filter.view ? VIEW_NAMES[filter.view] : ''}”`, { view: null }],
    day: [`Xem mọi ngày, không chỉ ${date}/${month}`, { day: '' }],
    source: [`Bỏ nguồn ${filter.source}`, { source: '' }],
  };
  const filtered = Boolean(filter.q || filter.day || filter.view || filter.source || filter.expired);
  const [first, second, ways] =
    waysOut.length > 0
      ? ['Không có tin nào khớp tất cả điều kiện.', '', true]
      : filter.view === 'saved'
        ? ['Chưa có tin đã lưu nào ở đây.', 'Bấm dấu trang bên phải một tin để lưu. Tin đã lưu không bị xóa sau 90 ngày và chỉ hiện trên trình duyệt này.', false]
        : filtered
          ? ['Không tìm thấy tin nào khớp.', 'Thử từ khóa ngắn hơn hoặc bỏ bớt điều kiện.', false]
          : ['Chưa có tin nào ở mục này.', 'Radar lấy tin mỗi 10 đến 15 phút.', false];
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE_OUT }} className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">
      <p className="font-medium">{first}</p>
      {second ? <p className="text-sm text-muted-foreground">{second}</p> : null}
      {ways ? (
        <ul className="flex flex-col gap-2">
          {waysOut.map(({ drop, count }) => (
            <li key={drop}>
              <ButtonLink href={listHref(filter, drops[drop][1])}>
                {drops[drop][0]}: {number(count)} tin
              </ButtonLink>
            </li>
          ))}
        </ul>
      ) : filtered && filter.view !== 'saved' ? (
        <ButtonLink href={categoryHref({ ...filter, q: '', day: '', view: null, source: '', expired: false }, filter.category)}>Xóa bộ lọc</ButtonLink>
      ) : null}
    </motion.div>
  );
}

/** j and k walk the list, s saves, Esc closes. */
function useKeys(data: ListPage) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest('input, select, textarea, [role=dialog]')) return;
      const { stories } = data.list;
      const open = data.page === 'detail' ? data.story : null;
      if (event.key === 's' && open) void setSaved(open, !open.saved);
      else if (event.key === 'Escape' && open) void go(listHref(data.filter, { page: data.filter.page }));
      else if (event.key === 'j' || event.key === 'k') {
        const at = stories.findIndex((story) => story.id === open?.id);
        const next = stories[at + (event.key === 'j' ? 1 : -1)] ?? (at < 0 ? stories[0] : undefined);
        if (!next) return;
        void go(storyHref(next.id, data.filter));
        document.querySelector(`[data-story="${next.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [data]);
}

/** Newer stories are offered, never pushed in while someone is reading. */
function useFresh(data: ListPage) {
  const { filter, list } = data;
  const first = list.stories[0]?.id;
  useEffect(() => {
    if (filter.page > 1 || filter.sort !== 'new' || filter.view === 'hot' || first === undefined) return;
    const href = listHref(filter);
    const timer = setInterval(async () => {
      if (document.hidden) return;
      const page = await peek(href);
      if (!page || page.page !== 'list') return;
      const count = page.list.stories.findIndex((story) => story.id === first);
      if (count < 1) return;
      toast(`Có ${count} tin mới`, { id: 'fresh', duration: 0, action: { label: 'Xem', onClick: () => void go(href) } });
    }, CHECK_EVERY);
    return () => clearInterval(timer);
  }, [filter, first]);
}

export function News({ data }: { data: ListPage }) {
  const { filter, list, now } = data;
  const story = data.page === 'detail' ? data.story : null;
  useKeys(data);
  useFresh(data);
  return (
    <LayoutGroup id="news">
      <div className="flex h-full gap-3 p-3 lg:gap-4 lg:p-4">
        <Panel aria-label="Danh sách tin" className={cn('thin-scroll min-w-0 flex-1 overflow-y-auto', story && 'max-xl:hidden')}>
          <div className="space-y-3 border-b p-3">
            <CategoryTabs filter={filter} counts={data.counts} />
            <Week filter={filter} days={list.days} now={now} />
            <div className="px-1">
              <Toolbar filter={filter} total={list.total} summaries={data.summaries} />
            </div>
          </div>
          <div className="p-1.5">
            {list.stories.length === 0 ? <Empty filter={filter} waysOut={data.page === 'list' ? data.waysOut : []} /> : <Rows list={list} filter={filter} selected={story?.id ?? null} summaries={data.summaries} now={now} />}
            {list.pages > 1 ? (
              <nav aria-label="Phân trang" className="flex items-center justify-between gap-3 px-2 py-4 text-sm text-muted-foreground">
                {filter.page > 1 ? (
                  <ButtonLink href={listHref(filter, { page: filter.page - 1 })} rel="prev">
                    <ChevronLeft />
                    Trang trước
                  </ButtonLink>
                ) : (
                  <span />
                )}
                <span className="tabular-nums">
                  Trang {filter.page} / {list.pages}
                </span>
                {filter.page < list.pages ? (
                  <ButtonLink href={listHref(filter, { page: filter.page + 1 })} rel="next">
                    Trang sau
                    <ChevronRight />
                  </ButtonLink>
                ) : (
                  <span />
                )}
              </nav>
            ) : null}
          </div>
        </Panel>
        <Panel aria-label={story ? 'Tin đang mở' : 'Đáng xem trước'} className={cn('thin-scroll overflow-y-auto xl:w-[clamp(24rem,34vw,32rem)] xl:shrink-0', story ? 'max-xl:w-full' : 'max-xl:hidden')}>
          {story ? <StoryPane story={story} stories={list.stories} filter={filter} now={now} /> : <DigestPane digest={data.digest} filter={filter} now={now} />}
        </Panel>
      </div>
    </LayoutGroup>
  );
}
