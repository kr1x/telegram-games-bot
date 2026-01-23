/**
 * Shared utility functions
 */

import TelegramBot from 'node-telegram-bot-api';
import type { PriceInfo } from '../types';

/** Default delay before deleting final messages (1 minute) */
export const AUTO_DELETE_DELAY_MS = 60 * 1000;

/** Steam store name variations to match */
const STEAM_STORE_NAMES = ['steam', 'Steam'];

/**
 * Extract Steam price from a list of prices
 */
export function getSteamPrice(prices: PriceInfo[]): PriceInfo | null {
  return prices.find(p => STEAM_STORE_NAMES.includes(p.store)) || null;
}

/**
 * Get the cheapest price (first in sorted array)
 */
export function getCheapestPrice(prices: PriceInfo[]): PriceInfo | null {
  return prices.length > 0 ? prices[0] : null;
}

/**
 * Format price comparison between cheapest and Steam
 */
export function formatPriceComparison(
  cheapest: PriceInfo | null,
  steam: PriceInfo | null,
  currency: string = 'EUR'
): string {
  if (!cheapest && !steam) {
    return '❓ Keine Preise verfügbar';
  }

  const lines: string[] = [];

  if (cheapest) {
    const priceStr = formatPrice(cheapest.price, cheapest.currency);
    const cutStr = cheapest.cut && cheapest.cut > 0 ? ` (-${cheapest.cut}%)` : '';
    lines.push(`💰 *Günstigster:* ${priceStr}${cutStr} @ ${escapeMarkdown(cheapest.store)}`);
  }

  if (steam) {
    const priceStr = formatPrice(steam.price, steam.currency);
    const cutStr = steam.cut && steam.cut > 0 ? ` (-${steam.cut}%)` : '';

    // Show price difference if both exist and Steam is more expensive
    if (cheapest && steam.store !== cheapest.store) {
      const diff = steam.price - cheapest.price;
      const diffStr = diff > 0 ? ` (+${formatPrice(diff, currency)})` : '';
      lines.push(`🎮 *Steam:* ${priceStr}${cutStr}${diffStr}`);
    } else if (!cheapest || steam.store === cheapest.store) {
      lines.push(`🎮 *Steam:* ${priceStr}${cutStr} ⭐`);
    }
  } else if (cheapest) {
    lines.push(`🎮 *Steam:* nicht verfügbar`);
  }

  return lines.join('\n');
}

/**
 * Delete a message after a delay
 */
export function deleteMessageLater(
  bot: TelegramBot,
  chatId: number,
  messageId: number,
  delayMs: number = AUTO_DELETE_DELAY_MS
): void {
  setTimeout(async () => {
    try {
      await bot.deleteMessage(chatId, messageId);
    } catch {
      // Message might already be deleted or bot lacks permission - ignore
    }
  }, delayMs);
}

/**
 * Delete a message immediately
 */
export async function deleteMessageNow(
  bot: TelegramBot,
  chatId: number,
  messageId: number
): Promise<void> {
  try {
    await bot.deleteMessage(chatId, messageId);
  } catch {
    // Message might already be deleted or bot lacks permission - ignore
  }
}

/**
 * Format a price with currency symbol
 */
export function formatPrice(price: number, currency: string): string {
  if (currency === 'EUR') {
    return `${price.toFixed(2)}€`;
  } else if (currency === 'USD') {
    return `$${price.toFixed(2)}`;
  }
  return `${price.toFixed(2)} ${currency}`;
}

/**
 * Escape special characters for Telegram Markdown
 */
export function escapeMarkdown(text: string): string {
  return text.replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
}

/**
 * Sleep for a specified number of milliseconds
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Split a message into chunks that fit Telegram's 4096 character limit
 */
export function splitMessage(message: string, maxLength: number = 4000): string[] {
  if (message.length <= maxLength) {
    return [message];
  }

  const chunks: string[] = [];
  const lines = message.split('\n');
  let currentChunk = '';

  for (const line of lines) {
    if (currentChunk.length + line.length + 1 > maxLength) {
      if (currentChunk) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = line;
    } else {
      currentChunk += (currentChunk ? '\n' : '') + line;
    }
  }

  if (currentChunk) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

/**
 * A Map with automatic expiration of entries
 */
export class ExpiringMap<K, V> {
  private map = new Map<K, { value: V; expiresAt: number }>();
  private defaultTtlMs: number;

  constructor(defaultTtlMs: number = 5 * 60 * 1000) { // 5 minutes default
    this.defaultTtlMs = defaultTtlMs;
  }

  set(key: K, value: V, ttlMs?: number): void {
    const expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs);
    this.map.set(key, { value, expiresAt });
    this.cleanup();
  }

  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;

    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }

    return entry.value;
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.map) {
      if (now > entry.expiresAt) {
        this.map.delete(key);
      }
    }
  }

  clear(): void {
    this.map.clear();
  }
}

/**
 * Escape SQL LIKE wildcards
 */
export function escapeSqlLike(str: string): string {
  return str.replace(/[%_\\]/g, '\\$&');
}

/**
 * Input validation result
 */
export interface ValidationResult {
  valid: boolean;
  sanitized: string;
  error?: string;
}

/**
 * Validate and sanitize a game name input
 * - Trims whitespace
 * - Validates length (1-200 characters)
 * - Removes control characters
 * - Ensures no null bytes or other dangerous characters
 */
export function validateGameName(input: string | undefined): ValidationResult {
  if (!input) {
    return { valid: false, sanitized: '', error: 'Spielname darf nicht leer sein.' };
  }

  // Remove control characters and null bytes
  let sanitized = input.replace(/[\x00-\x1F\x7F]/g, '').trim();

  // Check for empty after sanitization
  if (sanitized.length === 0) {
    return { valid: false, sanitized: '', error: 'Spielname darf nicht leer sein.' };
  }

  // Check minimum length
  if (sanitized.length < 1) {
    return { valid: false, sanitized: '', error: 'Spielname muss mindestens 1 Zeichen haben.' };
  }

  // Check maximum length (reasonable limit for game names)
  if (sanitized.length > 200) {
    return { valid: false, sanitized: '', error: 'Spielname darf maximal 200 Zeichen haben.' };
  }

  return { valid: true, sanitized };
}
