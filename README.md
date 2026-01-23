# Telegram Games Price Bot

Ein Telegram Bot, der Spielepreise überwacht und bei Preissenkungen benachrichtigt.

## Features

- Spielepreise von 40+ Stores über IsThereAnyDeal
- Automatische stündliche Preisüberwachung
- Benachrichtigungen bei Preissenkungen
- Wunschlisten-Verwaltung per Telegram

## Bot Commands

| Command | Beschreibung |
|---------|--------------|
| `/add_game <spielname>` | Fügt ein Spiel zur Wunschliste hinzu |
| `/remove_game <spielname>` | Entfernt ein Spiel von der Liste |
| `/list_games` | Zeigt alle Spiele auf der Wunschliste |
| `/game_prices <spielname>` | Zeigt aktuelle Preise für ein Spiel |
| `/help` | Zeigt verfügbare Commands |

## Voraussetzungen

- Node.js 18+
- Telegram Bot Token (von @BotFather)
- IsThereAnyDeal API Key

## Installation

1. Repository klonen:
```bash
git clone <repo-url>
cd telegram-games-bot
```

2. Dependencies installieren:
```bash
npm install
```

3. Konfiguration erstellen:
```bash
cp .env.example .env
```

4. `.env` Datei anpassen:
```env
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_CHANNEL_ID=@your_channel_or_chat_id
ITAD_API_KEY=your_itad_api_key_here
CHECK_INTERVAL_HOURS=1
REGION=DE
CURRENCY=EUR
```

## API Keys erhalten

### Telegram Bot Token
1. Telegram öffnen und @BotFather kontaktieren
2. `/newbot` senden und den Anweisungen folgen
3. Bot Token kopieren

### IsThereAnyDeal API Key
1. https://isthereanydeal.com/dev/ besuchen
2. Anmelden und API Key beantragen
3. Key kopieren

### Channel/Chat ID
- Für Channels: `@dein_channel_name`
- Für private Chats: Die numerische Chat-ID (kann via @userinfobot ermittelt werden)

## Starten

### Entwicklung
```bash
npm run dev
```

### Produktion
```bash
npm run build
npm start
```

## Raspberry Pi Deployment

### Mit PM2 (empfohlen)

1. PM2 installieren:
```bash
npm install -g pm2
```

2. Bot starten:
```bash
pm2 start dist/index.js --name "games-bot"
```

3. Autostart einrichten:
```bash
pm2 startup
pm2 save
```

4. Logs ansehen:
```bash
pm2 logs games-bot
```

### Mit systemd

1. Service-Datei erstellen:
```bash
sudo nano /etc/systemd/system/games-bot.service
```

2. Inhalt einfügen:
```ini
[Unit]
Description=Telegram Games Price Bot
After=network.target

[Service]
Type=simple
User=pi
WorkingDirectory=/home/pi/telegram-games-bot
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
RestartSec=10

[Install]
WantedBy=multi-user.target
```

3. Service aktivieren:
```bash
sudo systemctl enable games-bot
sudo systemctl start games-bot
```

## Projektstruktur

```
telegram-games-bot/
├── src/
│   ├── index.ts              # Entry point
│   ├── bot/
│   │   ├── bot.ts            # Telegram Bot Setup
│   │   └── commands/
│   │       ├── addGame.ts    # /add_game Command
│   │       ├── removeGame.ts # /remove_game Command
│   │       ├── listGames.ts  # /list_games Command
│   │       ├── gamePrices.ts # /game_prices Command
│   │       └── help.ts       # /help Command
│   ├── services/
│   │   ├── priceChecker.ts   # Stündlicher Price Check
│   │   ├── itad.ts           # IsThereAnyDeal API
│   │   └── cheapshark.ts     # CheapShark API (Fallback)
│   ├── db/
│   │   ├── database.ts       # SQLite Setup
│   │   └── migrations.ts     # Schema
│   └── types/
│       └── index.ts          # TypeScript Types
├── package.json
├── tsconfig.json
├── .env.example
└── .gitignore
```

## Datenbank

Die SQLite-Datenbank (`games.db`) wird automatisch erstellt und enthält:

- `games` - Wunschliste mit Spielen
- `prices` - Preishistorie
- `last_prices` - Letzte bekannte Preise für Vergleiche

## Benachrichtigungs-Format

```
🎮 Preissenkung: Elden Ring

💰 Steam: 59,99€ → 39,99€ (-33%)
💰 Humble: 44,99€ → 29,99€ (-33%)

🔗 Zum besten Deal: [Link]
```

## Troubleshooting

### Bot antwortet nicht
- Prüfe ob der Bot-Token korrekt ist
- Stelle sicher, dass der Bot in deinem Chat/Channel ist
- Für Channels: Bot muss Admin sein

### Keine Preise gefunden
- Prüfe den ITAD API Key
- Manche Spiele haben keine aktuellen Angebote

### Datenbank-Fehler
- `games.db` löschen und Bot neu starten
- Schema wird automatisch neu erstellt

## Lizenz

MIT
