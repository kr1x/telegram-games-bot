import Database from 'better-sqlite3';
import path from 'path';
import { runMigrations } from './migrations';
import { escapeSqlLike } from '../utils';
import type { Game, GamePriceTracking, LastPrice, Price } from '../types';

const DB_PATH = path.join(process.env.DB_DIR || process.cwd(), 'games.db');

let db: Database.Database | null = null;

export function getDatabase(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
  }
  return db;
}

export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
  }
}

// Game operations (chat-specific)
export function addGame(
  chatId: string,
  name: string,
  itadId: string | null,
  cheapsharkId: string | null,
  addedBy: string | null,
  platform: string = 'pc'
): Game {
  const database = getDatabase();
  const stmt = database.prepare(`
    INSERT INTO games (chat_id, name, itad_id, cheapshark_id, platform, added_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(chatId, name, itadId, cheapsharkId, platform, addedBy);

  const game = getGameById(result.lastInsertRowid as number);
  if (!game) {
    throw new Error(`Failed to retrieve game after insert (id: ${result.lastInsertRowid})`);
  }
  return game;
}

export function getGameById(id: number): Game | null {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM games WHERE id = ?');
  return stmt.get(id) as Game | null;
}

export function getGameByItadId(chatId: string, itadId: string): Game | null {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM games WHERE chat_id = ? AND itad_id = ?');
  return stmt.get(chatId, itadId) as Game | null;
}

export function getGameByName(chatId: string, name: string): Game | null {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM games WHERE chat_id = ? AND LOWER(name) = LOWER(?)');
  return stmt.get(chatId, name) as Game | null;
}

export function getAllGames(): Game[] {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM games ORDER BY chat_id, name');
  return stmt.all() as Game[];
}

export function getGamesByChat(chatId: string): Game[] {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM games WHERE chat_id = ? ORDER BY name');
  return stmt.all(chatId) as Game[];
}

export function getDistinctChatIds(): string[] {
  const database = getDatabase();
  const stmt = database.prepare('SELECT DISTINCT chat_id FROM games');
  const rows = stmt.all() as { chat_id: string }[];
  return rows.map(row => row.chat_id);
}

export function removeGame(id: number): boolean {
  const database = getDatabase();
  const stmt = database.prepare('DELETE FROM games WHERE id = ?');
  const result = stmt.run(id);
  return result.changes > 0;
}

export function removeGameByName(chatId: string, name: string): boolean {
  const database = getDatabase();
  const stmt = database.prepare('DELETE FROM games WHERE chat_id = ? AND LOWER(name) = LOWER(?)');
  const result = stmt.run(chatId, name);
  return result.changes > 0;
}

export function searchGamesByName(chatId: string, searchTerm: string): Game[] {
  const database = getDatabase();
  const escapedTerm = escapeSqlLike(searchTerm);
  const stmt = database.prepare('SELECT * FROM games WHERE chat_id = ? AND LOWER(name) LIKE LOWER(?) ESCAPE \'\\\' ORDER BY name');
  return stmt.all(chatId, `%${escapedTerm}%`) as Game[];
}

// Price operations
export function addPrice(
  gameId: number,
  store: string,
  price: number,
  currency: string,
  url: string | null
): void {
  const database = getDatabase();
  const stmt = database.prepare(`
    INSERT INTO prices (game_id, store, price, currency, url)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(gameId, store, price, currency, url);
}

export function getLatestPrices(gameId: number): Price[] {
  const database = getDatabase();
  const stmt = database.prepare(`
    SELECT p.* FROM prices p
    INNER JOIN (
      SELECT store, MAX(checked_at) as max_checked_at
      FROM prices
      WHERE game_id = ?
      GROUP BY store
    ) latest ON p.store = latest.store AND p.checked_at = latest.max_checked_at
    WHERE p.game_id = ?
    ORDER BY p.price ASC
  `);
  return stmt.all(gameId, gameId) as Price[];
}

// Last price operations (for comparison)
export function getLastPrice(gameId: number, store: string): LastPrice | null {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM last_prices WHERE game_id = ? AND store = ?');
  return stmt.get(gameId, store) as LastPrice | null;
}

export function getAllLastPrices(gameId: number): LastPrice[] {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM last_prices WHERE game_id = ?');
  return stmt.all(gameId) as LastPrice[];
}

export function upsertLastPrice(gameId: number, store: string, price: number): void {
  const database = getDatabase();
  const stmt = database.prepare(`
    INSERT INTO last_prices (game_id, store, price)
    VALUES (?, ?, ?)
    ON CONFLICT(game_id, store) DO UPDATE SET price = excluded.price
  `);
  stmt.run(gameId, store, price);
}

export function deleteLastPrices(gameId: number): void {
  const database = getDatabase();
  const stmt = database.prepare('DELETE FROM last_prices WHERE game_id = ?');
  stmt.run(gameId);
}

// Game price tracking operations (for cheapest/Steam price notifications)
export function getGameTracking(gameId: number): GamePriceTracking | null {
  const database = getDatabase();
  const stmt = database.prepare('SELECT * FROM game_price_tracking WHERE game_id = ?');
  return stmt.get(gameId) as GamePriceTracking | null;
}

export function upsertGameTracking(
  gameId: number,
  cheapestPrice: number | null,
  cheapestStore: string | null,
  steamPrice: number | null
): void {
  const database = getDatabase();
  const stmt = database.prepare(`
    INSERT INTO game_price_tracking (game_id, cheapest_price, cheapest_store, steam_price)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(game_id) DO UPDATE SET
      cheapest_price = excluded.cheapest_price,
      cheapest_store = excluded.cheapest_store,
      steam_price = excluded.steam_price
  `);
  stmt.run(gameId, cheapestPrice, cheapestStore, steamPrice);
}

export function updateNotifiedPrices(
  gameId: number,
  cheapestPrice: number | null,
  steamPrice: number | null
): void {
  const database = getDatabase();
  const stmt = database.prepare(`
    UPDATE game_price_tracking
    SET notified_cheapest_price = ?, notified_steam_price = ?
    WHERE game_id = ?
  `);
  stmt.run(cheapestPrice, steamPrice, gameId);
}
