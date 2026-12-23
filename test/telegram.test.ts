import { GrammyError } from 'grammy';
import { expect, test } from 'vitest';
import { toSendError } from '../src/telegram.ts';

const api = (error_code: number, description: string, parameters = {}) =>
  new GrammyError('failed', { ok: false, error_code, description, parameters }, 'sendMessage', {});

test.each([
  ['bad markup', api(400, "Bad Request: can't parse entities"), false],
  ['wrong chat id', api(400, 'Bad Request: chat not found'), true],
  ['blocked bot', api(403, 'Forbidden: bot was blocked by the user'), true],
  ['Telegram outage', api(502, 'Bad Gateway'), true],
  ['no network', new Error('https://api.telegram.org/botSECRET failed'), true],
])('%s → temporary %s', (_name, error, temporary) => {
  const result = toSendError(error);
  expect(result.temporary).toBe(temporary);
  expect(result.message).not.toContain('SECRET');
});

test('retry_after is passed on in milliseconds', () => {
  expect(toSendError(api(429, 'Too Many Requests', { retry_after: 7 }))).toMatchObject({ retryAfterMs: 7000, temporary: true });
});
