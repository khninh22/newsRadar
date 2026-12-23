import { type Bot, GrammyError, InlineKeyboard } from 'grammy';
import { type Button, type Messenger, SendError } from './notify.ts';

/** Only a 400 is about the message itself; everything else is worth waiting out. */
export function toSendError(error: unknown): SendError {
  if (!(error instanceof GrammyError)) return new SendError('không kết nối được Telegram', { temporary: true });
  const retryAfter = error.parameters.retry_after;
  if (retryAfter !== undefined) return new SendError(error.description, { retryAfterMs: retryAfter * 1000 });
  const aboutMessage = error.error_code === 400 && !/chat not found/i.test(error.description);
  return new SendError(error.description, { temporary: !aboutMessage });
}

export function createMessenger(bot: Bot, chatId: string): Messenger {
  const options = (buttons?: Button[]) => ({
    parse_mode: 'HTML' as const,
    link_preview_options: { is_disabled: true },
    ...(buttons ? { reply_markup: new InlineKeyboard([buttons.map((button) => InlineKeyboard.text(button.text, button.data))]) } : {}),
  });
  return {
    async send(html, buttons) {
      try {
        return (await bot.api.sendMessage(chatId, html, options(buttons))).message_id;
      } catch (error) {
        throw toSendError(error);
      }
    },
    async edit(id, html, buttons) {
      try {
        await bot.api.editMessageText(chatId, id, html, options(buttons));
      } catch (error) {
        throw toSendError(error);
      }
    },
  };
}
