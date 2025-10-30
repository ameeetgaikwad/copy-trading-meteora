import axios from 'axios';
import { fetchTokenPrices } from '../utils/tokenUtils/tokenPrices';
// Define interfaces for better type safety
interface Pool {
  address: string;
  tokenA: {
    address: string;
    symbol: string;
    decimals: number;
  };
  tokenB: {
    address: string;
    symbol: string;
    decimals: number;
  };
  apy: number;
  apr: number;
  bin_step: number;
  base_fee_percentage: number;
  liquidity: number;
  volume24h?: number;
  fees24h?: number;
}

// Additional interface for API response data
interface MeteoraPairData {
  address: string;
  apy: number;
  apr: number;
  liquidity: string | number;
  trade_volume_24h: number;
  fees_24h: number;
  current_price?: number;
  bin_step: number;
  base_fee_percentage: number;
  mint_x: string;
  mint_y: string;
}

/**
 * Fetch Meteora pools for specified tokens
 * @param tokenA First token mint address
 * @param tokenB Second token mint address (typically SOL)
 * @param connection Solana connection
 * @returns Array of pools as returned by API (max 3)
 */
export async function getMeteoraPools(
  tokenA: string,
  tokenB: string = 'So11111111111111111111111111111111111111112' // Default to SOL
): Promise<Pool[]> {
  try {
    // Ensure tokens are in the correct order (for consistent comparison)
    const [token0, token1] = sortTokens(tokenA, tokenB);

    // Fetch pools from Meteora API
    const pools = await fetchPoolsFromAPI(token0, token1);

    // Get token info for displaying symbols
    const tokens = await fetchTokenPrices([token0, token1]);
    const token0Info = tokens[token0];
    const token1Info = tokens[token1];

    // Map the API data to our Pool interface
    const formattedPools: Pool[] = await Promise.all(
      pools.map(async pool => {
        const isTokenAFirst = pool.mint_x.toLowerCase() === token0.toLowerCase();

        return {
          address: pool.address,
          tokenA: isTokenAFirst
            ? {
                address: token0,
                symbol: token0Info.symbol,
                decimals: token0Info.decimals,
              }
            : {
                address: token1,
                symbol: token1Info.symbol,
                decimals: token1Info.decimals,
              },
          tokenB: isTokenAFirst
            ? {
                address: token1,
                symbol: token1Info.symbol,
                decimals: token1Info.decimals,
              }
            : {
                address: token0,
                symbol: token0Info.symbol,
                decimals: token0Info.decimals,
              },
          apy: pool.apy,
          apr: pool.apr,
          bin_step: pool.bin_step,
          base_fee_percentage: pool.base_fee_percentage,
          liquidity: parseFloat(pool.liquidity.toString()),
          volume24h: pool.trade_volume_24h,
          fees24h: pool.fees_24h,
        };
      })
    );

    // Take ONLY the top 3 pools without changing their order (they come sorted by volume from API)
    const topPools = formattedPools.slice(0, 3);

    return topPools;
  } catch (error) {
    console.error('Error fetching Meteora pools:', error);

    // Return empty array on error
    return [];
  }
}

/**
 * Sort token addresses to ensure consistent ordering
 * @param tokenA First token address
 * @param tokenB Second token address
 * @returns Ordered token addresses [token0, token1]
 */
function sortTokens(tokenA: string, tokenB: string): [string, string] {
  return tokenA.toLowerCase() < tokenB.toLowerCase() ? [tokenA, tokenB] : [tokenB, tokenA];
}

/**
 * Attempt to fetch pools from Meteora API
 * @param token0 First token address
 * @param token1 Second token address
 * @returns Array of pool objects with metrics
 */
async function fetchPoolsFromAPI(token0: string, token1: string): Promise<MeteoraPairData[]> {
  try {
    // Use the correct API endpoint format with pagination and token pairs
    const response = await axios.get(
      `https://dlmm-api.meteora.ag/pair/all_with_pagination?include_pool_token_pairs=${token0}-${token1}`
    );

    if (response.data && response.data.pairs && Array.isArray(response.data.pairs)) {
      // Get the first page of results
      const pools = response.data.pairs;

      return pools.map((pool: any) => ({
        address: pool.address,
        apy: pool.apy || 0,
        apr: pool.apr || 0,
        bin_step: pool.bin_step || 0,
        base_fee_percentage: pool.base_fee_percentage || 0,
        liquidity: parseFloat(pool.liquidity) || 0,
        trade_volume_24h: pool.trade_volume_24h || 0,
        fees_24h: pool.fees_24h || 0,
        current_price: pool.current_price || 0,
        mint_x: pool.mint_x,
        mint_y: pool.mint_y,
      }));
    }

    throw new Error('Invalid API response format');
  } catch (error) {
    console.warn('Failed to fetch from API:', error);
    return [];
  }
}

/**
 * Format pool information for display with selectable buttons
 * @param pools Array of pools to format
 * @param includeButtons Whether to include selection buttons (default true)
 * @returns Formatted text for display and keyboard markup
 */
export function formatPoolsForDisplay(
  pools: Pool[],
  includeButtons: boolean = true
): { text: string; keyboard?: any } {
  if (!pools || pools.length === 0) {
    return { text: 'No pools found for this token pair.' };
  }

  let message = '🏊‍♂️ *Available Meteora Pools*\n\n';

  pools.forEach((pool, index) => {
    message += `*${index + 1}. ${pool.tokenA.symbol}-${pool.tokenB.symbol} Pool*\n`;
    message += `APY: *${pool.apy.toFixed(2)}%*\n`;
    message += `Liquidity: $${formatNumber(pool.liquidity)}\n`;

    if (pool.volume24h) {
      message += `24h Volume: $${formatNumber(pool.volume24h)}\n`;
    }

    if (pool.fees24h) {
      message += `24h Fees: $${formatNumber(pool.fees24h)}\n`;
    }

    message += `Pool ID: \`${pool.address.slice(0, 8)}...\`\n\n`;
  });

  // Create buttons for pool selection if requested
  if (includeButtons) {
    const buttons = pools.map((pool, index) => [
      {
        text: `Select Pool ${index + 1}: ${pool.tokenA.symbol}-${pool.tokenB.symbol}`,
        callback_data: `select_pool_${pool.address}`,
      },
    ]);

    return {
      text: message,
      keyboard: buttons,
    };
  }

  return { text: message };
}

/**
 * Format a number for display
 * @param num Number to format
 * @returns Formatted string
 */
function formatNumber(num: number): string {
  if (num === 0) return '0';

  if (num >= 1_000_000) {
    return (num / 1_000_000).toFixed(2) + 'M';
  }

  if (num >= 1_000) {
    return (num / 1_000).toFixed(2) + 'K';
  }

  return num.toFixed(2);
}

/**
 * Get and format Meteora pools for a given token for display in the bot
 * @param tokenMint Token mint address to check
 * @param solMint SOL token mint address (default is wrapped SOL)
 * @param includeButtons Whether to include selection buttons (default true)
 * @returns Formatted message with top Meteora pools
 */
export async function displayMeteoraPools(
  tokenMint: string,
  solMint: string = 'So11111111111111111111111111111111111111112',
  includeButtons: boolean = true
): Promise<{ text: string; keyboard?: any }> {
  try {
    // Get the top 3 pools for this token pair
    const pools = await getMeteoraPools(tokenMint, solMint);

    // If no pools found, return a message
    if (!pools || pools.length === 0) {
      return { text: '🔴 No Meteora pools found for this token pair.' };
    }

    // Format the pools for display with buttons if requested
    return formatPoolsForDisplay(pools, includeButtons);
  } catch (error) {
    console.error('Error displaying Meteora pools:', error);
    return { text: '🔴 Error fetching Meteora pools. Please try again later.' };
  }
}

export default {
  getMeteoraPools,
  formatPoolsForDisplay,
  displayMeteoraPools,
};