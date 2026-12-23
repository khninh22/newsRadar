import { type HTMLMotionProps, motion } from 'motion/react';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import type { Category } from '../../src/types.ts';
import { type Filter, filterQuery, HOME } from '../../src/web/filter.ts';
import type { Story } from '../../src/web/queries.ts';
import { toast } from '@/components/motion/animated-toast-stack';
import { SPRING_PRESS } from '@/lib/ease';
import { go, here, type PageData, patch, send } from '@/lib/store';
import { ago, endsSoon, fullTime, language, NAMES, number, timeLeft } from '@/lib/text';
import { cn } from '@/lib/utils';

const plainClick = (event: React.MouseEvent) => !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** A link that stays inside the app. Opening in a new tab still works, because it is a real link. */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (!plainClick(event)) return;
        event.preventDefault();
        void go(href);
      }}
      {...rest}
    />
  );
}

const LOOKS = {
  primary: 'bg-primary text-primary-foreground shadow-lift hover:brightness-110',
  outline: 'border border-border-strong bg-background text-foreground hover:bg-card',
  ghost: 'text-muted-foreground hover:bg-card hover:text-foreground',
};
const button = (look: keyof typeof LOOKS, square: boolean, className?: string) =>
  cn(
    'inline-flex h-8.5 shrink-0 items-center justify-center gap-2 rounded-lg text-[0.8125rem] font-medium whitespace-nowrap transition-colors duration-200 pointer-coarse:h-11',
    square ? 'w-8.5 pointer-coarse:w-11' : 'px-3',
    'disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
    LOOKS[look],
    className,
  );
const MOVES = { whileHover: { y: -1.5 }, whileTap: { scale: 0.95, y: 0 }, transition: SPRING_PRESS };

interface Look {
  look?: keyof typeof LOOKS;
  /** Only an icon inside. */
  square?: boolean;
}

/** Every button rises a little under the pointer and gives way when pressed. */
export function Button({ look = 'outline', square = false, className, ...rest }: HTMLMotionProps<'button'> & Look) {
  return <motion.button type="button" {...MOVES} className={button(look, square, className)} {...rest} />;
}

export function ButtonLink({ look = 'outline', square = false, className, href, outside = false, onClick, ...rest }: HTMLMotionProps<'a'> & Look & { href: string; outside?: boolean }) {
  return (
    <motion.a
      href={href}
      {...(outside ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      {...MOVES}
      className={button(look, square, className)}
      onClick={(event) => {
        onClick?.(event);
        if (outside || !plainClick(event)) return;
        event.preventDefault();
        void go(href);
      }}
      {...rest}
    />
  );
}

/** A sheet marked off by a hairline, on the same ground as the page. */
export function Panel({ className, ...rest }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-xl border bg-background', className)} {...rest} />;
}

export function Count({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('text-xs text-muted-foreground tabular-nums', className)}>{children}</span>;
}

export function Time({ at, now }: { at: number; now: number }) {
  return (
    <time dateTime={new Date(at).toISOString()} title={fullTime.format(at)}>
      {ago(at, now)}
    </time>
  );
}

/** The quiet line under a title: section, source, alert mark, age. */
export function Meta({ story, now, category = true, time = true, className }: { story: Story; now: number; category?: boolean; time?: boolean; className?: string }) {
  const parts = [
    category ? <b className="font-medium text-foreground">{NAMES[story.category]}</b> : null,
    <span>{story.otherSources > 0 ? `${story.sourceName} và ${story.otherSources} nguồn khác` : story.sourceName}</span>,
    story.talk && story.talk.comments > 0 ? <span>{number(story.talk.comments)} bình luận</span> : null,
    story.alerted ? <span>đã báo Telegram</span> : null,
    time ? <Time at={story.publishedAt} now={now} /> : null,
  ].filter(Boolean);
  return (
    <p className={cn('flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground', className)}>
      {parts.map((part, index) => (
        <span key={index} className="contents">
          {index > 0 ? <span aria-hidden="true">·</span> : null}
          {part}
        </span>
      ))}
    </p>
  );
}

const TAG = 'inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs font-medium';

/** Things that change what the reader does next. */
export function Tags({ story, now }: { story: Story; now: number }) {
  if (!story.exploited && !story.dealValue && !story.dealCode && story.expiresAt === null) return null;
  return (
    <p className="flex flex-wrap gap-1.5">
      {story.exploited ? <span className={cn(TAG, 'bg-danger/12 text-danger')}>Đang bị khai thác</span> : null}
      {story.dealValue ? <span className={cn(TAG, 'bg-primary/12 text-primary')}>{story.dealValue}</span> : null}
      {story.dealCode ? (
        <span className={cn(TAG, 'border border-dashed border-border-strong')}>
          Mã <code className="font-mono">{story.dealCode}</code>
        </span>
      ) : null}
      {story.expiresAt === null ? null : <span className={cn(TAG, endsSoon(story.expiresAt, now) ? 'bg-warning/12 text-warning' : 'bg-card text-muted-foreground')}>{timeLeft(story.expiresAt, now)}</span>}
    </p>
  );
}

export const titleLang = (story: Story) => (story.translated ? undefined : language(story.title));
export const storyHref = (id: number, filter: Filter) => `/s/${id}${filterQuery(filter, { page: filter.page })}`;
export const listHref = (filter: Filter, change: Partial<Filter> = {}) => `${HOME}${filterQuery(filter, change)}`;
export const categoryHref = (filter: Filter, category: Category | null) => listHref(filter, { category, expired: category === 'deal' && filter.expired });

/** The same story may be on screen in the list, in the highlights and open beside them. */
function eachStory(data: PageData, change: (story: Story) => Story): PageData {
  const many = <T extends Story>(stories: T[]) => stories.map((story) => change(story) as T);
  const next = { ...data };
  if ('list' in next) next.list = { ...next.list, stories: many(next.list.stories) };
  if ('digest' in next) next.digest = { top: many(next.digest.top), ending: many(next.digest.ending) };
  if (next.page === 'detail') next.story = { ...(change(next.story) as typeof next.story), related: many(next.story.related) };
  return next;
}

/** Shown at once; the answer brings the numbers of the menu, and a failure brings back the truth. */
export async function setSaved(story: Pick<Story, 'id' | 'title'>, on: boolean, undo = true): Promise<void> {
  patch((data) => eachStory(data, (other) => (other.id === story.id ? { ...other, saved: on } : other)));
  try {
    await send(`/s/${story.id}/save`, { on: on ? '1' : '0' });
    toast(on ? 'Đã lưu tin' : 'Đã bỏ lưu', undo ? { action: { label: 'Hoàn tác', onClick: () => void setSaved(story, !on, false) } } : {});
  } catch {
    toast.error('Không lưu được, hãy thử lại');
    void go(here(), 'none');
  }
}
