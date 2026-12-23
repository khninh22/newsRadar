import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Agent, fetch as pinnedFetch } from 'undici';

const USER_AGENT = 'Mozilla/5.0 (compatible; NewsRadar/1.0)';
const MAX_REDIRECTS = 5;

export interface HttpResult {
  status: number;
  body: string;
  etag?: string;
  lastModified?: string;
}

export interface HttpOptions {
  headers?: Record<string, string>;
  /** Sent with POST. */
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Keep the first maxBytes instead of failing. */
  truncate?: boolean;
  /** Refuse hosts on private networks. Required for links that come from feed content. */
  publicOnly?: boolean;
}

export type Http = (url: string, options?: HttpOptions) => Promise<HttpResult>;

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) blocked.addSubnet(net, prefix, 'ipv6');

export function isPrivateAddress(ip: string): boolean {
  return blocked.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Lookup = (host: string) => Promise<string[]>;

const PRIVATE = 'Từ chối địa chỉ mạng riêng';
const SNIFF_BYTES = 1024;

const systemLookup: Lookup = async (host) => (await dnsLookup(host, { all: true })).map((entry) => entry.address);

/**
 * A name can answer differently each time it is asked, so checking it before the request proves nothing.
 * Here the check sits on the connection itself: the address that was checked is the one that is dialled.
 */
function guardedFetch(lookup: Lookup): Fetch {
  const guard: LookupFunction = (host, options, done) => {
    lookup(host).then(
      (addresses) => {
        if (addresses.length === 0 || addresses.some(isPrivateAddress)) return done(new Error(PRIVATE), '', 0);
        const found = addresses.map((address) => ({ address, family: isIP(address) }));
        const first = found[0];
        if (options.all) done(null, found);
        else if (first) done(null, first.address, first.family);
      },
      (error: NodeJS.ErrnoException) => done(error, '', 0),
    );
  };
  const dispatcher = new Agent({ connect: { lookup: guard } });
  return (url, init) => pinnedFetch(url, { ...init, dispatcher } as Parameters<typeof pinnedFetch>[1]) as unknown as Promise<Response>;
}

/** The fetch error only says "fetch failed"; the refusal is underneath. */
function isRefusal(error: unknown): boolean {
  for (let cause = error, depth = 0; cause instanceof Error && depth < 5; cause = cause.cause, depth++) {
    if (cause.message === PRIVATE) return true;
  }
  return false;
}

function decoder(label: string | undefined): InstanceType<typeof TextDecoder> | null {
  try {
    return label ? new TextDecoder(label.trim()) : null;
  } catch {
    return null;
  }
}

/** The header wins; otherwise the page or feed says it near its start. Without either, UTF-8. */
function decode(bytes: Buffer, contentType: string | null): string {
  const named = decoder(/charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType ?? '')?.[1]);
  if (named) return named.decode(bytes);
  const head = bytes.subarray(0, SNIFF_BYTES).toString('latin1');
  const declared = /<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)/i.exec(head)?.[1] ?? /<meta[^>]*charset\s*=\s*["']?([\w.:-]+)/i.exec(head)?.[1];
  return (decoder(declared) ?? new TextDecoder()).decode(bytes);
}

async function readCapped(response: Response, maxBytes: number, truncate: boolean): Promise<string> {
  if (!response.body) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    if (size + chunk.byteLength > maxBytes) {
      if (!truncate) throw new Error(`Phản hồi quá lớn (hơn ${maxBytes} byte)`);
      chunks.push(chunk.subarray(0, maxBytes - size));
      break;
    }
    size += chunk.byteLength;
    chunks.push(chunk);
  }
  return decode(Buffer.concat(chunks), response.headers.get('content-type'));
}

export function createHttp(fetchImpl?: Fetch, lookup: Lookup = systemLookup): Http {
  const open = fetchImpl ?? fetch;
  const guarded = fetchImpl ?? guardedFetch(lookup);

  /** Refuses early and with a plain message. An address written out in the link is never looked up, so this is its only check. */
  async function assertPublic(url: URL): Promise<void> {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = isIP(host) ? [host] : await lookup(host);
    if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error(PRIVATE);
  }

  return async (start, { headers = {}, body, timeoutMs = 20_000, maxBytes = 10_000_000, truncate = false, publicOnly = false } = {}) => {
    const signal = AbortSignal.timeout(timeoutMs);
    let url = new URL(start);
    let sent = headers;
    let payload = body;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`Giao thức không hỗ trợ: ${url.protocol}`);
      if (publicOnly) await assertPublic(url);
      const response = await (publicOnly ? guarded : open)(url.href, {
        ...(payload === undefined ? {} : { method: 'POST', body: payload }),
        headers: { 'user-agent': USER_AGENT, ...sent },
        redirect: 'manual',
        signal,
      }).catch((error: unknown) => {
        throw isRefusal(error) ? new Error(PRIVATE) : error;
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && response.status !== 304 && location) {
        await response.body?.cancel();
        const next = new URL(location, url);
        if (next.origin !== url.origin) sent = Object.fromEntries(Object.entries(sent).filter(([name]) => name.toLowerCase() !== 'authorization'));
        payload = undefined;
        url = next;
        continue;
      }
      const etag = response.headers.get('etag');
      const lastModified = response.headers.get('last-modified');
      return {
        status: response.status,
        body: await readCapped(response, maxBytes, truncate),
        ...(etag ? { etag } : {}),
        ...(lastModified ? { lastModified } : {}),
      };
    }
    throw new Error('Quá nhiều lần chuyển hướng');
  };
}
