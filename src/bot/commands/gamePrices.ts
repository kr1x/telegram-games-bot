import TelegramBot from 'node-telegram-bot-api';
import { getItadService } from '../../services/itad';
import { getCheapSharkService } from '../../services/cheapshark';
import { searchGamesByName } from '../../db/database';
import { ExpiringMap, formatPrice, escapeMarkdown, validateGameName, deleteMessageLater, deleteMessageNow, getSteamPrice } from '../../utils';
import type { Game, PriceInfo } from '../../types';

interface PendingPriceQuery {
  games: Game[];
  selectionMessageId?: number;
}

// Auto-expire pending queries after 5 minutes
const pendingPriceQueries = new ExpiringMap<number, PendingPriceQuery>(5 * 60 * 1000);

export function registerGamePricesCommand(bot: TelegramBot): void {
  bot.onText(/\/game_prices(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    const chatIdStr = chatId.toString();
    const rawGameName = match?.[1];
    const progressMessageIds: number[] = [];

    // Delete user's command message
    deleteMessageNow(bot, chatId, msg.message_id);

    // Validate and sanitize input
    const validation = validateGameName(rawGameName);
    if (!validation.valid) {
      const errorMsg = await bot.sendMessage(chatId, `❌ ${validation.error}\nBeispiel: \`/game_prices Elden Ring\``, {
        parse_mode: 'Markdown',
      });
      deleteMessageLater(bot, chatId, errorMsg.message_id);
      return;
    }

    const gameName = validation.sanitized;

    try {
      // First check if the game is on this chat's wishlist
      const matchingGames = searchGamesByName(chatIdStr, gameName);

      if (matchingGames.length === 0) {
        // Game not on wishlist, search ITAD directly
        const searchMsg = await bot.sendMessage(chatId, `🔍 Suche Preise für "${escapeMarkdown(gameName)}"...`, { parse_mode: 'Markdown' });
        progressMessageIds.push(searchMsg.message_id);

        const itadService = getItadService();
        const searchResults = await itadService.searchGames(gameName);

        if (searchResults.length === 0) {
          for (const msgId of progressMessageIds) {
            await deleteMessageNow(bot, chatId, msgId);
          }
          const notFoundMsg = await bot.sendMessage(chatId, `❌ Kein Spiel mit dem Namen "${escapeMarkdown(gameName)}" gefunden.`, { parse_mode: 'Markdown' });
          deleteMessageLater(bot, chatId, notFoundMsg.message_id);
          return;
        }

        const prices = await itadService.getPricesForGame(searchResults[0].id);
        await sendPricesMessage(bot, chatId, searchResults[0].title, prices, progressMessageIds);
        return;
      }

      if (matchingGames.length === 1) {
        await fetchAndSendPrices(bot, chatId, matchingGames[0], progressMessageIds);
        return;
      }

      // Multiple matches, let user choose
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

      const selectionMsg = await bot.sendMessage(chatId, 'Mehrere Spiele gefunden. Für welches möchtest du die Preise sehen?', {
        reply_markup: {
          inline_keyboard: keyboard,
        },
      });

      pendingPriceQueries.set(chatId, {
        games: matchingGames,
        selectionMessageId: selectionMsg.message_id
      });
    } catch (error) {
      console.error('Game prices error:', error);
      for (const msgId of progressMessageIds) {
        await deleteMessageNow(bot, chatId, msgId);
      }
      const errorMsg = await bot.sendMessage(chatId, '❌ Fehler beim Abrufen der Preise.');
      deleteMessageLater(bot, chatId, errorMsg.message_id);
    }
  });

  // Handle callback queries for price queries
  bot.on('callback_query', async (query) => {
    if (!query.data?.startsWith('game_prices:')) return;
    if (!query.message) return;

    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;
    const action = query.data.replace('game_prices:', '');

    bot.answerCallbackQuery(query.id);

    if (action === 'cancel') {
      pendingPriceQueries.delete(chatId);
      await deleteMessageNow(bot, chatId, messageId);
      return;
    }

    const index = parseInt(action, 10);
    const pending = pendingPriceQueries.get(chatId);

    if (!pending || index >= pending.games.length) {
      await bot.editMessageText('❌ Auswahl abgelaufen. Bitte erneut suchen.', {
        chat_id: chatId,
        message_id: messageId,
      });
      deleteMessageLater(bot, chatId, messageId);
      return;
    }

    const selectedGame = pending.games[index];
    pendingPriceQueries.delete(chatId);

    // Delete selection message
    await deleteMessageNow(bot, chatId, messageId);

    await fetchAndSendPrices(bot, chatId, selectedGame, []);
  });
}

async function fetchAndSendPrices(bot: TelegramBot, chatId: number, game: Game, progressMessageIds: number[]): Promise<void> {
  try {
    const searchMsg = await bot.sendMessage(chatId, `🔍 Suche Preise für "${escapeMarkdown(game.name)}"...`, { parse_mode: 'Markdown' });
    progressMessageIds.push(searchMsg.message_id);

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

    await sendPricesMessage(bot, chatId, game.name, prices, progressMessageIds);
  } catch (error) {
    console.error('Fetch prices error:', error);
    for (const msgId of progressMessageIds) {
      await deleteMessageNow(bot, chatId, msgId);
    }
    const errorMsg = await bot.sendMessage(chatId, '❌ Fehler beim Abrufen der Preise.');
    deleteMessageLater(bot, chatId, errorMsg.message_id);
  }
}

async function sendPricesMessage(bot: TelegramBot, chatId: number, gameName: string, prices: PriceInfo[], progressMessageIds: number[]): Promise<void> {
  // Delete progress messages
  for (const msgId of progressMessageIds) {
    await deleteMessageNow(bot, chatId, msgId);
  }

  if (prices.length === 0) {
    const notFoundMsg = await bot.sendMessage(chatId, `❌ Keine Preise für "${escapeMarkdown(gameName)}" gefunden.`, { parse_mode: 'Markdown' });
    deleteMessageLater(bot, chatId, notFoundMsg.message_id);
    return;
  }

  const cheapestPrice = prices[0]; // Already sorted by price
  const steamPrice = getSteamPrice(prices);
  const steamIsCheapest = steamPrice && cheapestPrice.store === steamPrice.store;

  let message = `*🎮 Preise für ${escapeMarkdown(gameName)}*\n\n`;

  // Summary section: Cheapest + Steam
  message += `*📊 Übersicht:*\n`;

  if (steamIsCheapest) {
    const priceStr = formatPrice(cheapestPrice.price, cheapestPrice.currency);
    const cutStr = cheapestPrice.cut && cheapestPrice.cut > 0 ? ` (-${cheapestPrice.cut}%)` : '';
    message += `🎮 *Steam:* ${priceStr}${cutStr} ⭐ günstigster!\n`;
  } else {
    const cheapestPriceStr = formatPrice(cheapestPrice.price, cheapestPrice.currency);
    const cheapestCutStr = cheapestPrice.cut && cheapestPrice.cut > 0 ? ` (-${cheapestPrice.cut}%)` : '';
    message += `💰 *Günstigster:* ${cheapestPriceStr}${cheapestCutStr} @ ${escapeMarkdown(cheapestPrice.store)}\n`;

    if (steamPrice) {
      const steamPriceStr = formatPrice(steamPrice.price, steamPrice.currency);
      const steamCutStr = steamPrice.cut && steamPrice.cut > 0 ? ` (-${steamPrice.cut}%)` : '';
      const diff = steamPrice.price - cheapestPrice.price;
      const diffStr = diff > 0 ? ` (+${formatPrice(diff, cheapestPrice.currency)})` : '';
      message += `🎮 *Steam:* ${steamPriceStr}${steamCutStr}${diffStr}\n`;
    } else {
      message += `🎮 *Steam:* nicht verfügbar\n`;
    }
  }

  // All prices section
  message += `\n*💰 Alle Preise:*\n`;

  const topPrices = prices.slice(0, 10);

  for (const price of topPrices) {
    const priceStr = formatPrice(price.price, price.currency);
    const cutStr = price.cut && price.cut > 0 ? ` (-${price.cut}%)` : '';
    const steamIcon = price.store === 'Steam' ? '🎮' : '•';

    message += `${steamIcon} *${escapeMarkdown(price.store)}*: ${priceStr}${cutStr}\n`;
  }

  if (cheapestPrice.url) {
    message += `\n🔗 [Zum besten Deal](${cheapestPrice.url})`;
  }

  if (steamPrice && steamPrice.url && !steamIsCheapest) {
    message += `\n🎮 [Zu Steam](${steamPrice.url})`;
  }

  if (prices.length > 10) {
    message += `\n\n_...und ${prices.length - 10} weitere Angebote_`;
  }

  const priceMsg = await bot.sendMessage(chatId, message, {
    parse_mode: 'Markdown',
    disable_web_page_preview: true,
  });
  deleteMessageLater(bot, chatId, priceMsg.message_id);
}
