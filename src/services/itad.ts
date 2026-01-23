import axios, { AxiosInstance } from 'axios';
import type { ITADSearchResult, ITADDeal, PriceInfo } from '../types';

const ITAD_API_BASE = 'https://api.isthereanydeal.com';

export class IsThereAnyDealService {
  private client: AxiosInstance;
  private apiKey: string;
  private region: string;
  private currency: string;

  constructor(apiKey: string, region: string = 'DE', currency: string = 'EUR') {
    this.apiKey = apiKey;
    this.region = region;
    this.currency = currency;
    this.client = axios.create({
      baseURL: ITAD_API_BASE,
      timeout: 10000,
    });
  }

  async searchGames(query: string): Promise<ITADSearchResult[]> {
    try {
      const response = await this.client.get('/games/search/v1', {
        params: {
          key: this.apiKey,
          title: query,
          results: 20,
        },
      });

      if (!response.data || !Array.isArray(response.data)) {
        return [];
      }

      return response.data.map((game: { id: string; title: string; slug: string }) => ({
        id: game.id,
        title: game.title,
        slug: game.slug,
      }));
    } catch (error) {
      console.error('ITAD search error:', error);
      return [];
    }
  }

  async getGameInfo(gameId: string): Promise<{ title: string } | null> {
    try {
      const response = await this.client.get('/games/info/v2', {
        params: {
          key: this.apiKey,
          id: gameId,
        },
      });

      if (!response.data) {
        return null;
      }

      return {
        title: response.data.title,
      };
    } catch (error) {
      console.error('ITAD game info error:', error);
      return null;
    }
  }

  async getPricesForGame(gameId: string): Promise<PriceInfo[]> {
    try {
      const response = await this.client.post(
        '/games/prices/v2',
        [gameId],
        {
          params: {
            key: this.apiKey,
            country: this.region,
            capacity: 20,
            nondeals: true,
          },
          headers: {
            'Content-Type': 'application/json',
          },
        }
      );

      const prices: PriceInfo[] = [];

      if (response.data && Array.isArray(response.data) && response.data.length > 0) {
        const gameData = response.data[0];

        if (gameData.deals && Array.isArray(gameData.deals)) {
          for (const deal of gameData.deals as ITADDeal[]) {
            prices.push({
              store: deal.shop.name,
              price: deal.price.amount,
              currency: deal.price.currency,
              url: deal.url,
              cut: deal.cut,
            });
          }
        }
      }

      prices.sort((a, b) => a.price - b.price);

      return prices;
    } catch (error) {
      console.error('ITAD prices for game error:', error);
      return [];
    }
  }

  async lookupGameId(title: string): Promise<string | null> {
    try {
      const response = await this.client.get('/games/lookup/v1', {
        params: {
          key: this.apiKey,
          title: title,
        },
      });

      if (response.data && response.data.game && response.data.game.id) {
        return response.data.game.id;
      }

      return null;
    } catch (error) {
      console.error('ITAD lookup error:', error);
      return null;
    }
  }
}

let itadService: IsThereAnyDealService | null = null;

export function getItadService(): IsThereAnyDealService {
  if (!itadService) {
    throw new Error('ITAD service not initialized. Call initItadService first.');
  }
  return itadService;
}

export function initItadService(
  apiKey: string,
  region: string = 'DE',
  currency: string = 'EUR'
): IsThereAnyDealService {
  itadService = new IsThereAnyDealService(apiKey, region, currency);
  return itadService;
}
