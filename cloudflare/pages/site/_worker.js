// Every request that gets here counts toward 100,000 a day, so crawlers are turned away before they find more links.
const CRAWLERS = /bot\b|crawl|spider|slurp|bytespider|gptbot|claudebot|scrapy|python-requests|headless/i;
/** Shows a preview when someone shares a link. */
const WELCOME = /telegrambot/i;

/** The short address. Hands every request to the Worker `tin`, which talks to the server. */
export default {
  fetch(request, env) {
    if (new URL(request.url).pathname === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
    }
    const agent = request.headers.get('user-agent') ?? '';
    if (CRAWLERS.test(agent) && !WELCOME.test(agent)) return new Response('Crawlers are not allowed here, see /robots.txt\n', { status: 403 });
    return env.TIN.fetch(request);
  },
};
