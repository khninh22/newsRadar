// Everything works without this file. It opens stories beside the list in place, saves without reloading, looks for new stories and adds shortcuts.
const wide = matchMedia('(min-width: 1100px)');
const links = () => [...document.querySelectorAll('.item h3 a')];
const pane = () => document.querySelector('.detail');
const listHref = () => pane()?.querySelector('.back').href;
const CHECK_EVERY = 5 * 60_000;
let latest = 0;
let latestSave = 0;

document.documentElement.classList.add('js');

/** Choosing a section, a day or a setting loads a new page. What was chosen on the last one tells where to move from. */
function moveControls() {
  const chosen = { tabs: '.tabs [aria-current]', theme: '.theme [aria-pressed="true"]', day: '.strip [aria-current]', summary: '.toggle[name="summary"]' };
  const place = (selector) => {
    const control = document.querySelector(selector);
    // Counts change the widths, so the place alone does not tell whether another one was chosen.
    return control?.offsetWidth ? { name: control.firstChild.textContent, left: control.offsetLeft, width: control.offsetWidth } : null;
  };
  const now = {
    tabs: place(chosen.tabs),
    theme: place(chosen.theme),
    day: document.querySelector(chosen.day)?.dataset.day ?? '',
    summary: document.querySelector(chosen.summary)?.getAttribute('aria-pressed') ?? '',
  };
  let before;
  try {
    before = JSON.parse(sessionStorage.getItem('controls'));
    sessionStorage.setItem('controls', JSON.stringify(now));
  } catch {
    // Storage is switched off: controls change without moving.
  }
  if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const move = (name, pseudoElement, frames, easing) => document.querySelector(chosen[name]).animate(frames, { duration: 420, easing, pseudoElement });
  for (const name of ['tabs', 'theme']) {
    const [from, to] = [before[name], now[name]];
    if (!from || !to || from.name === to.name) continue;
    move(name, '::before', { left: [`${from.left - to.left}px`, '0px'], right: [`${to.left + to.width - from.left - from.width}px`, '0px'] }, 'cubic-bezier(.3, 1.35, .5, 1)');
  }
  if (now.day && now.day !== before.day) move('day', '::before', { opacity: [0, 1, 1], transform: ['scale(.4)', 'scale(1.06)', 'none'] }, 'ease-out');
  if (now.summary && before.summary && now.summary !== before.summary) {
    const ends = ['translateX(0)', 'translateX(14px)'];
    move('summary', '::after', { transform: now.summary === 'true' ? ends : ends.reverse() }, 'cubic-bezier(.3, 1.5, .5, 1)');
  }
}
moveControls();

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

/** The button of an open story and the one in the list show the same mark. */
function setSaved(form, on) {
  const button = form.querySelector('button');
  button.value = on ? 0 : 1;
  button.setAttribute('aria-pressed', String(on));
  if (form.matches('.save')) button.querySelector('span').textContent = on ? 'Đã lưu' : 'Lưu';
  else button.title = on ? 'Bỏ lưu' : 'Lưu tin';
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

async function load(href) {
  const request = ++latest;
  const page = await fetchPage(href);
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
      () => true,
      () => false,
    );
    words.textContent = done ? 'Đã chép' : 'Không chép được';
    copy.classList.toggle('said', done);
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
  const on = button.value === '1';
  const options = { method: 'POST', body: new URLSearchParams({ ...Object.fromEntries(new FormData(form)), on: button.value }) };
  // Shown at once; the answer brings the numbers of the menu, and a failure brings back the truth.
  const { pathname } = new URL(form.action);
  for (const same of document.querySelectorAll('.save, .keep')) if (new URL(same.action).pathname === pathname) setSaved(same, on);
  button.classList.toggle('burst', on);
  const request = ++latestSave;
  try {
    const page = await fetchPage(form.action, options);
    if (request === latestSave) refresh(page);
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
