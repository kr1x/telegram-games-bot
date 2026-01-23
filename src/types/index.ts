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

export interface Config {
  telegramBotToken: string;
  itadClientId: string;
  itadClientSecret: string;
  checkIntervalHours: number;
  region: string;
  currency: string;
}
