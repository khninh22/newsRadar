// Everything works without this file. It opens stories beside the list in place, saves without reloading, looks for new stories and adds shortcuts.
const wide = matchMedia('(min-width: 1100px)');
const links = () => [...document.querySelectorAll('.item h3 a')];
const pane = () => document.querySelector('.detail');
const listHref = () => pane()?.querySelector('.back').href;
const CHECK_EVERY = 5 * 60_000;
let latest = 0;

document.documentElement.classList.add('js');
document.querySelector('.filters')?.addEventListener('change', (event) => event.currentTarget.requestSubmit());

// The chosen quick view may be past the edge of a narrow screen.
document.querySelector('.quick [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
document.querySelector('.to-sources')?.addEventListener('click', () => {
  document.querySelector('.by-source').open = true;
});

function mark(path) {
  for (const link of links()) {
    if (link.pathname === path) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
}

function setPage(name, title) {
  document.body.className = `page-${name}`;
  document.title = title;
  // "Tới nội dung chính" leads to the story when one is open.
  document.querySelector('.list').id = name === 'list' ? 'main' : '';
}

/** Takes the marks of every row and the quick view numbers from a freshly loaded page. */
function refresh(page) {
  for (const fresh of page.querySelectorAll('.item')) {
    const old = document.querySelector(`.item[data-story="${fresh.dataset.story}"]`);
    if (!old) continue;
    old.className = fresh.className;
    const pressed = fresh.querySelector('.keep button');
    const button = old.querySelector('.keep button');
    button.value = pressed.value;
    button.title = pressed.title;
    button.setAttribute('aria-pressed', pressed.getAttribute('aria-pressed'));
  }
  for (const place of ['.views', '.quick ul']) document.querySelector(place).replaceWith(page.querySelector(place));
}

function show(page) {
  const next = page.querySelector('.detail');
  if (!next) throw new Error('no story');
  if (pane()) pane().replaceWith(next);
  else document.body.append(next);
  setPage('detail', page.title);
  refresh(page);
}

const fetchPage = async (href, options) => {
  const response = await fetch(href, options);
  if (!response.ok) throw new Error(String(response.status));
  return new DOMParser().parseFromString(await response.text(), 'text/html');
};

async function load(href, options) {
  const request = ++latest;
  const page = await fetchPage(href, options);
  // A newer choice was made while this one was loading.
  if (request !== latest) return false;
  show(page);
  return true;
}

async function open(href, remember) {
  mark(new URL(href, location.href).pathname);
  try {
    if ((await load(href)) && remember) history.pushState(null, '', href);
    document.querySelector('.item a[aria-current]')?.scrollIntoView({ block: 'nearest' });
  } catch {
    location.href = href;
  }
}

function close(remember) {
  latest++;
  const href = listHref();
  const current = document.querySelector('.item a[aria-current]');
  pane()?.remove();
  mark('');
  setPage('list', 'Tin mới · News Radar');
  current?.focus();
  if (remember && href) history.pushState(null, '', href);
}

document.addEventListener('click', async (event) => {
  const copy = event.target.closest('.copy');
  if (copy) {
    const words = copy.querySelector('span') ?? copy;
    const before = copy.dataset.words ?? (copy.dataset.words = words.textContent);
    const text = copy.dataset.copy ?? new URL(copy.dataset.copyPath, location.href).href;
    const done = await navigator.clipboard.writeText(text).then(
      () => 'Đã chép',
      () => 'Không chép được',
    );
    words.textContent = done;
    copy.classList.add('said');
    setTimeout(() => {
      words.textContent = before;
      copy.classList.remove('said');
    }, 2000);
    return;
  }
  const link = event.target.closest('.item h3 a, .digest h3 a, .related a, .detail-bar a');
  if (!link || !wide.matches || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (link.matches('.back')) close(true);
  else open(link.href, true);
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!form.matches('.save, .keep')) return;
  event.preventDefault();
  const button = form.querySelector('button');
  const options = { method: 'POST', body: new URLSearchParams({ ...Object.fromEntries(new FormData(form)), on: button.value }) };
  try {
    if (form.matches('.save')) {
      if (await load(form.action, options)) pane().querySelector('.save button').focus();
      return;
    }
    refresh(await fetchPage(form.action, options));
    // The same story may be open beside the list.
    if (pane()?.querySelector('.save').action.split('?')[0] === form.action) await load(location.href);
  } catch {
    location.reload();
  }
});

/** Newer stories are offered, never pushed in while someone is reading. */
setInterval(async () => {
  const known = document.querySelector('.items');
  const { searchParams } = new URL(listHref() ?? location.href);
  if (document.hidden || !known || searchParams.has('page') || searchParams.has('sort') || document.querySelector('.fresh')) return;
  try {
    const href = listHref() ?? location.href;
    const page = await fetchPage(href);
    const count = [...page.querySelectorAll('.item')].findIndex((row) => document.querySelector(`.item[data-story="${row.dataset.story}"]`));
    if (count < 1) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fresh';
    button.textContent = `Có ${count} tin mới, bấm để xem`;
    button.addEventListener('click', () => location.assign(href));
    document.querySelector('.list').prepend(button);
  } catch {
    // Offline for now; the next round tries again.
  }
}, CHECK_EVERY);

addEventListener('popstate', () => {
  if (location.pathname.startsWith('/s/')) open(location.href, false);
  else if (pane()) close(false);
});

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, select, textarea')) return;
  if (event.key === '/') {
    const search = document.querySelector('.search [type=search]');
    if (!search?.checkVisibility()) return;
    event.preventDefault();
    search.focus();
    search.select();
  } else if (event.key === 's' && pane()) {
    pane().querySelector('.save').requestSubmit();
  } else if (event.key === 'Escape' && pane() && !document.querySelector('#menu:popover-open')) {
    if (wide.matches) close(true);
    else location.href = listHref();
  } else if ((event.key === 'j' || event.key === 'k') && wide.matches) {
    const all = links();
    const now = all.findIndex((link) => link.hasAttribute('aria-current'));
    const next = all[now + (event.key === 'j' ? 1 : -1)];
    if (!next) return;
    next.focus();
    open(next.href, true);
  }
});

// A story opened in place changes the address, not the forms already on the page: come back to where we are now.
document.addEventListener('submit', (event) => {
  if (event.target.matches('form[action="/prefs"]')) event.target.elements.back.value = location.pathname + location.search;
});
