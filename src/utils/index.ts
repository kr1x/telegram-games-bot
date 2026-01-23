/**
 * Shared utility functions
 */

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
