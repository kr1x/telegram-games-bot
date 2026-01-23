import TelegramBot from 'node-telegram-bot-api';
import { getGamesByChat, getLatestPrices, addPrice, upsertLastPrice } from '../../db/database';
import { getItadService } from '../../services/itad';
import { formatPrice, escapeMarkdown, sleep, splitMessage, deleteMessageLater, deleteMessageNow, getSteamPrice } from '../../utils';
import type { Game, PriceInfo } from '../../types';

export function registerListGamesCommand(bot: TelegramBot): void {
  bot.onText(/\/list_games/, async (msg) => {
    const chatId = msg.chat.id;
    const chatIdStr = chatId.toString();
    const messageIdsToDelete: number[] = [];

    // Delete user's command message
    deleteMessageNow(bot, chatId, msg.message_id);

    try {
      const games = getGamesByChat(chatIdStr);

      if (games.length === 0) {
        const emptyMsg = await bot.sendMessage(chatId, '📋 Die Wunschliste ist leer.\n\nFüge Spiele mit `/add_game <spielname>` hinzu.', {
          parse_mode: 'Markdown',
        });
        deleteMessageLater(bot, chatId, emptyMsg.message_id);
        return;
      }

      // Send initial message
      const loadingMsg = await bot.sendMessage(chatId, `📋 Lade Preise für ${games.length} Spiel${games.length !== 1 ? 'e' : ''}...`);

      // Fetch prices for all games
      const gamesWithPrices = await fetchPricesForGames(games);

      // Build the message
      let message = '*📋 Wunschliste*\n\n';

      for (let i = 0; i < gamesWithPrices.length; i++) {
        const { game, cheapestPrice, steamPrice, source } = gamesWithPrices[i];
        const sourceIcon = source === 'cache' ? '💾' : '🌐';

        message += `*${i + 1}. ${escapeMarkdown(game.name)}* ${sourceIcon}\n`;

        if (cheapestPrice) {
          const priceStr = formatPrice(cheapestPrice.price, cheapestPrice.currency);
          const cutStr = cheapestPrice.cut && cheapestPrice.cut > 0 ? ` (-${cheapestPrice.cut}%)` : '';

          // Check if Steam IS the cheapest
          const steamIsCheapest = steamPrice && cheapestPrice.store === steamPrice.store;

          if (steamIsCheapest) {
            message += `   🎮 *Steam:* ${priceStr}${cutStr} ⭐ günstigster!\n`;
          } else {
            message += `   💰 *Günstigster:* ${priceStr}${cutStr} @ ${escapeMarkdown(cheapestPrice.store)}\n`;

            if (steamPrice) {
              const steamPriceStr = formatPrice(steamPrice.price, steamPrice.currency);
              const steamCutStr = steamPrice.cut && steamPrice.cut > 0 ? ` (-${steamPrice.cut}%)` : '';
              const diff = steamPrice.price - cheapestPrice.price;
              const diffStr = diff > 0 ? ` (+${formatPrice(diff, cheapestPrice.currency)})` : '';
              message += `   🎮 *Steam:* ${steamPriceStr}${steamCutStr}${diffStr}\n`;
            } else {
              message += `   🎮 *Steam:* nicht verfügbar\n`;
            }
          }

          if (cheapestPrice.url) {
            message += `   🔗 [Zum Deal](${cheapestPrice.url})\n`;
          }
        } else {
          message += `   ❓ Keine Preise verfügbar\n`;
        }

        message += '\n';
      }

      message += `_Insgesamt: ${games.length} Spiel${games.length !== 1 ? 'e' : ''}_\n`;
      message += `_💾 = Cache, 🌐 = Live | ⭐ = Steam günstigster_`;

      // Split message if too long for Telegram
      const chunks = splitMessage(message);

      // Edit the first message with the first chunk
      await bot.editMessageText(chunks[0], {
        chat_id: chatId,
        message_id: loadingMsg.message_id,
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
      });
      messageIdsToDelete.push(loadingMsg.message_id);

      // Send additional chunks as new messages
      for (let i = 1; i < chunks.length; i++) {
        const chunkMsg = await bot.sendMessage(chatId, chunks[i], {
          parse_mode: 'Markdown',
          disable_web_page_preview: true,
        });
        messageIdsToDelete.push(chunkMsg.message_id);
      }

      // Delete all list messages after 1 minute
      for (const msgId of messageIdsToDelete) {
        deleteMessageLater(bot, chatId, msgId);
      }
    } catch (error) {
      console.error('List games error:', error);
      const errorMsg = await bot.sendMessage(chatId, '❌ Fehler beim Abrufen der Wunschliste.');
      deleteMessageLater(bot, chatId, errorMsg.message_id);
    }
  });
}

interface GameWithPrices {
  game: Game;
  cheapestPrice: PriceInfo | null;
  steamPrice: PriceInfo | null;
  source: 'cache' | 'live';
}

async function fetchPricesForGames(games: Game[]): Promise<GameWithPrices[]> {
  const results: GameWithPrices[] = [];
  const itadService = getItadService();

  for (const game of games) {
    let cheapestPrice: PriceInfo | null = null;
    let steamPrice: PriceInfo | null = null;
    let source: 'cache' | 'live' = 'cache';

    // First, try to get cached prices from database
    const cachedPrices = getLatestPrices(game.id);

    if (cachedPrices.length > 0) {
      // Convert cached prices to PriceInfo format
      const priceInfos: PriceInfo[] = cachedPrices.map(p => ({
        store: p.store,
        price: p.price,
        currency: p.currency,
        url: p.url || '',
      }));

      // Already sorted by price ASC
      cheapestPrice = priceInfos[0];
      steamPrice = getSteamPrice(priceInfos);
      source = 'cache';
    } else if (game.itad_id) {
      // No cache, fetch live
      try {
        const livePrices = await itadService.getPricesForGame(game.itad_id);

        if (livePrices.length > 0) {
          cheapestPrice = livePrices[0]; // Already sorted by price
          steamPrice = getSteamPrice(livePrices);
          source = 'live';

          // Cache the prices for next time
          for (const price of livePrices.slice(0, 15)) {
            addPrice(game.id, price.store, price.price, price.currency, price.url);
            upsertLastPrice(game.id, price.store, price.price);
          }
        }

        // Small delay to respect rate limits
        await sleep(500);
      } catch (error) {
        console.error(`Error fetching prices for ${game.name}:`, error);
      }
    }

    results.push({ game, cheapestPrice, steamPrice, source });
  }

  return results;
}
