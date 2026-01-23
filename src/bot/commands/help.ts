import TelegramBot from 'node-telegram-bot-api';
import { deleteMessageLater, deleteMessageNow } from '../../utils';

export function registerHelpCommand(bot: TelegramBot): void {
  bot.onText(/\/help/, async (msg) => {
    const chatId = msg.chat.id;

    // Delete user's command message
    deleteMessageNow(bot, chatId, msg.message_id);

    const helpText = `
*Telegram Games Price Bot*

Ich überwache Spielepreise und benachrichtige dich bei Preissenkungen!

*Verfügbare Befehle:*

/add\\_game <spielname> - Fügt ein Spiel zur Wunschliste hinzu
/remove\\_game <spielname> - Entfernt ein Spiel von der Liste
/list\\_games - Zeigt alle Spiele auf der Wunschliste
/game\\_prices <spielname> - Zeigt aktuelle Preise für ein Spiel
/help - Zeigt diese Hilfe

*Beispiele:*
\`/add_game Elden Ring\`
\`/game_prices Cyberpunk 2077\`

*Hinweis:* Preise werden stündlich überprüft. Bei Preissenkungen erhältst du automatisch eine Benachrichtigung!
    `.trim();

    const helpMsg = await bot.sendMessage(chatId, helpText, { parse_mode: 'Markdown' });
    deleteMessageLater(bot, chatId, helpMsg.message_id);
  });

  // Also respond to /start with help
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;

    // Delete user's command message
    deleteMessageNow(bot, chatId, msg.message_id);

    const welcomeText = `
Willkommen beim *Games Price Bot*!

Ich helfe dir dabei, die besten Spielepreise zu finden und informiere dich automatisch über Preissenkungen.

Nutze /help um alle verfügbaren Befehle zu sehen.
    `.trim();

    const welcomeMsg = await bot.sendMessage(chatId, welcomeText, { parse_mode: 'Markdown' });
    deleteMessageLater(bot, chatId, welcomeMsg.message_id);
  });

  // Show chat ID for configuration
  bot.onText(/\/chatid/, async (msg) => {
    const chatId = msg.chat.id;
    const chatType = msg.chat.type;
    const chatTitle = msg.chat.title || 'Privater Chat';

    // Delete user's command message
    deleteMessageNow(bot, chatId, msg.message_id);

    const chatIdMsg = await bot.sendMessage(
      chatId,
      `*Chat-Info*\n\nID: \`${chatId}\`\nTyp: ${chatType}\nName: ${chatTitle}`,
      { parse_mode: 'Markdown' }
    );
    deleteMessageLater(bot, chatId, chatIdMsg.message_id);
  });
}
