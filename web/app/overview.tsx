import { ArrowDownRight, ArrowRight, ArrowUpRight, Flag, type LucideIcon, Newspaper, Ticket, TriangleAlert } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { CATEGORIES, sourceState } from '../../src/types.ts';
import { NO_FILTER } from '../../src/web/filter.ts';
import type { Overview as Numbers, Status, Story } from '../../src/web/queries.ts';
import { BarChart, BarChartLegend, BarChartPlot, BarChartTooltip } from '@/components/charts/bar-chart';
import { StatusBar, StatusBarLegend, StatusBarPlot, StatusBarTooltip } from '@/components/charts/status-bar';
import { NumberTicker } from '@/components/motion/number-ticker';
import { EASE_OUT, SPRING_PRESS } from '@/lib/ease';
import type { PageData } from '@/lib/store';
import { ago, dateParts, endsSoon, NAMES, number, timeLeft } from '@/lib/text';
import { cn } from '@/lib/utils';
import { categoryHref, Link, listHref, Meta, Panel, storyHref, Tags, titleLang } from './parts';
import { LastPage } from './story';

const enter = (order: number) => ({ initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, ease: EASE_OUT, delay: order * 0.05 } });

export function Card({ title, note, action, order = 0, className, children }: { title: string; note?: string; action?: ReactNode; order?: number; className?: string; children: ReactNode }) {
  return (
    <motion.div {...enter(order)} className={className}>
      <Panel className="flex h-full flex-col p-4 lg:p-5">
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[0.9375rem] font-semibold tracking-tight">{title}</h2>
            {note ? <p className="text-[0.8125rem] text-muted-foreground">{note}</p> : null}
          </div>
          {action}
        </header>
        {children}
      </Panel>
    </motion.div>
  );
}

export const More = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="group inline-flex h-7.5 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors hover:bg-card">
    {children}
    <ArrowRight className="size-3.5 transition-transform duration-300 ease-out group-hover:translate-x-0.5" />
  </Link>
);

/** One number with what it was a period earlier. `bad` says that more of it is bad news. */
function Stat({ order, href, icon: Icon, label, value, before, period, note, bad = false }: { order: number; href: string; icon: LucideIcon; label: string; value: number; before?: number; period?: string; note?: string; bad?: boolean }) {
  const change = before === undefined ? 0 : value - before;
  const Arrow = change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <motion.div {...enter(order)}>
      <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.985 }} transition={SPRING_PRESS} className="h-full">
        <Link href={href} className="group block h-full rounded-xl border bg-background p-4 transition-[border-color,box-shadow] duration-200 hover:border-border-strong hover:shadow-float lg:p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[0.8125rem] text-muted-foreground">{label}</p>
            <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-card max-sm:hidden text-muted-foreground transition-colors duration-200 group-hover:border-primary/40 group-hover:text-primary">
              <Icon className="size-4" />
            </span>
          </div>
          <p className="text-[1.75rem] leading-9 max-sm:mt-1 sm:-mt-1.5 font-semibold tracking-tight">
            <NumberTicker value={value} locale="vi-VN" startOnView={false} />
          </p>
          <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
            {before === undefined ? (
              note
            ) : change === 0 ? (
              `Bằng ${period}`
            ) : (
              <>
                <span className={cn('inline-flex items-center gap-0.5 font-medium tabular-nums', bad && change > 0 ? 'text-danger' : change > 0 ? 'text-success' : 'text-foreground')}>
                  <Arrow className="size-3.5" />
                  {change > 0 ? '+' : '−'}
                  {number(Math.abs(change))}
                </span>
                so với {period}
              </>
            )}
          </p>
        </Link>
      </motion.div>
    </motion.div>
  );
}

function Trend({ days }: { days: Numbers['days'] }) {
  const categories = days.map(({ day }) => {
    const { date, month } = dateParts(day);
    return `${date}/${month}`;
  });
  return (
    <BarChart
      label="Tin mỗi ngày trong 14 ngày"
      layout="stacked"
      categories={categories}
      series={[
        { id: 'important', name: 'Quan trọng', color: 'var(--accent)', values: days.map((day) => day.important) },
        { id: 'other', name: 'Còn lại', color: 'var(--accent-soft)', values: days.map((day) => day.total - day.important) },
      ]}
      formatValue={(value) => `${number(value)} tin`}
    >
      <BarChartPlot height={208} />
      <BarChartTooltip />
      <BarChartLegend />
    </BarChart>
  );
}

/** How the week splits over the sections: one hue, the length says how much. */
function Sections({ counts }: { counts: Numbers['categories'] }) {
  const most = Math.max(1, ...Object.values(counts));
  return (
    <ul className="flex flex-1 flex-col justify-between gap-4">
      {CATEGORIES.map((category, index) => (
        <li key={category}>
          <Link href={categoryHref(NO_FILTER, category)} className="group block">
            <span className="mb-2 flex items-baseline justify-between text-[0.8125rem]">
              <span className="font-medium transition-colors group-hover:text-primary">{NAMES[category]}</span>
              <span className="font-medium tabular-nums">{number(counts[category])}</span>
            </span>
            <span className="block h-2 overflow-hidden rounded-full bg-card">
              <motion.span initial={{ width: 0 }} animate={{ width: `${(counts[category] / most) * 100}%` }} transition={{ duration: 0.7, ease: EASE_OUT, delay: 0.15 + index * 0.06 }} className="block h-full rounded-full bg-primary" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const SOURCE_STATES = [
  { id: 'ok', label: 'Ổn', color: 'var(--success)' },
  { id: 'failing', label: 'Đang lỗi', color: 'var(--danger)' },
  { id: 'retrying', label: 'Đang thử lại', color: 'var(--quiet)' },
  { id: 'new', label: 'Chưa chạy', color: 'var(--border-strong)' },
];

/** The state of all sources in one line. */
export function sourcesNote(sources: Status['sources']): string {
  const count = (state: string) => sources.filter((source) => sourceState(source) === state).length;
  const [failing, retrying] = [count('failing'), count('retrying')];
  if (failing + retrying === 0) return `Cả ${sources.length} nguồn đều ổn`;
  return [failing > 0 ? `${failing} trong ${sources.length} nguồn đang lỗi` : `${sources.length} nguồn, không nguồn nào lỗi`, retrying > 0 ? `${retrying} đang thử lại` : ''].filter(Boolean).join(', ');
}

/** One bar per source, failing ones first. */
export function Sources({ sources, now, legend = true }: { sources: Status['sources']; now: number; legend?: boolean }) {
  return (
    <StatusBar
      label="Tình trạng từng nguồn tin"
      statuses={SOURCE_STATES}
      data={sources.map((source, index) => ({
        // Two feeds of one site carry the same name.
        id: `${index} ${source.name}`,
        label: source.name,
        status: sourceState(source),
        description: source.failures > 0 ? (source.error ?? 'Lỗi') : source.lastSuccessAt === null ? '' : `Lấy được ${ago(source.lastSuccessAt, now)}`,
      }))}
    >
      <StatusBarPlot showLabels={false} barClassName="h-8 rounded-[3px]" />
      <StatusBarTooltip />
      {legend ? <StatusBarLegend /> : null}
    </StatusBar>
  );
}

/** What each provider has used today. The radar stops at 80%, marked on the bar. */
export function Usage({ ai }: { ai: Status['ai'] }) {
  return (
    <ul className="space-y-4">
      {ai.map(({ id, requests, maxRequests }, index) => {
        const share = maxRequests > 0 ? Math.min(1, requests / maxRequests) : 0;
        const full = share >= 0.8;
        return (
          <li key={id}>
            <p className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{id}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {full ? <b className="mr-1.5 font-medium text-warning">Đã chạm trần</b> : null}
                {number(requests)} / {number(maxRequests)} lượt
              </span>
            </p>
            <div className="relative h-2 rounded-full bg-card">
              <motion.span initial={{ width: 0 }} animate={{ width: `${share * 100}%` }} transition={{ duration: 0.7, ease: EASE_OUT, delay: 0.1 + index * 0.06 }} className={cn('block h-full rounded-full', full ? 'bg-warning' : 'bg-primary')} />
              <span aria-hidden="true" title="Radar chỉ dùng tới 80%" className="absolute -inset-y-1 left-4/5 w-px bg-muted-foreground" />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Top({ stories, now }: { stories: Story[]; now: number }) {
  if (stories.length === 0) return <p className="text-sm text-muted-foreground">Chưa có tin nào đủ quan trọng trong 24 giờ qua.</p>;
  return (
    <ol className="-mx-2 -mb-2 space-y-px">
      {stories.map((story) => (
        <li key={story.id} className="group relative space-y-1 rounded-lg px-2 py-2 transition-colors duration-200 hover:bg-card">
          <h3 className="leading-snug">
            <Link href={storyHref(story.id, NO_FILTER)} lang={titleLang(story)} className="font-medium transition-colors group-hover:text-primary after:absolute after:inset-0">
              {story.title}
            </Link>
          </h3>
          <Tags story={story} now={now} />
          <Meta story={story} now={now} />
        </li>
      ))}
    </ol>
  );
}

export function Overview({ data }: { data: Extract<PageData, { page: 'overview' }> }) {
  const { overview, digest, status, now } = data;
  const week = Object.values(overview.categories).reduce((sum, count) => sum + count, 0);
  const fortnight = overview.days.reduce((sum, day) => sum + day.total, 0);
  const flagged = overview.days.reduce((sum, day) => sum + day.important, 0);
  return (
    <div className="thin-scroll h-full overflow-x-hidden overflow-y-auto">
      <div className="mx-auto max-w-[84rem] space-y-4 p-4 lg:p-6">
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-lg font-semibold tracking-tight">Tổng quan</h1>
          <p className="text-[0.8125rem] text-muted-foreground">
            {number(week)} tin trong 7 ngày · {status.sources.length} nguồn
          </p>
        </header>
        <div className="grid grid-cols-2 gap-3 *:min-w-0 lg:gap-4 xl:grid-cols-4">
          <Stat order={0} href={listHref(NO_FILTER)} icon={Newspaper} label="Tin mới 24 giờ" value={overview.fresh.now} before={overview.fresh.before} period="24 giờ trước" />
          <Stat order={1} href={listHref(NO_FILTER, { view: 'important' })} icon={Flag} label="Quan trọng 24 giờ" value={overview.important.now} before={overview.important.before} period="24 giờ trước" />
          <Stat order={2} href={listHref(NO_FILTER, { view: 'exploited' })} icon={TriangleAlert} label="Bị khai thác, 7 ngày" value={overview.exploited.now} before={overview.exploited.before} period="7 ngày trước" bad />
          <Stat order={3} href={categoryHref(NO_FILTER, 'deal')} icon={Ticket} label="Ưu đãi còn hạn" value={overview.deals.live} note={overview.deals.ending > 0 ? `${number(overview.deals.ending)} cái hết hạn trong 7 ngày` : 'Chưa cái nào sắp hết hạn'} />
        </div>
        <div className="grid gap-3 *:min-w-0 lg:gap-4 xl:grid-cols-3">
          <Card
            order={4}
            title="Tin mỗi ngày"
            note="14 ngày gần nhất"
            className="xl:col-span-2"
            action={
              <p className="text-right">
                <b className="block text-xl leading-6 font-semibold tracking-tight tabular-nums">{number(fortnight)}</b>
                <span className="text-xs text-muted-foreground">{number(flagged)} tin quan trọng</span>
              </p>
            }
          >
            <Trend days={overview.days} />
          </Card>
          <Card order={5} title="Theo mục" note="7 ngày gần nhất">
            <Sections counts={overview.categories} />
          </Card>
        </div>
        <div className="grid gap-3 *:min-w-0 lg:gap-4 xl:grid-cols-3">
          <Card order={6} title="Nổi bật 24 giờ" action={<More href={listHref(NO_FILTER, { view: 'important' })}>Xem hết</More>}>
            <Top stories={digest.top} now={now} />
          </Card>
          <Card order={7} title="Ưu đãi sắp hết hạn" action={<More href={listHref(NO_FILTER, { view: 'ending' })}>Xem hết</More>}>
            {digest.ending.length === 0 ? (
              <p className="text-sm text-muted-foreground">Không có ưu đãi nào hết hạn trong 7 ngày tới.</p>
            ) : (
              <ol className="space-y-3.5">
                {digest.ending.map((story) => (
                  <li key={story.id} className="group relative flex items-start gap-3">
                    <LastPage expiresAt={story.expiresAt ?? now} />
                    <div className="min-w-0 space-y-1">
                      <h3 className="leading-snug">
                        <Link href={storyHref(story.id, NO_FILTER)} className="font-medium transition-colors group-hover:text-primary after:absolute after:inset-0">
                          {story.title}
                        </Link>
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {story.dealValue ? <b className="font-medium text-primary">{story.dealValue} · </b> : null}
                        <span className={cn(endsSoon(story.expiresAt ?? now, now) && 'font-medium text-warning')}>{timeLeft(story.expiresAt ?? now, now)}</span>
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card order={8} title="Radar" note={sourcesNote(status.sources)} action={<More href="/status">Chi tiết</More>}>
            <Sources sources={status.sources} now={now} legend={false} />
            <h3 className="mt-5 mb-3 text-xs font-medium text-muted-foreground">AI hôm nay</h3>
            <Usage ai={status.ai} />
          </Card>
        </div>
      </div>
    </div>
  );
}
