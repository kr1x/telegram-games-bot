import axios, { AxiosInstance } from 'axios';
import type { CheapSharkGame, PriceInfo } from '../types';

const CHEAPSHARK_API_BASE = 'https://www.cheapshark.com/api/1.0';

interface CheapSharkStore {
  storeID: string;
  storeName: string;
  isActive: number;
  images: {
    banner: string;
    logo: string;
    icon: string;
  };
}

interface CheapSharkDealResponse {
  storeID: string;
  dealID: string;
  salePrice: string;
  normalPrice: string;
  savings: string;
}

interface CheapSharkGameDeals {
  info: {
    title: string;
    steamAppID: string | null;
    thumb: string;
  };
  cheapestPriceEver: {
    price: string;
    date: number;
  };
  deals: CheapSharkDealResponse[];
}

export class CheapSharkService {
  private client: AxiosInstance;
  private stores: Map<string, string> = new Map();
  private storesLoaded: boolean = false;

  constructor() {
    this.client = axios.create({
      baseURL: CHEAPSHARK_API_BASE,
      timeout: 10000,
    });
  }

  private async loadStores(): Promise<void> {
    if (this.storesLoaded) return;

    try {
      const response = await this.client.get<CheapSharkStore[]>('/stores');

      if (response.data && Array.isArray(response.data)) {
        for (const store of response.data) {
          if (store.isActive === 1) {
            this.stores.set(store.storeID, store.storeName);
          }
        }
      }
      this.storesLoaded = true;
    } catch (error) {
      console.error('CheapShark stores error:', error);
    }
  }

  private getStoreName(storeId: string): string {
    return this.stores.get(storeId) || `Store ${storeId}`;
  }

  async searchGames(query: string): Promise<CheapSharkGame[]> {
    try {
      const response = await this.client.get<CheapSharkGame[]>('/games', {
        params: {
          title: query,
          limit: 10,
        },
      });

      if (!response.data || !Array.isArray(response.data)) {
        return [];
      }

      return response.data;
    } catch (error) {
      console.error('CheapShark search error:', error);
      return [];
    }
  }

  async getPricesForGame(gameId: string): Promise<PriceInfo[]> {
    await this.loadStores();

    try {
      const response = await this.client.get<CheapSharkGameDeals>('/games', {
        params: {
          id: gameId,
        },
      });

      const prices: PriceInfo[] = [];

      if (response.data && response.data.deals) {
        for (const deal of response.data.deals) {
          const price = parseFloat(deal.salePrice);
          const savings = parseFloat(deal.savings);

          prices.push({
            store: this.getStoreName(deal.storeID),
            price: price,
            currency: 'USD', // CheapShark uses USD
            url: `https://www.cheapshark.com/redirect?dealID=${deal.dealID}`,
            cut: Math.round(savings),
          });
        }
      }

      // Sort by price ascending
      prices.sort((a, b) => a.price - b.price);

      return prices;
    } catch (error) {
      console.error('CheapShark prices error:', error);
      return [];
    }
  }

  async getDeals(storeID?: string, pageNumber: number = 0): Promise<PriceInfo[]> {
    await this.loadStores();

    try {
      const params: Record<string, string | number> = {
        pageNumber,
        pageSize: 20,
        onSale: 1,
      };

      if (storeID) {
        params.storeID = storeID;
      }

      const response = await this.client.get('/deals', { params });

      const prices: PriceInfo[] = [];

      if (response.data && Array.isArray(response.data)) {
        for (const deal of response.data) {
          prices.push({
            store: this.getStoreName(deal.storeID),
            price: parseFloat(deal.salePrice),
            currency: 'USD',
            url: `https://www.cheapshark.com/redirect?dealID=${deal.dealID}`,
            cut: Math.round(parseFloat(deal.savings)),
          });
        }
      }

      return prices;
    } catch (error) {
      console.error('CheapShark deals error:', error);
      return [];
    }
  }
}

let cheapSharkService: CheapSharkService | null = null;

export function getCheapSharkService(): CheapSharkService {
  if (!cheapSharkService) {
    cheapSharkService = new CheapSharkService();
  }
  return cheapSharkService;
}
