import { getUserPositions } from '../services/userService';
import { fetchSinglePosition } from '../solana/meteora';

// Basic DB position interface
interface DbPosition {
  id: number;
  user_id: number;
  position_address: string;
  pool_address: string;
  token0_symbol: string;
  token1_symbol: string;
  token0_amount: string;
  token1_amount: string;
  token0_price_usd?: number;
  token1_price_usd?: number;
  total_value_usd?: number;
  total_value_usd_closed?: number;
  lower_bin_id: number;
  upper_bin_id: number;
  active_bin_id?: number;
  is_in_range: boolean;
  status: 'open' | 'closed' | 'error';
  transaction_signature: string;
  created_at: string;
  closed_at?: string;
  lp_type: 'manual' | 'copy';
  [key: string]: any; // Allow for additional fields
}

// Formatter-compatible interface
interface FormatterPosition {
  // Core identifying fields
  poolAddress: string;
  positionAddress: string;

  // Token information
  token0Symbol: string;
  token1Symbol: string;
  token0Decimals: number;
  token1Decimals: number;
  token0Mint: string;
  token1Mint: string;
  token0Amount: string;
  token1Amount: string;
  totalXAmount?: string;
  totalYAmount?: string;
  token0Price?: number;
  token1Price?: number;
  totalValueUsd?: number;

  lowerBinId: number;
  upperBinId: number;
  activeId?: number;
  isInRange: boolean;
  totalClaimedFeeX?: string;
  totalClaimedFeeY?: string;

  // Additional information for formatter display
  poolName?: string;

  // Original DB data for reference (not used by formatter)
  dbData?: DbPosition;
  onChainData?: any;

  // Allow for additional fields formatter might use
  [key: string]: any;
}

export async function retrieveUserPositions(
  userId: number,
  status: 'open' | 'closed' | 'error' | 'all' = 'open'
): Promise<(FormatterPosition | null)[]> {
  try {
    console.log(`Retrieving ${status} positions for user ${userId}`);

    // Step 1: Get positions from database
    const dbPositions = await getUserPositions(userId, status);
    if (!dbPositions || dbPositions.length === 0) {
      console.log(`No ${status} positions found for user ${userId}`);
      return [];
    }

    const positionResults: (FormatterPosition | null)[] = [];
    const BATCH_SIZE = 3;
    const batches = [];

    for (let i = 0; i < dbPositions.length; i += BATCH_SIZE) {
      batches.push(dbPositions.slice(i, i + BATCH_SIZE));
    }

    console.log(`Processing ${batches.length} batches of positions`);
    for (const [batchIndex, batch] of batches.entries()) {
      console.log(`Processing batch ${batchIndex + 1}/${batches.length}`);

      // Create an array of promises for parallel execution
      const positionPromises = batch.map(async dbPosition => {
        try {
          // Skip closed positions when updating on-chain data
          if (dbPosition.status === 'closed') {
            return null;
          }
          const onChainData = await fetchSinglePosition(
            dbPosition.position_address,
            dbPosition.pool_address
          );

          console.log(onChainData);

          if (onChainData && onChainData.position && onChainData.position.positionData) {
            console.log(`Found on-chain data for position ${dbPosition.position_address}`);
            const posData = onChainData.position.positionData;

            const formatterPosition: FormatterPosition = {
              poolAddress: dbPosition.pool_address,
              positionAddress: dbPosition.position_address,

              // Token info - prioritize on-chain data
              token0Symbol: dbPosition.token0_symbol,
              token1Symbol: dbPosition.token1_symbol,
              token0Decimals: dbPosition.token0_decimals,
              token1Decimals: dbPosition.token1_decimals,
              token0Mint: dbPosition.token0_mint,
              token1Mint: dbPosition.token1_mint,
              token0Amount: posData.totalXAmount,
              token1Amount: posData.totalYAmount,
              totalXAmount: posData.totalXAmount,
              totalYAmount: posData.totalYAmount,
              token0Price: dbPosition.token0_price_usd,
              token1Price: dbPosition.token1_price_usd,
              totalValueUsd: dbPosition.total_value_usd,

              // Bin info - from on-chain data
              lowerBinId: posData.lowerBinId,
              upperBinId: posData.upperBinId,
              activeId: onChainData.activeId,
              isInRange: onChainData.activeId
                ? onChainData.activeId >= posData.lowerBinId &&
                  onChainData.activeId <= posData.upperBinId
                : false,

              // Fee info - from on-chain data
              totalClaimedFeeX: posData.totalClaimedFeeXAmount?.toString() || '0',
              totalClaimedFeeY: posData.totalClaimedFeeYAmount?.toString() || '0',

              // Position metadata
              poolName: `${dbPosition.token0_symbol}/${dbPosition.token1_symbol}`,
              lpType: dbPosition.lp_type,

              // Keep original data for reference
              dbData: dbPosition,
              onChainData: onChainData.position,
            };

            return formatterPosition;
          } else {
            console.log(`No on-chain data found for position ${dbPosition.position_address}`);
            return null;
          }
        } catch (posError) {
          console.error(`Error enriching position ${dbPosition.position_address}:`, posError);
          return null;
        }
      });

      // Wait for all positions in this batch to be processed
      const batchResults = await Promise.all(positionPromises);
      positionResults.push(...batchResults);

      // Add a small delay between batches to avoid rate limiting
      if (batchIndex < batches.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    const foundCount = positionResults.filter(p => p !== null).length;
    console.log(
      `Successfully found on-chain data for ${foundCount}/${positionResults.length} positions`
    );
    return positionResults;
  } catch (error) {
    console.error('Error retrieving user positions:', error);
    throw new Error(
      `Failed to retrieve user positions: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export default {
  retrieveUserPositions,
};
