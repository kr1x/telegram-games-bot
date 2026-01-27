import Database from 'better-sqlite3';

export function runMigrations(db: Database.Database): void {
  // Create games table with chat_id for per-chat wishlists
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id TEXT NOT NULL,
      name TEXT NOT NULL,
      itad_id TEXT,
      cheapshark_id TEXT,
      platform TEXT DEFAULT 'pc',
      added_by TEXT,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(chat_id, itad_id)
    )
  `);

  // Create prices table (history)
  db.exec(`
    CREATE TABLE IF NOT EXISTS prices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL,
      store TEXT NOT NULL,
      price REAL NOT NULL,
      currency TEXT DEFAULT 'EUR',
      url TEXT,
      checked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    )
  `);

  // Create last_prices table (for comparison)
  db.exec(`
    CREATE TABLE IF NOT EXISTS last_prices (
      game_id INTEGER NOT NULL,
      store TEXT NOT NULL,
      price REAL NOT NULL,
      PRIMARY KEY (game_id, store),
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    )
  `);

  // Create indexes for better query performance
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_games_chat_id ON games(chat_id);
    CREATE INDEX IF NOT EXISTS idx_games_itad_id ON games(itad_id);
    CREATE INDEX IF NOT EXISTS idx_games_name ON games(name);
    CREATE INDEX IF NOT EXISTS idx_prices_game_id ON prices(game_id);
    CREATE INDEX IF NOT EXISTS idx_prices_checked_at ON prices(checked_at);
  `);

  // Create game_price_tracking table for tracking cheapest and Steam prices
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_price_tracking (
      game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
      cheapest_price REAL,
      cheapest_store TEXT,
      steam_price REAL
    )
  `);

  // Add notified price columns (tracks the price at which the user was last notified)
  const trackingColumns = db.prepare(
    `SELECT name FROM pragma_table_info('game_price_tracking') WHERE name = 'notified_cheapest_price'`
  ).get();
  if (!trackingColumns) {
    db.exec(`ALTER TABLE game_price_tracking ADD COLUMN notified_cheapest_price REAL`);
    db.exec(`ALTER TABLE game_price_tracking ADD COLUMN notified_steam_price REAL`);
  }

  console.log('Database migrations completed successfully');
}
