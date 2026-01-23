import TelegramBot from 'node-telegram-bot-api';
import { getGamesByChat, getLatestPrices, addPrice, upsertLastPrice } from '../../db/database';
import { getItadService } from '../../services/itad';
import { formatPrice, escapeMarkdown, sleep, splitMessage } from '../../utils';
import type { Game, PriceInfo } from '../../types';

export function registerListGamesCommand(bot: TelegramBot): void {
  bot.onText(/\/list_games/, async (msg) => {
    const chatId = msg.chat.id;
    const chatIdStr = chatId.toString();

    try {
      const games = getGamesByChat(chatIdStr);

      if (games.length === 0) {
        bot.sendMessage(chatId, '📋 Die Wunschliste ist leer.\n\nFüge Spiele mit `/add_game <spielname>` hinzu.', {
          parse_mode: 'Markdown',
        });
        return;
      }

      // Send initial message
      const loadingMsg = await bot.sendMessage(chatId, `📋 Lade Preise für ${games.length} Spiel${games.length !== 1 ? 'e' : ''}...`);

      // Fetch prices for all games
      const gamesWithPrices = await fetchPricesForGames(games);

      // Build the message
      let message = '*📋 Wunschliste*\n\n';

      for (let i = 0; i < gamesWithPrices.length; i++) {
        const { game, bestPrice, source } = gamesWithPrices[i];

        message += `*${i + 1}. ${escapeMarkdown(game.name)}*\n`;

        if (bestPrice) {
          const priceStr = formatPrice(bestPrice.price, bestPrice.currency);
          const cutStr = bestPrice.cut && bestPrice.cut > 0 ? ` (-${bestPrice.cut}%)` : '';
          const sourceIcon = source === 'cache' ? '💾' : '🌐';

          message += `   ${sourceIcon} ${priceStr}${cutStr} @ ${escapeMarkdown(bestPrice.store)}\n`;

          if (bestPrice.url) {
            message += `   🔗 [Zum Deal](${bestPrice.url})\n`;
          }
        } else {
          message += `   ❓ Keine Preise verfügbar\n`;
        }

        message += '\n';
      }

      message += `_Insgesamt: ${games.length} Spiel${games.length !== 1 ? 'e' : ''}_\n`;
      message += `_💾 = Cache, 🌐 = Live abgefragt_`;

      // Split message if too long for Telegram
      const chunks = splitMessage(message);

      // Edit the first message with the first chunk
      await bot.editMessageText(chunks[0], {
        chat_id: chatId,
        message_id: loadingMsg.message_id,
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
      });

      // Send additional chunks as new messages
      for (let i = 1; i < chunks.length; i++) {
        await bot.sendMessage(chatId, chunks[i], {
          parse_mode: 'Markdown',
          disable_web_page_preview: true,
        });
      }
    } catch (error) {
      console.error('List games error:', error);
      bot.sendMessage(chatId, '❌ Fehler beim Abrufen der Wunschliste.');
    }
  });
}

interface GameWithPrice {
  game: Game;
  bestPrice: PriceInfo | null;
  source: 'cache' | 'live';
}

async function fetchPricesForGames(games: Game[]): Promise<GameWithPrice[]> {
  const results: GameWithPrice[] = [];
  const itadService = getItadService();

  for (const game of games) {
    let bestPrice: PriceInfo | null = null;
    let source: 'cache' | 'live' = 'cache';

    // First, try to get cached prices from database
    const cachedPrices = getLatestPrices(game.id);

    if (cachedPrices.length > 0) {
      // Use cached price (already sorted by price ASC)
      const cached = cachedPrices[0];
      bestPrice = {
        store: cached.store,
        price: cached.price,
        currency: cached.currency,
        url: cached.url || '',
      };
      source = 'cache';
    } else if (game.itad_id) {
      // No cache, fetch live
      try {
        const livePrices = await itadService.getPricesForGame(game.itad_id);

        if (livePrices.length > 0) {
          bestPrice = livePrices[0]; // Already sorted by price
          source = 'live';

          // Cache the prices for next time
          for (const price of livePrices.slice(0, 10)) {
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

    results.push({ game, bestPrice, source });
  }

  return results;
}
