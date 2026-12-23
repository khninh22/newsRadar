import { expect, test } from 'vitest';
import { escapeHtml, extractCves, jaccard, normalizeUrl, stripHtml, titleTokens, truncate } from '../src/text.ts';

const similarity = (a: string, b: string) => jaccard(titleTokens(a), titleTokens(b));

test('normalizeUrl drops tracking, www, fragment and trailing slash', () => {
  expect(normalizeUrl('https://www.Example.com/a/?utm_source=x&id=2#top')).toBe('https://example.com/a?id=2');
  expect(normalizeUrl('http://example.com/')).toBe('http://example.com');
});

test('normalizeUrl refuses anything but http and https', () => {
  expect(normalizeUrl('javascript:alert(1)')).toBeNull();
  expect(normalizeUrl('not a url')).toBeNull();
});

test('stripHtml removes tags, scripts and entities', () => {
  expect(stripHtml('<p>a &amp; b</p><script>x</script>')).toBe('a & b');
  expect(stripHtml('&#036;100 &#x41; &quot;q&quot;')).toBe('$100 A "q"');
});

test('stripHtml survives invalid numeric entities', () => {
  expect(stripHtml('a &#99999999999; b')).toBe('a b');
});

test('extractCves normalises case and removes repeats', () => {
  expect(extractCves('cve-2026-1234, CVE-2026-1234')).toEqual(['CVE-2026-1234']);
});

test('reworded headlines are similar and unrelated ones are not', () => {
  expect(similarity('Node.js patches critical JSON.parse RCE', 'Critical JSON.parse RCE patched in Node.js')).toBeGreaterThanOrEqual(0.6);
  expect(similarity('Node.js patches critical JSON.parse RCE', 'Mistral launches new coding agent')).toBeLessThan(0.2);
  expect(similarity('', '')).toBe(0);
});

test('Chinese headlines are compared by character pairs', () => {
  expect(similarity('亚马逊免费鸡送两百刀', '网盘又送空间了免费领取')).toBeLessThan(0.6);
  expect(similarity('网盘又送空间了免费领取', '网盘又送空间了免费领取')).toBe(1);
});

test('truncate never exceeds the limit', () => {
  expect(truncate('abcdef', 4)).toBe('abc…');
  expect(truncate('abc', 4)).toBe('abc');
});

test('escapeHtml covers the characters Telegram treats as markup', () => {
  expect(escapeHtml('a<b & "c">')).toBe('a&lt;b &amp; &quot;c&quot;&gt;');
});

test('truncate never leaves half an emoji', () => {
  expect(truncate('ab😀cd', 4)).toBe('ab…');
});

test('stripHtml stays fast on hostile markup', () => {
  const start = performance.now();
  for (const piece of ['<a', '<script ', '<!-- ']) stripHtml(piece.repeat(30_000));
  expect(performance.now() - start).toBeLessThan(500);
});
