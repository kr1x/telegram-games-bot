import cron from 'node-cron';
import { getItadService } from './itad';
import { getCheapSharkService } from './cheapshark';
import {
  getAllGames,
  addPrice,
  getAllLastPrices,
  upsertLastPrice,
} from '../db/database';
import { getBot } from '../bot/bot';
import { formatPrice, escapeMarkdown, sleep, splitMessage } from '../utils';
import type { Game, PriceInfo, PriceDrop } from '../types';

const DELAY_BETWEEN_GAMES_MS = 2000;

export async function checkPricesForGame(game: Game): Promise<PriceDrop[]> {
  const priceDrops: PriceDrop[] = [];

  try {
    let prices: PriceInfo[] = [];

    if (game.itad_id) {
      const itadService = getItadService();
      prices = await itadService.getPricesForGame(game.itad_id);
    }

    if (prices.length === 0 && game.cheapshark_id) {
      const cheapSharkService = getCheapSharkService();
      prices = await cheapSharkService.getPricesForGame(game.cheapshark_id);
    }

    if (prices.length === 0) {
      console.log(`No prices found for ${game.name}`);
      return priceDrops;
    }

    const lastPrices = getAllLastPrices(game.id);
    const lastPriceMap = new Map(lastPrices.map((lp) => [lp.store, lp.price]));

    for (const priceInfo of prices) {
      const lastPrice = lastPriceMap.get(priceInfo.store);

      addPrice(game.id, priceInfo.store, priceInfo.price, priceInfo.currency, priceInfo.url);

      if (lastPrice !== undefined && priceInfo.price < lastPrice) {
        const percentOff = Math.round(((lastPrice - priceInfo.price) / lastPrice) * 100);

        priceDrops.push({
          game,
          store: priceInfo.store,
          oldPrice: lastPrice,
          newPrice: priceInfo.price,
          currency: priceInfo.currency,
          url: priceInfo.url,
          percentOff,
        });
      }

      upsertLastPrice(game.id, priceInfo.store, priceInfo.price);
    }
  } catch (error) {
    console.error(`Error checking prices for ${game.name}:`, error);
  }

  return priceDrops;
}

export async function checkAllPrices(): Promise<Map<string, PriceDrop[]>> {
  console.log('Starting price check...');

  const games = getAllGames();
  const dropsByChat = new Map<string, PriceDrop[]>();

  for (let i = 0; i < games.length; i++) {
    const game = games[i];
    console.log(`Checking prices for ${game.name} (${i + 1}/${games.length})`);

    const drops = await checkPricesForGame(game);

    if (drops.length > 0) {
      const chatId = game.chat_id;
      const existing = dropsByChat.get(chatId) || [];
      existing.push(...drops);
      dropsByChat.set(chatId, existing);
    }

    if (i < games.length - 1) {
      await sleep(DELAY_BETWEEN_GAMES_MS);
    }
  }

  console.log(`Price check completed. Found drops in ${dropsByChat.size} chats.`);
  return dropsByChat;
}

export function formatPriceDropMessage(drops: PriceDrop[]): string {
  if (drops.length === 0) return '';

  const dropsByGame = new Map<number, PriceDrop[]>();
  for (const drop of drops) {
    const existing = dropsByGame.get(drop.game.id) || [];
    existing.push(drop);
    dropsByGame.set(drop.game.id, existing);
  }

  const messages: string[] = [];

  for (const [, gameDrops] of dropsByGame) {
    const gameName = gameDrops[0].game.name;
    let message = `*🎮 Preissenkung: ${escapeMarkdown(gameName)}*\n\n`;

    gameDrops.sort((a, b) => b.percentOff - a.percentOff);

    for (const drop of gameDrops) {
      const oldPriceStr = formatPrice(drop.oldPrice, drop.currency);
      const newPriceStr = formatPrice(drop.newPrice, drop.currency);

      message += `💰 *${escapeMarkdown(drop.store)}*: ${oldPriceStr} → ${newPriceStr} (-${drop.percentOff}%)\n`;
    }

    const bestDeal = gameDrops.reduce((best, current) =>
      current.newPrice < best.newPrice ? current : best
    );

    if (bestDeal.url) {
      message += `\n🔗 [Zum besten Deal](${bestDeal.url})`;
    }

    messages.push(message);
  }

  return messages.join('\n\n---\n\n');
}

async function sendMessageToChat(chatId: string, message: string): Promise<void> {
  const bot = getBot();
  if (!bot) {
    console.error('Bot not initialized');
    return;
  }

  try {
    // Split message if too long
    const chunks = splitMessage(message);

    for (const chunk of chunks) {
      await bot.sendMessage(chatId, chunk, {
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
      });
    }
  } catch (error) {
    console.error(`Error sending message to chat ${chatId}:`, error);
  }
}

let cronJob: cron.ScheduledTask | null = null;

/**
 * Build a valid cron expression for the given interval in hours.
 * Cron hour field is 0-23, so we need to handle intervals appropriately.
 */
function buildCronExpression(intervalHours: number): string {
  // Validate and clamp interval to valid range
  const validInterval = Math.max(1, Math.min(24, Math.floor(intervalHours)));

  if (validInterval === 24) {
    // Run once daily at midnight
    return '0 0 * * *';
  }

  // For intervals 1-23, use step notation
  // e.g., "0 */1 * * *" runs every hour, "0 */6 * * *" runs every 6 hours
  return `0 */${validInterval} * * *`;
}

export function startPriceChecker(intervalHours: number = 1): void {
  if (cronJob) {
    console.log('Price checker already running');
    return;
  }

  // Validate interval
  if (!Number.isFinite(intervalHours) || intervalHours < 1) {
    console.warn(`Invalid interval ${intervalHours}, defaulting to 1 hour`);
    intervalHours = 1;
  }

  if (intervalHours > 24) {
    console.warn(`Interval ${intervalHours} exceeds 24 hours, clamping to 24`);
    intervalHours = 24;
  }

  const cronExpression = buildCronExpression(intervalHours);

  cronJob = cron.schedule(cronExpression, async () => {
    console.log(`Running scheduled price check at ${new Date().toISOString()}`);

    try {
      const dropsByChat = await checkAllPrices();

      for (const [chatId, drops] of dropsByChat) {
        if (drops.length > 0) {
          const message = formatPriceDropMessage(drops);
          await sendMessageToChat(chatId, message);
        }
      }
    } catch (error) {
      console.error('Error in scheduled price check:', error);
    }
  });

  const displayInterval = intervalHours === 24 ? 'once daily' : `every ${Math.floor(intervalHours)} hour(s)`;
  console.log(`Price checker started. Running ${displayInterval}.`);
}

export function stopPriceChecker(): void {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
    console.log('Price checker stopped');
  }
}

export async function runManualPriceCheck(): Promise<void> {
  console.log('Running manual price check...');

  try {
    const dropsByChat = await checkAllPrices();

    for (const [chatId, drops] of dropsByChat) {
      if (drops.length > 0) {
        const message = formatPriceDropMessage(drops);
        await sendMessageToChat(chatId, message);
        console.log(`Sent notification to chat ${chatId} for ${drops.length} price drops`);
      }
    }

    if (dropsByChat.size === 0) {
      console.log('No price drops found');
    }
  } catch (error) {
    console.error('Error in manual price check:', error);
    throw error;
  }
}
