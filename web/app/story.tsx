import { ArrowUpRight, ChevronLeft, ChevronRight, TriangleAlert, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { type Filter, HOME } from '../../src/web/filter.ts';
import type { Detail, Digest, Story } from '../../src/web/queries.ts';
import { BookmarkButton } from '@/components/motion/bookmark-button';
import { CopyButton } from '@/components/motion/copy-button';
import { EASE_OUT } from '@/lib/ease';
import { dateParts, endsSoon, language, lastDay, number, timeLeft } from '@/lib/text';
import { cn } from '@/lib/utils';
import { ButtonLink, Link, listHref, Meta, setSaved, storyHref, Tags, Time, titleLang } from './parts';

const SECTION = 'mt-7 border-t pt-5';
const H2 = 'mb-2.5 text-xs font-medium text-muted-foreground';
const ROW_LINK = 'font-medium underline-offset-4 transition-colors hover:text-primary hover:underline';

/** The last day of a deal, drawn as a calendar page. */
export function LastPage({ expiresAt }: { expiresAt: number }) {
  const { date, month } = dateParts(new Date(expiresAt - 1).toISOString().slice(0, 10));
  return (
    <span aria-hidden="true" className="grid w-11 shrink-0 overflow-hidden rounded-lg border border-border-strong bg-background text-center leading-none">
      <i className="bg-primary py-1 text-[0.6875rem] font-medium text-primary-foreground not-italic">Th {month}</i>
      <b className="py-1.5 text-base tabular-nums">{date}</b>
    </span>
  );
}

function Title({ story, filter }: { story: Story; filter: Filter }) {
  return (
    <h3 className="text-[0.9375rem] leading-snug">
      <Link href={storyHref(story.id, filter)} lang={titleLang(story)} className={ROW_LINK}>
        {story.title}
      </Link>
    </h3>
  );
}

/** Fills the place beside the list until a story is opened. */
export function DigestPane({ digest: { top, ending }, filter, now }: { digest: Digest; filter: Filter; now: number }) {
  const [lead, ...others] = top;
  return (
    <div className="p-6">
      <h2 className={H2}>Nổi bật 24 giờ</h2>
      {lead ? (
        <article className="space-y-2.5">
          <h3 className="text-xl leading-snug font-semibold">
            <Link href={storyHref(lead.id, filter)} lang={titleLang(lead)} className="underline-offset-4 transition-colors hover:text-primary hover:underline">
              {lead.title}
            </Link>
          </h3>
          <Tags story={lead} now={now} />
          <p className="text-muted-foreground">{lead.summary}</p>
          <Meta story={lead} now={now} />
        </article>
      ) : (
        <p className="text-muted-foreground">Chưa có tin nào đủ quan trọng trong 24 giờ qua.</p>
      )}
      {others.length > 0 ? (
        <ol className="mt-5 divide-y border-t">
          {others.map((story) => (
            <li key={story.id} className="space-y-1.5 py-3.5">
              <Title story={story} filter={filter} />
              <Meta story={story} now={now} />
            </li>
          ))}
        </ol>
      ) : null}
      {ending.length > 0 ? (
        <section className={SECTION}>
          <h2 className={H2}>Ưu đãi sắp hết hạn</h2>
          <ol className="space-y-3.5">
            {ending.map((story) => (
              <li key={story.id} className="flex items-start gap-3">
                <LastPage expiresAt={story.expiresAt ?? now} />
                <div className="min-w-0 space-y-1">
                  <Title story={story} filter={filter} />
                  <p className="text-xs text-muted-foreground">
                    {story.dealValue ? <b className="font-medium text-primary">{story.dealValue} · </b> : null}
                    <span className={cn(endsSoon(story.expiresAt ?? now, now) && 'font-medium text-warning')}>{timeLeft(story.expiresAt ?? now, now)}</span>
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <p className="mt-7 border-t pt-4 text-xs text-muted-foreground">
        Phím tắt: <Key>j</Key> <Key>k</Key> chuyển tin, <Key>s</Key> lưu, <Key>/</Key> tìm, <Key>Esc</Key> đóng
      </p>
    </div>
  );
}

const Key = ({ children }: { children: ReactNode }) => <kbd className="rounded border bg-card px-1.5 py-0.5 font-sans text-[0.6875rem] text-foreground">{children}</kbd>;

export function StoryPane({ story, stories, filter, now }: { story: Detail; stories: Story[]; filter: Filter; now: number }) {
  const place = stories.findIndex((other) => other.id === story.id);
  const step = (other: Story | undefined, rel: 'prev' | 'next', name: string) =>
    place >= 0 && other ? (
      <ButtonLink look="ghost" square href={storyHref(other.id, filter)} rel={rel} aria-label={name} title={name}>
        {rel === 'prev' ? <ChevronLeft /> : <ChevronRight />}
      </ButtonLink>
    ) : null;
  const isDeal = story.dealValue !== null || story.dealCode !== null || story.expiresAt !== null;
  return (
    <div>
      <div className="sticky top-0 z-10 flex h-13 items-center gap-1 rounded-t-xl border-b bg-background/85 px-3 backdrop-blur-md">
        <ButtonLink look="ghost" href={listHref(filter, { page: filter.page })} className="px-2.5" data-close>
          <X />
          Đóng
        </ButtonLink>
        <span className="flex-1" />
        {step(stories[place - 1], 'prev', 'Tin trước')}
        {step(stories[place + 1], 'next', 'Tin sau')}
      </div>
      <motion.article key={story.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: EASE_OUT }} className="p-6">
        <Meta story={story} now={now} />
        <h1 lang={titleLang(story)} className="mt-2.5 text-2xl leading-tight font-semibold text-balance">
          {story.title}
        </h1>
        {story.translated ? (
          <p lang={language(story.originalTitle)} className="mt-2 text-sm text-muted-foreground">
            {story.originalTitle}
          </p>
        ) : null}
        {story.exploited ? (
          <p className="mt-4 flex gap-2.5 rounded-xl bg-danger/10 p-3.5 text-sm text-danger">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>Đang bị khai thác ngoài thực tế, theo CISA. Nếu bạn dùng phần mềm này, hãy cập nhật ngay.</span>
          </p>
        ) : null}
        {story.waiting ? <p className="mt-4 rounded-xl bg-card p-3.5 text-sm text-muted-foreground">Tin này đang chờ dịch, tạm hiện bản gốc.</p> : null}
        {isDeal ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-border-strong bg-card p-4">
            <div className="flex flex-col items-start gap-1.5">
              {story.dealValue ? <b className="text-lg font-semibold">{story.dealValue}</b> : null}
              {story.dealRegion ? <span className="text-sm text-muted-foreground">Chỉ ghi áp dụng tại {story.dealRegion}</span> : null}
              {story.dealCode ? (
                <span className="flex items-center gap-2">
                  <code className="rounded-md border bg-background px-2 py-1 font-mono text-sm">{story.dealCode}</code>
                  <CopyButton value={story.dealCode} showLabel labels={{ copy: 'Chép mã' }} />
                </span>
              ) : null}
            </div>
            {story.expiresAt === null ? null : (
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <LastPage expiresAt={story.expiresAt} />
                <span>
                  Đến hết {lastDay.format(story.expiresAt - 1)}
                  <br />
                  <span className={cn(endsSoon(story.expiresAt, now) && 'font-medium text-warning')}>{timeLeft(story.expiresAt, now)}</span>
                </span>
              </div>
            )}
          </div>
        ) : null}
        <p className="mt-4 text-base leading-relaxed">{story.summary}</p>
        {story.keyPoints ? (
          <section className="mt-5 rounded-xl border bg-card p-4">
            <h2 className={H2}>Ý chính của bài</h2>
            <ul className="list-disc space-y-2.5 pl-4.5 leading-relaxed marker:text-primary">
              {story.keyPoints.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">AI tóm tắt từ bài của {story.keyPoints.source}, có thể sai sót.</p>
          </section>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <ButtonLink look="primary" outside href={story.link} className="group">
            Đọc bài gốc
            <ArrowUpRight className="transition-transform duration-300 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </ButtonLink>
          <BookmarkButton saved={story.saved} onSavedChange={(on) => void setSaved(story, on)} name={story.title} className="h-9 px-2.5 pointer-coarse:h-11" data-save />
          <CopyButton value={() => new URL(`/s/${story.id}`, location.href).href} showLabel className="h-9 pointer-coarse:h-11" />
        </div>
        {story.reason || story.importance !== null ? (
          <section className={SECTION}>
            <h2 className={H2}>Vì sao đáng chú ý</h2>
            {story.reason ? <p>{story.reason}</p> : null}
            {story.importance === null ? null : <p className="mt-1.5 text-sm text-muted-foreground">Mức quan trọng {story.importance}/5, do AI chấm.</p>}
          </section>
        ) : null}
        {story.talk ? (
          <section className={SECTION}>
            <h2 className={H2}>Cộng đồng nói gì</h2>
            {story.gist ? (
              <>
                <p>{story.gist}</p>
                <p className="mt-1.5 text-sm text-muted-foreground">AI tóm tắt vài bình luận đầu trên Hacker News. Đây là ý kiến, chưa chắc đúng.</p>
              </>
            ) : null}
            <a href={story.talk.url} target="_blank" rel="noopener noreferrer" className={cn('group inline-flex min-h-6 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline', story.gist && 'mt-3')}>
              {number(story.talk.comments)} bình luận, {number(story.talk.points)} điểm trên Hacker News
              <ArrowUpRight className="size-3.5 transition-transform duration-300 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
          </section>
        ) : null}
        {story.cves.length > 0 ? (
          <section className={SECTION}>
            <h2 className={H2}>Mã lỗ hổng</h2>
            <ul className="flex flex-wrap gap-1.5">
              {story.cves.map((cve) => (
                <li key={cve}>
                  <Link href={`${HOME}?q=${cve}`} title={`Tìm mọi tin về ${cve}`} className="inline-flex h-7 items-center rounded-md border bg-card px-2 font-mono text-xs transition-colors hover:border-primary hover:text-primary">
                    {cve}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section className={SECTION}>
          <h2 className={H2}>Nguồn đưa tin</h2>
          <ul className="space-y-3">
            {story.articles.map((article) => (
              <li key={article.link} className="text-sm">
                <a href={article.link} target="_blank" rel="noopener noreferrer" className="group underline-offset-4 hover:underline">
                  <b className="font-medium">{article.source_name}</b> <span lang={language(article.title)} className="text-muted-foreground transition-colors group-hover:text-foreground">{article.title}</span>
                </a>
                <span className="block text-xs text-muted-foreground">
                  <Time at={article.published_at} now={now} />
                </span>
              </li>
            ))}
          </ul>
        </section>
        {story.related.length > 0 ? (
          <section className={SECTION}>
            <h2 className={H2}>Tin liên quan</h2>
            <ul className="space-y-3.5">
              {story.related.map((other) => (
                <li key={other.id} className="space-y-1">
                  <Title story={other} filter={filter} />
                  <Meta story={other} now={now} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </motion.article>
    </div>
  );
}
