import TelegramBot from 'node-telegram-bot-api';
import { getItadService } from '../../services/itad';
import { getCheapSharkService } from '../../services/cheapshark';
import { searchGamesByName } from '../../db/database';
import { ExpiringMap, formatPrice, escapeMarkdown, validateGameName } from '../../utils';
import type { Game, PriceInfo } from '../../types';

// Auto-expire pending queries after 5 minutes
const pendingPriceQueries = new ExpiringMap<number, Game[]>(5 * 60 * 1000);

export function registerGamePricesCommand(bot: TelegramBot): void {
  bot.onText(/\/game_prices(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    const chatIdStr = chatId.toString();
    const rawGameName = match?.[1];

    // Validate and sanitize input
    const validation = validateGameName(rawGameName);
    if (!validation.valid) {
      bot.sendMessage(chatId, `❌ ${validation.error}\nBeispiel: \`/game_prices Elden Ring\``, {
        parse_mode: 'Markdown',
      });
      return;
    }

    const gameName = validation.sanitized;

    try {
      // First check if the game is on this chat's wishlist
      const matchingGames = searchGamesByName(chatIdStr, gameName);

      if (matchingGames.length === 0) {
        // Game not on wishlist, search ITAD directly
        bot.sendMessage(chatId, `🔍 Suche Preise für "${escapeMarkdown(gameName)}"...`, { parse_mode: 'Markdown' });

        const itadService = getItadService();
        const searchResults = await itadService.searchGames(gameName);

        if (searchResults.length === 0) {
          bot.sendMessage(chatId, `❌ Kein Spiel mit dem Namen "${gameName}" gefunden.`);
          return;
        }

        const prices = await itadService.getPricesForGame(searchResults[0].id);
        await sendPricesMessage(bot, chatId, searchResults[0].title, prices);
        return;
      }

      if (matchingGames.length === 1) {
        await fetchAndSendPrices(bot, chatId, matchingGames[0]);
        return;
      }

      // Multiple matches, let user choose
      pendingPriceQueries.set(chatId, matchingGames);

      const keyboard: TelegramBot.InlineKeyboardButton[][] = matchingGames.slice(0, 5).map((game, index) => [
        {
          text: game.name,
          callback_data: `game_prices:${index}`,
        },
      ]);

      keyboard.push([
        {
          text: '❌ Abbrechen',
          callback_data: 'game_prices:cancel',
        },
      ]);

      bot.sendMessage(chatId, 'Mehrere Spiele gefunden. Für welches möchtest du die Preise sehen?', {
        reply_markup: {
          inline_keyboard: keyboard,
        },
      });
    } catch (error) {
      console.error('Game prices error:', error);
      bot.sendMessage(chatId, '❌ Fehler beim Abrufen der Preise.');
    }
  });

  // Handle callback queries for price queries
  bot.on('callback_query', async (query) => {
    if (!query.data?.startsWith('game_prices:')) return;
    if (!query.message) return;

    const chatId = query.message.chat.id;
    const action = query.data.replace('game_prices:', '');

    bot.answerCallbackQuery(query.id);

    if (action === 'cancel') {
      pendingPriceQueries.delete(chatId);
      bot.editMessageText('Abgebrochen.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
      return;
    }

    const index = parseInt(action, 10);
    const matchingGames = pendingPriceQueries.get(chatId);

    if (!matchingGames || index >= matchingGames.length) {
      bot.editMessageText('❌ Auswahl abgelaufen. Bitte erneut suchen.', {
        chat_id: chatId,
        message_id: query.message.message_id,
      });
      return;
    }

    const selectedGame = matchingGames[index];
    pendingPriceQueries.delete(chatId);

    bot.editMessageText(`🔍 Suche Preise für "${selectedGame.name}"...`, {
      chat_id: chatId,
      message_id: query.message.message_id,
    });

    await fetchAndSendPrices(bot, chatId, selectedGame);
  });
}

async function fetchAndSendPrices(bot: TelegramBot, chatId: number, game: Game): Promise<void> {
  try {
    bot.sendMessage(chatId, `🔍 Suche Preise für "${game.name}"...`);

    let prices: PriceInfo[] = [];

    if (game.itad_id) {
      const itadService = getItadService();
      prices = await itadService.getPricesForGame(game.itad_id);
    }

    // Fallback to CheapShark if no ITAD prices
    if (prices.length === 0 && game.cheapshark_id) {
      const cheapSharkService = getCheapSharkService();
      prices = await cheapSharkService.getPricesForGame(game.cheapshark_id);
    }

    await sendPricesMessage(bot, chatId, game.name, prices);
  } catch (error) {
    console.error('Fetch prices error:', error);
    bot.sendMessage(chatId, '❌ Fehler beim Abrufen der Preise.');
  }
}

async function sendPricesMessage(bot: TelegramBot, chatId: number, gameName: string, prices: PriceInfo[]): Promise<void> {
  if (prices.length === 0) {
    bot.sendMessage(chatId, `❌ Keine Preise für "${gameName}" gefunden.`);
    return;
  }

  let message = `*🎮 Preise für ${escapeMarkdown(gameName)}*\n\n`;

  const topPrices = prices.slice(0, 10);

  for (const price of topPrices) {
    const priceStr = formatPrice(price.price, price.currency);
    const cutStr = price.cut && price.cut > 0 ? ` (-${price.cut}%)` : '';

    message += `💰 *${escapeMarkdown(price.store)}*: ${priceStr}${cutStr}\n`;
  }

  if (prices.length > 0 && prices[0].url) {
    message += `\n🔗 [Zum besten Deal](${prices[0].url})`;
  }

  if (prices.length > 10) {
    message += `\n\n_...und ${prices.length - 10} weitere Angebote_`;
  }

  bot.sendMessage(chatId, message, {
    parse_mode: 'Markdown',
    disable_web_page_preview: true,
  });
}
