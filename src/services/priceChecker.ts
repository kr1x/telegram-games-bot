import cron from 'node-cron';
import { getItadService } from './itad';
import { getCheapSharkService } from './cheapshark';
import {
  getAllGames,
  addPrice,
  getGameTracking,
  upsertGameTracking,
  updateNotifiedPrices,
} from '../db/database';
import { getBot } from '../bot/bot';
import { formatPrice, escapeMarkdown, sleep, splitMessage, getSteamPrice, getCheapestPrice } from '../utils';
import type { Game, PriceInfo, PriceChange, GamePriceChangeResult } from '../types';

const DELAY_BETWEEN_GAMES_MS = 2000;

function timestamp(): string {
  return new Date().toISOString();
}

export async function checkPricesForGame(game: Game): Promise<GamePriceChangeResult> {
  const changes: PriceChange[] = [];
  let allPrices: PriceInfo[] = [];

  try {
    if (game.itad_id) {
      const itadService = getItadService();
      allPrices = await itadService.getPricesForGame(game.itad_id);
    }

    if (allPrices.length === 0 && game.cheapshark_id) {
      const cheapSharkService = getCheapSharkService();
      allPrices = await cheapSharkService.getPricesForGame(game.cheapshark_id);
    }

    if (allPrices.length === 0) {
      console.log(`[${timestamp()}] No prices found for ${game.name}`);
      return { changes, currentCheapest: null, currentSteam: null };
    }

    // Store all prices in history
    for (const priceInfo of allPrices) {
      addPrice(game.id, priceInfo.store, priceInfo.price, priceInfo.currency, priceInfo.url);
    }

    // Get current cheapest and Steam prices
    const currentCheapest = getCheapestPrice(allPrices);
    const currentSteam = getSteamPrice(allPrices);

    // Get last tracked prices
    const tracking = getGameTracking(game.id);

    // Track if we need to initialize notified prices (first time seeing a price)
    let needsNotifiedPriceInit = false;

    // Check if cheapest price changed by >= 1€ compared to last notified price
    if (currentCheapest) {
      if (tracking && tracking.notified_cheapest_price !== null) {
        // We have a previous notified price - check if it changed significantly
        if (Math.abs(tracking.notified_cheapest_price - currentCheapest.price) >= 1.0) {
          changes.push({
            game,
            type: 'cheapest',
            oldPrice: tracking.notified_cheapest_price,
            newPrice: currentCheapest.price,
            oldStore: tracking.cheapest_store || undefined,
            newStore: currentCheapest.store,
            currency: currentCheapest.currency,
            url: currentCheapest.url,
          });
        }
      } else {
        // No notified price yet - initialize it without notification
        needsNotifiedPriceInit = true;
      }
    }

    // Check if Steam price changed by >= 1€ compared to last notified price
    if (currentSteam) {
      if (tracking && tracking.notified_steam_price !== null) {
        // We have a previous notified price - check if it changed significantly
        if (Math.abs(tracking.notified_steam_price - currentSteam.price) >= 1.0) {
          changes.push({
            game,
            type: 'steam',
            oldPrice: tracking.notified_steam_price,
            newPrice: currentSteam.price,
            newStore: currentSteam.store,
            currency: currentSteam.currency,
            url: currentSteam.url,
          });
        }
      } else {
        // No notified price yet - initialize it without notification
        needsNotifiedPriceInit = true;
      }
    }

    // Always update tracking with current values
    upsertGameTracking(
      game.id,
      currentCheapest?.price ?? null,
      currentCheapest?.store ?? null,
      currentSteam?.price ?? null
    );

    // Update notified prices when:
    // 1. Notification is sent (changes.length > 0)
    // 2. First check (!tracking)
    // 3. Notified prices need initialization (were NULL but we have prices now)
    if (changes.length > 0 || !tracking || needsNotifiedPriceInit) {
      updateNotifiedPrices(
        game.id,
        currentCheapest?.price ?? null,
        currentSteam?.price ?? null
      );
    }

  } catch (error) {
    console.error(`[${timestamp()}] Error checking prices for ${game.name}:`, error);
  }

  return {
    changes,
    currentCheapest: getCheapestPrice(allPrices),
    currentSteam: getSteamPrice(allPrices),
  };
}

interface GameChangeWithPrices {
  changes: PriceChange[];
  currentCheapest: PriceInfo | null;
  currentSteam: PriceInfo | null;
  gameId: number;
}

export async function checkAllPrices(): Promise<Map<string, GameChangeWithPrices[]>> {
  console.log(`[${timestamp()}] Starting price check...`);

  const games = getAllGames();
  const changesByChat = new Map<string, GameChangeWithPrices[]>();

  for (let i = 0; i < games.length; i++) {
    const game = games[i];
    console.log(`[${timestamp()}] Checking prices for ${game.name} (${i + 1}/${games.length})`);

    const result = await checkPricesForGame(game);

    if (result.changes.length > 0) {
      const chatId = game.chat_id;
      const existing = changesByChat.get(chatId) || [];
      existing.push({
        changes: result.changes,
        currentCheapest: result.currentCheapest,
        currentSteam: result.currentSteam,
        gameId: game.id
      });
      changesByChat.set(chatId, existing);
    }

    if (i < games.length - 1) {
      await sleep(DELAY_BETWEEN_GAMES_MS);
    }
  }

  console.log(`[${timestamp()}] Price check completed. Found changes in ${changesByChat.size} chats.`);
  return changesByChat;
}

export function formatPriceChangeMessage(gameChangesWithPrices: GameChangeWithPrices[]): string {
  if (gameChangesWithPrices.length === 0) return '';

  const messages: string[] = [];

  for (const { changes, currentCheapest, currentSteam } of gameChangesWithPrices) {
    if (changes.length === 0) continue;

    const gameName = changes[0].game.name;
    let message = `*🎮 Preisänderung: ${escapeMarkdown(gameName)}*\n\n`;

    // Show what changed
    for (const change of changes) {
      const oldPriceStr = change.oldPrice !== null ? formatPrice(change.oldPrice, change.currency) : 'N/A';
      const newPriceStr = formatPrice(change.newPrice, change.currency);

      if (change.type === 'cheapest') {
        const direction = change.oldPrice !== null && change.newPrice < change.oldPrice ? '📉' : '📈';
        const storeChanged = change.oldStore && change.oldStore !== change.newStore;

        if (storeChanged) {
          message += `${direction} *Günstigster:* ${oldPriceStr} → ${newPriceStr}\n`;
          message += `   Store: ${escapeMarkdown(change.oldStore!)} → ${escapeMarkdown(change.newStore)}\n`;
        } else {
          message += `${direction} *Günstigster (${escapeMarkdown(change.newStore)}):* ${oldPriceStr} → ${newPriceStr}\n`;
        }
      } else {
        const direction = change.oldPrice !== null && change.newPrice < change.oldPrice ? '📉' : '📈';
        message += `${direction} *Steam:* ${oldPriceStr} → ${newPriceStr}\n`;
      }
    }

    // Show current status
    message += '\n*📊 Aktuell:*\n';

    if (currentCheapest) {
      const cheapestPriceStr = formatPrice(currentCheapest.price, currentCheapest.currency);
      const steamIsCheapest = currentSteam && currentCheapest.store === currentSteam.store;

      if (steamIsCheapest) {
        message += `🎮 *Steam:* ${cheapestPriceStr} ⭐ günstigster!\n`;
      } else {
        message += `💰 *Günstigster:* ${cheapestPriceStr} @ ${escapeMarkdown(currentCheapest.store)}\n`;

        if (currentSteam) {
          const steamPriceStr = formatPrice(currentSteam.price, currentSteam.currency);
          const diff = currentSteam.price - currentCheapest.price;
          const diffStr = diff > 0 ? ` (+${formatPrice(diff, currentCheapest.currency)})` : '';
          message += `🎮 *Steam:* ${steamPriceStr}${diffStr}\n`;
        } else {
          message += `🎮 *Steam:* nicht verfügbar\n`;
        }
      }
    }

    // Links
    if (currentCheapest?.url) {
      message += `\n🔗 [Zum besten Deal](${currentCheapest.url})`;
    }

    if (currentSteam?.url && currentSteam.store !== currentCheapest?.store) {
      message += `\n🎮 [Zu Steam](${currentSteam.url})`;
    }

    messages.push(message);
  }

  return messages.join('\n\n---\n\n');
}

async function sendMessageToChat(chatId: string, message: string): Promise<void> {
  const bot = getBot();
  if (!bot) {
    console.error(`[${timestamp()}] Bot not initialized`);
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
    console.error(`[${timestamp()}] Error sending message to chat ${chatId}:`, error);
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
    console.log(`[${timestamp()}] Price checker already running`);
    return;
  }

  // Validate interval
  if (!Number.isFinite(intervalHours) || intervalHours < 1) {
    console.warn(`[${timestamp()}] Invalid interval ${intervalHours}, defaulting to 1 hour`);
    intervalHours = 1;
  }

  if (intervalHours > 24) {
    console.warn(`[${timestamp()}] Interval ${intervalHours} exceeds 24 hours, clamping to 24`);
    intervalHours = 24;
  }

  const cronExpression = buildCronExpression(intervalHours);

  cronJob = cron.schedule(cronExpression, async () => {
    console.log(`[${timestamp()}] Running scheduled price check`);

    try {
      const changesByChat = await checkAllPrices();

      for (const [chatId, gameChanges] of changesByChat) {
        if (gameChanges.length > 0) {
          const message = formatPriceChangeMessage(gameChanges);
          await sendMessageToChat(chatId, message);
        }
      }
    } catch (error) {
      console.error(`[${timestamp()}] Error in scheduled price check:`, error);
    }
  });

  const displayInterval = intervalHours === 24 ? 'once daily' : `every ${Math.floor(intervalHours)} hour(s)`;
  console.log(`[${timestamp()}] Price checker started. Running ${displayInterval}.`);
}

export function stopPriceChecker(): void {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
    console.log(`[${timestamp()}] Price checker stopped`);
  }
}

export async function runManualPriceCheck(): Promise<void> {
  console.log(`[${timestamp()}] Running manual price check...`);

  try {
    const changesByChat = await checkAllPrices();

    for (const [chatId, gameChanges] of changesByChat) {
      if (gameChanges.length > 0) {
        const message = formatPriceChangeMessage(gameChanges);
        await sendMessageToChat(chatId, message);
        const totalChanges = gameChanges.reduce((sum, gc) => sum + gc.changes.length, 0);
        console.log(`[${timestamp()}] Sent notification to chat ${chatId} for ${totalChanges} price changes`);
      }
    }

    if (changesByChat.size === 0) {
      console.log(`[${timestamp()}] No price changes found`);
    }
  } catch (error) {
    console.error(`[${timestamp()}] Error in manual price check:`, error);
    throw error;
  }
}
