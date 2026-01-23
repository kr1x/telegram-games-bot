import 'dotenv/config';
import { createBot, stopBot } from './bot/bot';
import { initItadService } from './services/itad';
import { getDatabase, closeDatabase } from './db/database';
import { startPriceChecker, stopPriceChecker } from './services/priceChecker';

interface Config {
  telegramBotToken: string;
  itadApiKey: string;
  checkIntervalHours: number;
  region: string;
  currency: string;
}

function loadConfig(): Config {
  const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
  // Support both ITAD_API_KEY and ITAD_CLIENT_ID for backwards compatibility
  const itadApiKey = process.env.ITAD_API_KEY || process.env.ITAD_CLIENT_ID;

  if (!telegramBotToken) {
    throw new Error('TELEGRAM_BOT_TOKEN is required');
  }

  if (!itadApiKey) {
    throw new Error('ITAD_API_KEY is required');
  }

  // Parse and validate check interval
  const parsedInterval = parseInt(process.env.CHECK_INTERVAL_HOURS || '1', 10);
  const checkIntervalHours = Number.isFinite(parsedInterval) && parsedInterval >= 1
    ? Math.min(parsedInterval, 24)
    : 1;

  if (parsedInterval !== checkIntervalHours) {
    console.warn(`CHECK_INTERVAL_HOURS (${process.env.CHECK_INTERVAL_HOURS}) adjusted to ${checkIntervalHours}`);
  }

  return {
    telegramBotToken,
    itadApiKey,
    checkIntervalHours,
    region: process.env.REGION || 'DE',
    currency: process.env.CURRENCY || 'EUR',
  };
}

async function main(): Promise<void> {
  console.log('Starting Telegram Games Price Bot...');

  const config = loadConfig();
  console.log('Configuration loaded');

  // Initialize database
  getDatabase();
  console.log('Database initialized');

  // Initialize ITAD service
  initItadService(config.itadApiKey, config.region, config.currency);
  console.log('IsThereAnyDeal service initialized');

  // Create and start Telegram bot
  createBot(config.telegramBotToken);

  // Start price checker cron job
  startPriceChecker(config.checkIntervalHours);

  console.log('Bot is running. Press Ctrl+C to stop.');
}

// Graceful shutdown
function shutdown(): void {
  console.log('\nShutting down...');

  stopPriceChecker();
  stopBot();
  closeDatabase();

  console.log('Goodbye!');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
  shutdown();
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled rejection at:', promise, 'reason:', reason);
});

main().catch((error) => {
  console.error('Failed to start bot:', error);
  process.exit(1);
});
