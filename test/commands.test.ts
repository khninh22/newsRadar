import { Bot } from 'grammy';
import { expect, test } from 'vitest';
import { addressNews, addWebCommands, onlyChat } from '../src/commands.ts';
import { openDb } from '../src/db.ts';

test('a new address is announced once', () => {
  const db = openDb(':memory:');
  expect(addressNews(db, 'https://a.test')).toContain('https://a.test');
  expect(addressNews(db, 'https://a.test')).toBeNull();
  expect(addressNews(db, 'https://b.test')).toContain('https://b.test');
});

test('/web answers with the address, and only in the chat of the owner', async () => {
  const bot = new Bot('1:x', { botInfo: { id: 1, is_bot: true, first_name: 'Radar', username: 'radar_bot' } as never });
  const sent: string[] = [];
  bot.api.config.use(async (_next, _method, payload) => {
    sent.push((payload as { text: string }).text);
    return { ok: true, result: {} } as never;
  });
  onlyChat(bot, '77');
  addWebCommands(bot, 'https://a.test');
  const say = (chat: number) =>
    bot.handleUpdate({ update_id: 1, message: { message_id: 1, date: 0, chat: { id: chat, type: 'private', first_name: 'x' }, text: '/web', entities: [{ type: 'bot_command', offset: 0, length: 4 }] } } as never);
  await say(99);
  expect(sent).toEqual([]);
  await say(77);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('https://a.test');
  expect(sent[0]).not.toContain('login');
});
