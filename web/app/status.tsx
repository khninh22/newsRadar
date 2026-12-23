import { motion } from 'motion/react';
import { sourceState } from '../../src/types.ts';
import type { Status as Numbers } from '../../src/web/queries.ts';
import { CopyButton } from '@/components/motion/copy-button';
import { NumberTicker } from '@/components/motion/number-ticker';
import { EASE_OUT } from '@/lib/ease';
import { ago, NAMES, number } from '@/lib/text';
import { cn } from '@/lib/utils';
import { Card, Sources, sourcesNote, Usage } from './overview';
import { ButtonLink, Panel, Time } from './parts';
import { HOME } from '../../src/web/filter.ts';

const OUTPUTS = [
  { name: 'RSS', path: '/rss.xml', use: 'Dán vào ứng dụng đọc RSS. Thêm bộ lọc như trên danh sách, ví dụ ?cat=security hoặc ?view=hot.' },
  { name: 'API', path: '/api/stories', use: 'JSON cho chương trình khác, nhận cùng bộ lọc. Từng tin ở /api/stories/<số>.' },
  { name: 'MCP', path: '/mcp', use: 'Cho trợ lý AI tìm và đọc tin của radar, kiểu Streamable HTTP, không cần khóa.' },
];

export function Status({ status, now }: { status: Numbers; now: number }) {
  const figures: [string, number][] = [
    ['Tin đang lưu', status.stories],
    ['Thu thập 24 giờ', status.today],
    ['Đã báo 24 giờ', status.alerted],
    ['Đang chờ dịch', status.waiting],
  ];
  return (
    <div className="thin-scroll relative h-full overflow-x-hidden overflow-y-auto">
      <div className="mx-auto max-w-[84rem] space-y-4 p-4 lg:p-6">
        <h1 className="text-lg font-semibold tracking-tight">Tình trạng radar</h1>
        <dl className="grid grid-cols-2 gap-3 *:min-w-0 lg:gap-4 xl:grid-cols-4">
          {figures.map(([label, value], index) => (
            <motion.div key={label} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE_OUT, delay: index * 0.05 }}>
              <Panel className="p-4 lg:p-5">
                <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tracking-tight">
                  <NumberTicker value={value} locale="vi-VN" startOnView={false} />
                </dd>
              </Panel>
            </motion.div>
          ))}
        </dl>
        <div className="grid gap-3 *:min-w-0 lg:gap-4 xl:grid-cols-3">
          <Card order={4} title="Nguồn tin" note={sourcesNote(status.sources)} className="xl:col-span-2">
            <Sources sources={status.sources} now={now} />
          </Card>
          <Card order={5} title="AI hôm nay" note="Hạn mức tính lại lúc 7 giờ sáng. Radar chỉ dùng tới 80%.">
            <Usage ai={status.ai} />
            <ul className="mt-4 space-y-1 border-t pt-3 text-xs text-muted-foreground tabular-nums">
              {status.ai.map((ai) => (
                <li key={ai.id} className="flex justify-between gap-3">
                  <span>{ai.id}</span>
                  <span>
                    {number(ai.tokens)} / {number(ai.maxTokens)} token
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <Card order={6} title="Từng nguồn">
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  {['Nguồn', 'Mục', 'Lấy được gần nhất', 'Trạng thái'].map((name) => (
                    <th key={name} scope="col" className="px-2 pb-2 font-medium">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {status.sources.map((source) => {
                  const state = sourceState(source);
                  const bad = state === 'failing';
                  return (
                    <tr key={source.name} className="border-t align-top transition-colors hover:bg-card">
                      <th scope="row" className="px-2 py-2.5 font-medium">
                        {source.name}
                        <small className="block text-xs font-normal text-muted-foreground">{source.host}</small>
                      </th>
                      <td className="px-2 py-2.5">{NAMES[source.category]}</td>
                      <td className="px-2 py-2.5 text-muted-foreground">{source.lastSuccessAt === null ? 'chưa lần nào' : <Time at={source.lastSuccessAt} now={now} />}</td>
                      <td className="px-2 py-2.5">
                        <span className="flex items-center gap-2">
                          <i aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', bad ? 'bg-danger' : state === 'ok' ? 'bg-success' : 'bg-quiet')} />
                          <span className={cn(bad && 'font-medium text-danger')}>{bad ? `Lỗi${source.failingSince === null ? '' : ` từ ${ago(source.failingSince, now)}`}` : state === 'retrying' ? 'Đang thử lại' : state === 'new' ? 'Chưa chạy' : 'Ổn'}</span>
                        </span>
                        {source.failures > 0 && source.error ? <small className="mt-0.5 block max-w-md text-xs break-words text-muted-foreground">{source.error}</small> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card order={7} title="Dùng ở nơi khác" note="Mở cho mọi người, chỉ đọc.">
          <ul className="grid gap-5 lg:grid-cols-3">
            {OUTPUTS.map(({ name, path, use }) => (
              <li key={path} className="min-w-0">
                <h3 className="text-sm font-medium">{name}</h3>
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md border bg-card px-2 py-1.5 font-mono text-xs">{location.origin + path}</code>
                  <CopyButton value={location.origin + path} />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{use}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

export function Missing() {
  return (
    <Panel className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 p-10 text-center">
      <h1 className="text-xl font-semibold">Không có trang này</h1>
      <p className="text-muted-foreground">Tin có thể đã bị xóa vì quá 90 ngày, hoặc địa chỉ bị sai.</p>
      <ButtonLink look="primary" href={HOME}>
        Về danh sách tin
      </ButtonLink>
    </Panel>
  );
}
