/**
 * Utility functions for fetching token prices from Jupiter
 */

import axios from 'axios';
import { CONFIG } from '../../configs/config';

interface TokenPrice {
  id: string;
  mintSymbol: string;
  vsToken: string;
  vsTokenSymbol: string;
  price: number;
}
interface TokenMetadata {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  logoURI: string;
  [key: string]: any;
}

interface TokenPrice {
  id: string;
  price: number; // API returns it as a string
}

interface JupiterPriceResponse {
  data: Record<string, TokenPrice>;
}


export async function fetchTokenPrices(tokenMints: string[]): Promise<
  Record<string, TokenMetadata & { price: number | null }>
> {
  if (!tokenMints?.length) return {};

  const JUPITER_API_KEY = CONFIG.JUPITER_API_KEY || '';
  const jupiterHeaders = {
    'Content-Type': 'application/json',
    'x-api-key': JUPITER_API_KEY,
  };

  try {
    // 1. Fetch prices in batch
    const tokenIds = encodeURIComponent(tokenMints.join(','));
    const priceResponse = await axios.get<JupiterPriceResponse>(
      `https://api.jup.ag/price/v2?ids=${tokenIds}`,
      {
        headers: jupiterHeaders
      }
    );

    const prices = priceResponse.data?.data || {};

    // 2. Fetch token metadata in parallel
    const metadataResponses = await Promise.all(
      tokenMints.map(async (mint) => {
        try {
          const metaRes = await axios.get<TokenMetadata>(
            `https://api.jup.ag/tokens/v1/token/${mint}`,
            { headers: jupiterHeaders }
          );
          return { mint, data: metaRes.data };
        } catch (err) {
          console.error(`Failed to fetch metadata for ${mint}:`, err);
          return { mint, data: null };
        }
      })
    );

    // 3. Combine price + metadata
    const combined: Record<string, TokenMetadata & { price: number | null }> = {};

    for (const { mint, data } of metadataResponses) {
      const priceStr = prices[mint]?.price;
      combined[mint] = {
        ...(data || { address: mint, name: '', symbol: '', decimals: 0, logoURI: '' }),
        price: priceStr ? parseFloat(priceStr.toString()) : null,
      };
    }

    return combined;
  } catch (error) {
    console.error('Error fetching token batch data:', error);
    return {};
  }
}

export async function fetchTokenPrice(tokenMint: string): Promise<number | undefined> {
  if (!tokenMint) {
    return undefined;
  }

  const prices = await fetchTokenPrices([tokenMint]);
  return prices[tokenMint].price;
}

export async function getSolPrice(): Promise<number | undefined> {
  // SOL token mint address
  const SOL_MINT = 'So11111111111111111111111111111111111111112';
  return fetchTokenPrice(SOL_MINT);
}

export default {
  fetchTokenPrices,
  fetchTokenPrice,
  getSolPrice,
};
