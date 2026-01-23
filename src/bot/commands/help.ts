import TelegramBot from 'node-telegram-bot-api';

export function registerHelpCommand(bot: TelegramBot): void {
  bot.onText(/\/help/, (msg) => {
    const chatId = msg.chat.id;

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

    bot.sendMessage(chatId, helpText, { parse_mode: 'Markdown' });
  });

  // Also respond to /start with help
  bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;

    const welcomeText = `
Willkommen beim *Games Price Bot*!

Ich helfe dir dabei, die besten Spielepreise zu finden und informiere dich automatisch über Preissenkungen.

Nutze /help um alle verfügbaren Befehle zu sehen.
    `.trim();

    bot.sendMessage(chatId, welcomeText, { parse_mode: 'Markdown' });
  });

  // Show chat ID for configuration
  bot.onText(/\/chatid/, (msg) => {
    const chatId = msg.chat.id;
    const chatType = msg.chat.type;
    const chatTitle = msg.chat.title || 'Privater Chat';

    bot.sendMessage(
      chatId,
      `*Chat-Info*\n\nID: \`${chatId}\`\nTyp: ${chatType}\nName: ${chatTitle}\n\nKopiere die ID in deine .env Datei als TELEGRAM\\_CHANNEL\\_ID`,
      { parse_mode: 'Markdown' }
    );
  });
}
