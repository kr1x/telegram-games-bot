export interface Game {
  id: number;
  chat_id: string;
  name: string;
  itad_id: string | null;
  cheapshark_id: string | null;
  platform: string;
  added_by: string | null;
  added_at: string;
}

export interface Price {
  id: number;
  game_id: number;
  store: string;
  price: number;
  currency: string;
  url: string | null;
  checked_at: string;
}

export interface LastPrice {
  game_id: number;
  store: string;
  price: number;
}

export interface PriceInfo {
  store: string;
  price: number;
  currency: string;
  url: string;
  cut?: number;
}

export interface PriceDrop {
  game: Game;
  store: string;
  oldPrice: number;
  newPrice: number;
  currency: string;
  url: string;
  percentOff: number;
}

export interface GamePriceTracking {
  game_id: number;
  cheapest_price: number | null;
  cheapest_store: string | null;
  steam_price: number | null;
  notified_cheapest_price: number | null;
  notified_steam_price: number | null;
}

export interface PriceChange {
  game: Game;
  type: 'cheapest' | 'steam';
  oldPrice: number | null;
  newPrice: number;
  oldStore?: string;
  newStore: string;
  currency: string;
  url: string;
}

export interface GamePriceChangeResult {
  changes: PriceChange[];
  currentCheapest: PriceInfo | null;
  currentSteam: PriceInfo | null;
}

export interface ITADSearchResult {
  id: string;
  title: string;
  slug: string;
}

export interface ITADPriceResult {
  id: string;
  deals: ITADDeal[];
}

export interface ITADDeal {
  shop: {
    id: string;
    name: string;
  };
  price: {
    amount: number;
    amountInt: number;
    currency: string;
  };
  regular: {
    amount: number;
    amountInt: number;
    currency: string;
  };
  cut: number;
  url: string;
}

export interface CheapSharkGame {
  gameID: string;
  steamAppID: string | null;
  cheapest: string;
  cheapestDealID: string;
  external: string;
  internalName: string;
  thumb: string;
}

export interface CheapSharkDeal {
  storeID: string;
  dealID: string;
  price: string;
  retailPrice: string;
  savings: string;
}

// Config interface is defined locally in src/index.ts as it's only used there
