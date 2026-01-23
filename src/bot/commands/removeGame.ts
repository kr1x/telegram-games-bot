import TelegramBot from 'node-telegram-bot-api';
import { removeGame, searchGamesByName } from '../../db/database';
import { ExpiringMap, validateGameName, escapeMarkdown } from '../../utils';
import type { Game } from '../../types';

// Auto-expire pending removals after 5 minutes
const pendingRemovals = new ExpiringMap<number, Game[]>(5 * 60 * 1000);

export function registerRemoveGameCommand(bot: TelegramBot): void {
  bot.onText(/\/remove_game(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    const chatIdStr = chatId.toString();
    const rawGameName = match?.[1];

    // Validate and sanitize input
    const validation = validateGameName(rawGameName);
    if (!validation.valid) {
      bot.sendMessage(chatId, `❌ ${validation.error}\nBeispiel: \`/remove_game Elden Ring\``, {
        parse_mode: 'Markdown',
      });
      return;
    }

    const gameName = validation.sanitized;

    try {
      // Search for the game in this chat's wishlist
      const matchingGames = searchGamesByName(chatIdStr, gameName);

      if (matchingGames.length === 0) {
        bot.sendMessage(chatId, `❌ Kein Spiel mit dem Namen "${escapeMarkdown(gameName)}" auf der Wunschliste gefunden.`, { parse_mode: 'Markdown' });
        return;
      }

      if (matchingGames.length === 1) {
        const game = matchingGames[0];
        const removed = removeGame(game.id);

        if (removed) {
          bot.sendMessage(chatId, `✅ "${game.name}" wurde von der Wunschliste entfernt.`);
        } else {
          bot.sendMessage(chatId, '❌ Fehler beim Entfernen des Spiels.');
        }
        return;
      }

      // Multiple matches, let user choose
      pendingRemovals.set(chatId, matchingGames);

      const keyboard: TelegramBot.InlineKeyboardButton[][] = matchingGames.slice(0, 5).map((game, index) => [
        {
          text: game.name,
          callback_data: `remove_game:${index}`,
        },
      ]);

      keyboard.push([
        {
          text: '❌ Abbrechen',
          callback_data: 'remove_game:cancel',
        },
      ]);

      bot.sendMessage(chatId, 'Mehrere Spiele gefunden. Welches möchtest du entfernen?', {
        reply_markup: {
          inline_keyboard: keyboard,
        },
      });
    } catch (error) {
      console.error('Remove game error:', error);
      bot.sendMessage(chatId, '❌ Fehler beim Entfernen. Bitte versuche es später erneut.');
    }
  });

  // Handle callback queries for game removal
  bot.on('callback_query', async (query) => {
    if (!query.data?.startsWith('remove_game:')) return;
    if (!query.message) return;

    const chatId = query.message.chat.id;
    const action = query.data.replace('remove_game:', '');

    bot.answerCallbackQuery(query.id);

    if (action === 'cancel') {
      pendingRemovals.delete(chatId);
      bot.editMessageText('Abgebrochen.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
      return;
    }

    const index = parseInt(action, 10);
    const matchingGames = pendingRemovals.get(chatId);

    if (!matchingGames || index >= matchingGames.length) {
      bot.editMessageText('❌ Auswahl abgelaufen. Bitte erneut suchen.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
      return;
    }

    const selectedGame = matchingGames[index];
    pendingRemovals.delete(chatId);

    const removed = removeGame(selectedGame.id);

    if (removed) {
      bot.editMessageText(`✅ "${selectedGame.name}" wurde von der Wunschliste entfernt.`, {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
    } else {
      bot.editMessageText('❌ Fehler beim Entfernen des Spiels.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
    }
  });
}
