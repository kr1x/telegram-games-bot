import TelegramBot from 'node-telegram-bot-api';
import { getItadService } from '../../services/itad';
import { addGame, getGameByItadId, getGameByName } from '../../db/database';
import { ExpiringMap, escapeMarkdown, validateGameName } from '../../utils';
import type { ITADSearchResult } from '../../types';

interface PendingSelection {
  results: ITADSearchResult[];
  chatId: string;
  page: number;
}

// Auto-expire pending selections after 5 minutes
const pendingSelections = new ExpiringMap<number, PendingSelection>(5 * 60 * 1000);
const RESULTS_PER_PAGE = 5;

export function registerAddGameCommand(bot: TelegramBot): void {
  bot.onText(/\/add_game(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    const chatIdStr = chatId.toString();
    const userId = msg.from?.id.toString() || 'unknown';
    const rawGameName = match?.[1];

    // Validate and sanitize input
    const validation = validateGameName(rawGameName);
    if (!validation.valid) {
      bot.sendMessage(chatId, `❌ ${validation.error}\nBeispiel: \`/add_game Elden Ring\``, {
        parse_mode: 'Markdown',
      });
      return;
    }

    const gameName = validation.sanitized;

    try {
      const itadService = getItadService();

      bot.sendMessage(chatId, `🔍 Suche nach "${escapeMarkdown(gameName)}"...`, { parse_mode: 'Markdown' });

      const searchResults = await itadService.searchGames(gameName);

      if (searchResults.length === 0) {
        bot.sendMessage(chatId, `❌ Kein Spiel mit dem Namen "${gameName}" gefunden.`);
        return;
      }

      if (searchResults.length === 1) {
        const game = searchResults[0];
        await addGameToWishlist(bot, chatId, chatIdStr, game, userId);
        return;
      }

      // Multiple results - show selection with pagination
      pendingSelections.set(chatId, {
        results: searchResults,
        chatId: chatIdStr,
        page: 0
      });

      await showGameSelection(bot, chatId, searchResults, 0);
    } catch (error) {
      console.error('Add game error:', error);
      bot.sendMessage(chatId, '❌ Fehler bei der Suche. Bitte versuche es später erneut.');
    }
  });

  // Handle callback queries for game selection
  bot.on('callback_query', async (query) => {
    if (!query.data?.startsWith('add_game:')) return;
    if (!query.message) return;

    const chatId = query.message.chat.id;
    const userId = query.from.id.toString();
    const action = query.data.replace('add_game:', '');

    bot.answerCallbackQuery(query.id);

    const pending = pendingSelections.get(chatId);
    if (!pending) {
      bot.editMessageText('❌ Auswahl abgelaufen. Bitte erneut suchen.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
      return;
    }

    if (action === 'cancel') {
      pendingSelections.delete(chatId);
      bot.editMessageText('Abgebrochen.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
      return;
    }

    if (action === 'prev') {
      pending.page = Math.max(0, pending.page - 1);
      pendingSelections.set(chatId, pending); // Refresh TTL
      await updateGameSelection(bot, chatId, query.message.message_id, pending.results, pending.page);
      return;
    }

    if (action === 'next') {
      const maxPage = Math.ceil(pending.results.length / RESULTS_PER_PAGE) - 1;
      pending.page = Math.min(maxPage, pending.page + 1);
      pendingSelections.set(chatId, pending); // Refresh TTL
      await updateGameSelection(bot, chatId, query.message.message_id, pending.results, pending.page);
      return;
    }

    const index = parseInt(action, 10);
    if (isNaN(index) || index >= pending.results.length) {
      bot.editMessageText('❌ Auswahl nicht mehr gültig.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
      return;
    }

    const selectedGame = pending.results[index];
    const chatIdStr = pending.chatId;
    pendingSelections.delete(chatId);

    bot.editMessageText(`Füge "${selectedGame.title}" hinzu...`, {
      chat_id: chatId,
      message_id: query.message.message_id,
    });

    await addGameToWishlist(bot, chatId, chatIdStr, selectedGame, userId);
  });
}

async function showGameSelection(
  bot: TelegramBot,
  chatId: number,
  results: ITADSearchResult[],
  page: number
): Promise<void> {
  const keyboard = buildSelectionKeyboard(results, page);
  const totalPages = Math.ceil(results.length / RESULTS_PER_PAGE);

  const message = `*${results.length} Spiele gefunden*\n\nBitte wähle das richtige Spiel aus:\n_(Seite ${page + 1}/${totalPages})_`;

  bot.sendMessage(chatId, message, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: keyboard,
    },
  });
}

async function updateGameSelection(
  bot: TelegramBot,
  chatId: number,
  messageId: number,
  results: ITADSearchResult[],
  page: number
): Promise<void> {
  const keyboard = buildSelectionKeyboard(results, page);
  const totalPages = Math.ceil(results.length / RESULTS_PER_PAGE);

  const message = `*${results.length} Spiele gefunden*\n\nBitte wähle das richtige Spiel aus:\n_(Seite ${page + 1}/${totalPages})_`;

  bot.editMessageText(message, {
    chat_id: chatId,
    message_id: messageId,
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: keyboard,
    },
  });
}

function buildSelectionKeyboard(
  results: ITADSearchResult[],
  page: number
): TelegramBot.InlineKeyboardButton[][] {
  const start = page * RESULTS_PER_PAGE;
  const end = Math.min(start + RESULTS_PER_PAGE, results.length);
  const pageResults = results.slice(start, end);
  const totalPages = Math.ceil(results.length / RESULTS_PER_PAGE);

  const keyboard: TelegramBot.InlineKeyboardButton[][] = pageResults.map((game, idx) => [
    {
      text: game.title,
      callback_data: `add_game:${start + idx}`,
    },
  ]);

  // Navigation row
  if (totalPages > 1) {
    const navRow: TelegramBot.InlineKeyboardButton[] = [];

    if (page > 0) {
      navRow.push({
        text: '⬅️ Zurück',
        callback_data: 'add_game:prev',
      });
    }

    if (page < totalPages - 1) {
      navRow.push({
        text: 'Weiter ➡️',
        callback_data: 'add_game:next',
      });
    }

    if (navRow.length > 0) {
      keyboard.push(navRow);
    }
  }

  // Cancel button
  keyboard.push([
    {
      text: '❌ Abbrechen',
      callback_data: 'add_game:cancel',
    },
  ]);

  return keyboard;
}

async function addGameToWishlist(
  bot: TelegramBot,
  chatId: number,
  chatIdStr: string,
  game: ITADSearchResult,
  userId: string
): Promise<void> {
  try {
    // Check if game already exists in this chat
    const existingByItadId = getGameByItadId(chatIdStr, game.id);
    if (existingByItadId) {
      bot.sendMessage(chatId, `ℹ️ "${game.title}" ist bereits auf der Wunschliste.`);
      return;
    }

    const existingByName = getGameByName(chatIdStr, game.title);
    if (existingByName) {
      bot.sendMessage(chatId, `ℹ️ "${game.title}" ist bereits auf der Wunschliste.`);
      return;
    }

    // Add game to database with chat_id
    const newGame = addGame(chatIdStr, game.title, game.id, null, userId);

    bot.sendMessage(chatId, `✅ "${newGame.name}" wurde zur Wunschliste hinzugefügt!`);
  } catch (error) {
    console.error('Error adding game:', error);
    bot.sendMessage(chatId, '❌ Fehler beim Hinzufügen des Spiels.');
  }
}
