import { useSyncExternalStore } from 'react';
import type { PageData } from '../../src/web/page.ts';

export type { PageData };
export type ListPage = Extract<PageData, { page: 'list' | 'detail' }>;

interface State {
  data: PageData;
  /** The address being loaded, while the old page is still shown. */
  loading: string | null;
}

const first = JSON.parse(document.getElementById('page')?.textContent ?? '{}') as PageData;
let state: State = { data: first, loading: null };
let latest = 0;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export const useStore = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );

export const here = () => location.pathname + location.search;

async function request(href: string, init?: RequestInit): Promise<PageData> {
  const response = await fetch(href, { ...init, headers: { accept: 'application/json' } });
  // These two carry a sentence for the reader.
  if (response.status === 422 || response.status === 403) throw new Error(await response.text());
  if (!response.ok && response.status !== 404) throw new Error();
  const data = (await response.json()) as PageData;
  // A newer release is running: its data may no longer fit this copy of the app.
  if (data.version !== first.version) {
    location.assign(init ? here() : href);
    throw new Error('reload');
  }
  return data;
}

/** Loads an address and shows it. The old page stays until the new one is here. */
export async function go(href: string, how: 'push' | 'replace' | 'none' = 'push'): Promise<void> {
  const turn = ++latest;
  set({ loading: href });
  try {
    const data = await request(href);
    // A newer choice was made while this one was loading.
    if (turn !== latest) return;
    if (how === 'push' && href !== here()) history.pushState(null, '', href);
    if (how === 'replace') history.replaceState(null, '', href);
    document.title = `${data.title} · News Radar`;
    set({ data, loading: null });
  } catch {
    if (turn === latest) location.assign(href);
  }
}

/** Sends a form and shows what the server answers for the page we are on. */
export async function send(path: string, fields: Record<string, string>): Promise<void> {
  const turn = ++latest;
  const data = await request(path, { method: 'POST', body: new URLSearchParams({ ...fields, back: here() }) });
  if (turn === latest) set({ data, loading: null });
}

/** The same address again, without anything on screen saying so. */
export async function peek(href: string): Promise<PageData | null> {
  try {
    return await request(href);
  } catch {
    return null;
  }
}

/** Changes what is on screen before the server has answered. */
export function patch(change: (data: PageData) => PageData) {
  set({ data: change(state.data) });
}

addEventListener('popstate', () => void go(here(), 'none'));
