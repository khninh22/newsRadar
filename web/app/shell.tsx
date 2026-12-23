import { Activity, Bell, Bookmark, ChevronRight, Clock, Flag, Flame, LayoutDashboard, type LucideIcon, Menu, Monitor, Moon, Newspaper, Radar, Search, Settings, Sun, Ticket, TriangleAlert } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES } from '../../src/types.ts';
import { filterQuery, HOME, NO_FILTER, OVERVIEW, SETTINGS, type Theme, THEMES, type View } from '../../src/web/filter.ts';
import { CommandPalette, type CommandItem } from '@/components/motion/command-palette';
import { Drawer } from '@/components/motion/drawer';
import { EASE_OUT, SPRING_LAYOUT } from '@/lib/ease';
import { go, type PageData, patch, send, useStore } from '@/lib/store';
import { NAMES, number, THEME_NAMES, VIEW_NAMES } from '@/lib/text';
import { cn } from '@/lib/utils';
import { Button, categoryHref, Count, Link, listHref, storyHref } from './parts';

const VIEW_ICONS: Record<View, LucideIcon> = { hot: Flame, important: Flag, saved: Bookmark, exploited: TriangleAlert, code: Ticket, ending: Clock, alerted: Bell };
const THEME_ICONS: Record<Theme, LucideIcon> = { auto: Monitor, light: Sun, dark: Moon };

/** Where the last press was, so that a new theme opens from there. */
const press = { x: innerWidth / 2, y: innerHeight };
addEventListener('pointerdown', (event) => Object.assign(press, { x: event.clientX, y: event.clientY }), true);

const dark = matchMedia('(prefers-color-scheme: dark)');
function paint(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark' || (theme === 'auto' && dark.matches));
}

export function setTheme(theme: Theme) {
  const change = () => {
    patch((data) => ({ ...data, theme }));
    paint(theme);
  };
  const root = document.documentElement;
  root.style.setProperty('--from-x', `${press.x}px`);
  root.style.setProperty('--from-y', `${press.y}px`);
  if (document.startViewTransition) document.startViewTransition(change);
  else change();
  void send('/prefs', { theme }).catch(() => {});
}

function NavItem({ href, icon: Icon, name, count, active, dim = false, alarm = false, onGo }: { href: string; icon?: LucideIcon; name: string; count?: number; active: boolean; dim?: boolean; alarm?: boolean; onGo?: () => void }) {
  return (
    <li>
      <Link
        href={href}
        onClick={onGo}
        aria-current={active ? 'page' : undefined}
        className={cn('group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[0.8125rem] transition-colors duration-200 pointer-coarse:h-11', active ? 'font-medium text-foreground' : 'text-foreground/75 hover:text-foreground')}
      >
        {active ? <motion.span layoutId="nav" transition={SPRING_LAYOUT} className="absolute inset-0 rounded-md bg-card" /> : <span className="absolute inset-0 rounded-md bg-card/70 opacity-0 transition-opacity duration-200 group-hover:opacity-100" />}
        {Icon ? <Icon className={cn('relative size-4 shrink-0 transition-transform duration-300 ease-out group-hover:scale-110', alarm ? 'text-danger' : active ? 'text-primary' : 'text-muted-foreground')} /> : null}
        <span className="relative min-w-0 flex-1 truncate">{name}</span>
        {count === undefined ? null : <Count className={cn('relative', dim && 'opacity-50', alarm && 'font-medium text-danger')}>{number(count)}</Count>}
      </Link>
    </li>
  );
}

const HEADING = 'px-2 pt-5 pb-1.5 text-[0.6875rem] font-medium text-muted-foreground';

function SideNav({ data, id, onGo }: { data: PageData; id: string; onGo?: () => void }) {
  const { filter, menu, page } = data;
  const onList = page === 'list' || page === 'detail';
  const [open, setOpen] = useState(filter.source !== '');
  return (
    <LayoutGroup id={id}>
      <nav aria-label="Trang và bộ lọc" className="flex min-h-0 flex-1 flex-col">
        <Link href={HOME} onClick={onGo} className="flex h-14 shrink-0 items-center gap-2.5 px-4 text-[0.9375rem] font-semibold tracking-tight">
          <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Radar className="size-4" />
          </span>
          News Radar
        </Link>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-3">
          <ul className="space-y-px">
            <NavItem href={OVERVIEW} icon={LayoutDashboard} name="Tổng quan" active={page === 'overview'} onGo={onGo} />
            <NavItem href={HOME} icon={Newspaper} name="Tin mới" active={onList && filter.view === null && filter.source === ''} onGo={onGo} />
            <NavItem href="/status" icon={Activity} name="Tình trạng radar" active={page === 'status'} onGo={onGo} />
            {data.owner ? <NavItem href={SETTINGS} icon={Settings} name="Cài đặt" active={page === 'settings'} onGo={onGo} /> : null}
          </ul>
          <h2 className={HEADING}>Lọc nhanh</h2>
          <ul className="space-y-px">
            {menu.views.map(({ view, count }) => {
              const chosen = onList && filter.view === view;
              return <NavItem key={view} href={listHref(filter, { view: chosen ? null : view })} icon={VIEW_ICONS[view]} name={VIEW_NAMES[view]} count={count} active={chosen} dim={count === 0} alarm={view === 'exploited' && count > 0} onGo={onGo} />;
            })}
          </ul>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(HEADING, 'flex w-full items-center gap-1.5 text-left hover:text-foreground')}>
            <ChevronRight className={cn('size-3.5 transition-transform duration-300 ease-out', open && 'rotate-90')} />
            <span className="flex-1">Nguồn tin</span>
            <Count>{menu.sources.length}</Count>
          </button>
          <AnimatePresence initial={false}>
            {open ? (
              <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.32, ease: EASE_OUT }} className="space-y-px overflow-hidden">
                {menu.sources.map(({ name, count }) => {
                  const chosen = onList && filter.source === name;
                  return <NavItem key={name} href={listHref(filter, { source: chosen ? '' : name })} name={name} count={count} active={chosen} onGo={onGo} />;
                })}
              </motion.ul>
            ) : null}
          </AnimatePresence>
        </div>
        <div className="shrink-0 border-t p-2.5">
          <div role="group" aria-label="Màu nền" className="grid grid-cols-3 rounded-lg bg-card p-0.5">
            {THEMES.map((theme) => {
              const chosen = theme === data.theme;
              return (
                <button key={theme} type="button" aria-pressed={chosen} onClick={() => setTheme(theme)} className={cn('relative h-7 rounded-md text-xs transition-colors duration-200 pointer-coarse:h-10', chosen ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  {chosen ? <motion.span layoutId="theme" transition={SPRING_LAYOUT} className="absolute inset-0 rounded-md border bg-background shadow-lift" /> : null}
                  <span className="relative">{THEME_NAMES[theme]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </LayoutGroup>
  );
}

function SearchBox({ q }: { q: string }) {
  const [text, setText] = useState(q);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest('input, select, textarea')) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return (
    <form
      role="search"
      action={HOME}
      className="group relative min-w-0 flex-1 md:max-w-72"
      onSubmit={(event) => {
        event.preventDefault();
        // Search starts over in everything, whatever is chosen.
        void go(`${HOME}${filterQuery(NO_FILTER, { q: text.trim() })}`);
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within:text-primary" />
      <input
        ref={input}
        type="search"
        name="q"
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={100}
        autoComplete="off"
        placeholder="Tìm mọi tin, CVE"
        aria-label="Tìm trong mọi tin"
        className="h-8.5 w-full rounded-lg border bg-background pr-9 pl-9 text-[0.8125rem] transition-shadow duration-200 outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-3 focus:ring-primary/20 pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 hidden h-5 -translate-y-1/2 items-center rounded border px-1.5 text-xs text-muted-foreground group-focus-within:hidden md:flex">
        /
      </kbd>
    </form>
  );
}

function useCommands(data: PageData): CommandItem[] {
  return useMemo(() => {
    const to = (id: string, label: string, group: string, href: string, icon?: LucideIcon): CommandItem => ({ id, label, group, ...(icon && { icon }), onSelect: () => void go(href) });
    const top = 'digest' in data ? data.digest.top : [];
    return [
      to('overview', 'Tổng quan', 'Trang', OVERVIEW, LayoutDashboard),
      to('news', 'Tin mới', 'Trang', HOME, Newspaper),
      to('status', 'Tình trạng radar', 'Trang', '/status', Activity),
      ...(data.owner ? [to('settings', 'Cài đặt', 'Trang', SETTINGS, Settings)] : []),
      ...CATEGORIES.map((category) => to(`cat-${category}`, NAMES[category], 'Mục tin', categoryHref(NO_FILTER, category))),
      ...data.menu.views.map(({ view }) => to(`view-${view}`, VIEW_NAMES[view], 'Lọc nhanh', listHref(NO_FILTER, { view }), VIEW_ICONS[view])),
      ...top.map((story) => to(`story-${story.id}`, story.title, 'Nổi bật 24 giờ', storyHref(story.id, NO_FILTER))),
      ...THEMES.map((theme): CommandItem => ({ id: `theme-${theme}`, label: `Màu nền: ${THEME_NAMES[theme]}`, group: 'Giao diện', icon: THEME_ICONS[theme], onSelect: () => setTheme(theme) })),
      ...data.menu.sources.map(({ name }) => to(`source-${name}`, name, 'Nguồn tin', listHref(NO_FILTER, { source: name }))),
    ];
  }, [data]);
}

export function Shell({ children }: { children: ReactNode }) {
  const { data, loading } = useStore();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const commands = useCommands(data);
  const NextTheme = THEME_ICONS[data.theme];

  useEffect(() => {
    paint(data.theme);
    const follow = () => paint(data.theme);
    dark.addEventListener('change', follow);
    return () => dark.removeEventListener('change', follow);
  }, [data.theme]);

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-background focus:px-3 focus:py-2">
        Tới nội dung chính
      </a>
      <AnimatePresence>
        {loading ? (
          <motion.div aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.15 } }} exit={{ opacity: 0 }} className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden">
            <div className="h-full w-2/5 animate-[loading-bar_1s_ease-in-out_infinite] rounded-full bg-primary" />
          </motion.div>
        ) : null}
      </AnimatePresence>
      <aside className="hidden w-56 shrink-0 flex-col border-r lg:flex">
        <SideNav data={data} id="side" />
      </aside>
      <Drawer open={menu} onOpenChange={setMenu} side="left" ariaLabel="Menu" className="flex w-72 max-w-[85vw] flex-col bg-ground">
        <SideNav data={data} id="sheet" onGo={() => setMenu(false)} />
      </Drawer>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 lg:px-5">
          <Button look="ghost" square className="lg:hidden" aria-label="Mở menu" onClick={() => setMenu(true)}>
            <Menu />
          </Button>
          <SearchBox q={data.filter.q} />
          <span className="flex-1 max-md:hidden" />
          <Button look="ghost" className="max-md:hidden" onClick={() => setPalette(true)}>
            Đi nhanh
            <kbd className="rounded border bg-background px-1.5 text-[0.6875rem] font-normal text-muted-foreground">Ctrl K</kbd>
          </Button>
          <Button look="ghost" square aria-label={`Màu nền: ${THEME_NAMES[data.theme]}. Bấm để đổi`} onClick={() => setTheme(THEMES[(THEMES.indexOf(data.theme) + 1) % THEMES.length] ?? 'auto')}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={data.theme} initial={{ rotate: -90, scale: 0.4, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} exit={{ rotate: 90, scale: 0.4, opacity: 0 }} transition={{ duration: 0.18, ease: EASE_OUT }} className="grid">
                <NextTheme />
              </motion.span>
            </AnimatePresence>
          </Button>
        </header>
        <div id="main" className="min-h-0 flex-1">
          {children}
        </div>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} items={commands} recent="radar-commands" />
    </div>
  );
}
