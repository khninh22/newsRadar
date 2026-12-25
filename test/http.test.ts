import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { createHttp, isPrivateAddress } from '../src/http.ts';

const publicDns = async () => ['93.184.216.34'];

test.each(['127.0.0.1', '0.0.0.0', '10.0.0.1', '100.64.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '2002:7f00:1::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2'])(
  '%s is private',
  (ip) => expect(isPrivateAddress(ip)).toBe(true),
);

test.each(['8.8.8.8', '172.32.0.1', '2606:4700::1111'])('%s is public', (ip) => expect(isPrivateAddress(ip)).toBe(false));

test('publicOnly refuses a redirect to a private address', async () => {
  const visited: string[] = [];
  const http = createHttp(async (url) => {
    visited.push(String(url));
    return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
  }, publicDns);
  await expect(http('https://public.test/', { publicOnly: true })).rejects.toThrow(/riêng/);
  expect(visited).toEqual(['https://public.test/']);
});

test('publicOnly refuses a host name that resolves to a private address', async () => {
  const http = createHttp(async () => new Response('secret'), async () => ['10.0.0.5']);
  await expect(http('https://inside.test/', { publicOnly: true })).rejects.toThrow(/riêng/);
});

test('a relative redirect is followed and headers are returned', async () => {
  const http = createHttp(async (url) =>
    String(url).endsWith('/start')
      ? new Response(null, { status: 301, headers: { location: '/end' } })
      : new Response('done', { headers: { etag: '"1"', 'last-modified': 'Sun' } }),
  );
  expect(await http('https://a.test/start')).toEqual({ status: 200, body: 'done', etag: '"1"', lastModified: 'Sun' });
});

test('endless redirects stop', async () => {
  const http = createHttp(async () => new Response(null, { status: 302, headers: { location: 'https://a.test/' } }));
  await expect(http('https://a.test/')).rejects.toThrow(/chuyển hướng/);
});

test('a body over the size cap is refused', async () => {
  const http = createHttp(async () => new Response('x'.repeat(50)));
  await expect(http('https://a.test/', { maxBytes: 10 })).rejects.toThrow(/quá lớn/);
});

test('truncate keeps the start of a large body instead', async () => {
  const http = createHttp(async () => new Response('x'.repeat(50)));
  expect((await http('https://a.test/', { maxBytes: 10, truncate: true })).body).toBe('x'.repeat(10));
});

test('requests carry the generic user agent', async () => {
  let agent: string | null = null;
  const http = createHttp(async (_url, init) => {
    agent = new Headers(init?.headers).get('user-agent');
    return new Response('');
  });
  await http('https://a.test/');
  expect(agent).toBe('Mozilla/5.0 (compatible; NewsRadar/1.0)');
});

test('publicOnly checks the address that is connected to, not an earlier answer', async () => {
  let hits = 0;
  const server = createServer((_request, response) => {
    hits++;
    response.end('<meta name="description" content="secret">');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  let asked = 0;
  // The name answers with a public address while it is checked and with this machine afterwards.
  const http = createHttp(undefined, async () => (asked++ === 0 ? ['93.184.216.34'] : ['127.0.0.1']));
  try {
    await expect(http(`http://rebind.test:${port}/`, { publicOnly: true })).rejects.toThrow(/riêng/);
    expect(hits).toBe(0);
  } finally {
    server.close();
  }
});

const bytes = (...parts: (string | number[])[]) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const GBK_WORD = [0xd6, 0xd0, 0xce, 0xc4]; // 中文

test('a body is decoded with the charset its header names', async () => {
  const http = createHttp(async () => new Response(bytes('caf', [0xe9]), { headers: { 'content-type': 'text/html; charset=windows-1252' } }));
  expect((await http('https://a.test/')).body).toBe('café');
});

test('without a header the charset comes from the page or feed itself', async () => {
  const page = createHttp(async () => new Response(bytes('<meta charset="gbk"><title>', GBK_WORD, '</title>'), { headers: { 'content-type': 'text/html' } }));
  expect((await page('https://a.test/')).body).toContain('<title>中文</title>');
  const feed = createHttp(async () => new Response(bytes('<?xml version="1.0" encoding="ISO-8859-1"?><rss>caf', [0xe9], '</rss>')));
  expect((await feed('https://a.test/')).body).toContain('café');
});

test('an unknown charset name falls back to UTF-8', async () => {
  const http = createHttp(async () => new Response('Tiếng Việt', { headers: { 'content-type': 'text/html; charset=no-such-thing' } }));
  expect((await http('https://a.test/')).body).toBe('Tiếng Việt');
});
