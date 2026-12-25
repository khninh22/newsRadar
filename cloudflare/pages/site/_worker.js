// Every request that gets here counts toward 100,000 a day, so crawlers are turned away before they find more links.
const CRAWLERS = /bot\b|crawl|spider|slurp|bytespider|gptbot|claudebot|scrapy|python-requests|headless/i;
/** Shows a preview when someone shares a link. */
const WELCOME = /telegrambot/i;
/** Made for programs: the feed, the API and MCP. They hold no links to more pages like themselves. */
const FOR_PROGRAMS = /^\/(rss\.xml|mcp|api\/stories(\/\d+)?)$/;

/** The short address. Hands every request to the Worker `tin`, which talks to the server. */
export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
    }
    const agent = request.headers.get('user-agent') ?? '';
    if (CRAWLERS.test(agent) && !WELCOME.test(agent) && !FOR_PROGRAMS.test(pathname)) return new Response('Crawlers are not allowed here, see /robots.txt\n', { status: 403 });
    // The radar counts new browsers per address. Whatever the reader sent under this name is replaced.
    const passed = new Request(request);
    passed.headers.set('x-client-ip', request.headers.get('cf-connecting-ip') ?? '');
    return env.TIN.fetch(passed);
  },
};
