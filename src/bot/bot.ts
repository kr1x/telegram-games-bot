import TelegramBot from 'node-telegram-bot-api';
import { registerHelpCommand } from './commands/help';
import { registerAddGameCommand } from './commands/addGame';
import { registerRemoveGameCommand } from './commands/removeGame';
import { registerListGamesCommand } from './commands/listGames';
import { registerGamePricesCommand } from './commands/gamePrices';

let bot: TelegramBot | null = null;

export function createBot(token: string): TelegramBot {
  if (bot) {
    return bot;
  }

  bot = new TelegramBot(token, {
    polling: {
      autoStart: true,
      params: {
        timeout: 10,
      },
      interval: 2000,
    },
  });

  // Register all command handlers
  registerHelpCommand(bot);
  registerAddGameCommand(bot);
  registerRemoveGameCommand(bot);
  registerListGamesCommand(bot);
  registerGamePricesCommand(bot);

  // Error handling
  bot.on('polling_error', (error) => {
    console.error('Telegram polling error:', error.message);
  });

  bot.on('error', (error) => {
    console.error('Telegram bot error:', error.message);
  });

  console.log('Telegram bot started successfully');

  return bot;
}

export function getBot(): TelegramBot | null {
  return bot;
}

export function stopBot(): void {
  if (bot) {
    bot.stopPolling();
    bot = null;
    console.log('Telegram bot stopped');
  }
}

export async function sendChannelMessage(channelId: string, message: string): Promise<void> {
  if (!bot) {
    console.error('Bot not initialized');
    return;
  }

  try {
    await bot.sendMessage(channelId, message, {
      parse_mode: 'Markdown',
      disable_web_page_preview: true,
    });
  } catch (error) {
    console.error('Error sending channel message:', error);
  }
}
