/**
 * Meteora Remove Liquidity Implementation
 *
 * This file provides functionality to remove liquidity from Meteora DLMM pools
 * based on decoded transaction data.
 */

import { Connection, PublicKey } from '@solana/web3.js';
import DLMM from '@meteora-ag/dlmm';
import { BN } from '@coral-xyz/anchor';
import { sendTransactionCentral } from '../solana/transaction';
import { connection, getHeliusConnection, getQuickNodeConnection } from '../solana/connection';

import {
  getOpenPositionsByPairAndTelegram,
  getPositionByAddress,
  updatePositionStatus,
} from '../services/userService';
import { getTokenReceivedForMint } from '../utils/tokenUtils/getTokenBalanceJupSwap';
import { fetchTokenPrices } from '../utils/tokenUtils/tokenPrices';

// SOL token address constant
// Interface for remove liquidity parameters
export interface RemoveLiquidityParams {
  pairAddress: string;
  userWallet: PublicKey;
  positionAddress: string;
  percentageToRemove?: number; // 1-100
  fromBinId?: number;
  toBinId?: number;
  shouldClaimAndClose?: boolean;
  autoSwapToSol?: boolean; // New parameter to control auto-swapping to SOL
  broadcastCallback?: (signature: string) => Promise<void>; // Callback for when transaction is broadcasted
}

/**
 * Gets all positions for a user in a specific pool
 *
 * @param connection Solana connection
 * @param pairAddress Meteora pair address
 * @param userWallet User wallet
 * @returns Array of position addresses
 */
export async function getUserPositions(
  connection: Connection,
  pairAddress: string,
  userWallet: PublicKey
): Promise<{ publicKey: string; binIds: number[] }[]> {
  try {
    const pairPubkey = new PublicKey(pairAddress);

    // Meteora DLMM program (main-net)
    const DLMM_PROGRAM_ID = new PublicKey('LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo');

    // -------- Fixed offsets (after 8-byte discriminator) ----------
    const PAIR_OFFSET = 8; // lbPair
    const OWNER_OFFSET = 40; // owner
    const LOWER_BIN_OFFSET = 7912;

    const accounts = await connection.getProgramAccounts(DLMM_PROGRAM_ID, {
      commitment: 'processed', // fastest; use 'confirmed' if needed
      filters: [
        { memcmp: { offset: PAIR_OFFSET, bytes: pairPubkey.toBase58() } },
        { memcmp: { offset: OWNER_OFFSET, bytes: userWallet.toBase58() } },
      ],
      dataSlice: { offset: LOWER_BIN_OFFSET, length: 8 }, // lower+upper bin IDs
    });

    return accounts.map(({ pubkey, account }) => {
      const data = account.data; // exactly 8 bytes

      const lower = data.readInt32LE(0); // i32
      const upper = data.readInt32LE(4); // i32
      const len = upper - lower + 1;

      const binIds = Array.from({ length: len }, (_, i) => lower + i);

      return { publicKey: pubkey.toBase58(), binIds };
    });
  } catch (error) {
    console.error('Error getting user positions:', error);
    return [];
  }
}

/**
 * Remove liquidity from a Meteora position
 *
 * @param connection Solana connection
 * @param params Remove liquidity parameters
 * @returns Transaction signature or null if failed
 */
export async function removeLiquidity(params: RemoveLiquidityParams): Promise<string | null> {
  try {
    const quicknodeConnection = getQuickNodeConnection();
    const pairPublicKey = new PublicKey(params.pairAddress);
    const dlmmPool = await DLMM.create(quicknodeConnection, pairPublicKey);

    // // Get all user positions for this pair
    // const { userPositions } = await dlmmPool.getPositionsByUserAndLbPair(params.userWallet);
    // userPositions.forEach((pos, index) => {
    //   console.log(`Position ${index + 1}: ${pos.publicKey.toBase58()}`);
    // });

    // // Check if position address equals pair address (common error)
    // if (params.positionAddress === params.pairAddress) {
    //   console.warn(
    //     'Position address cannot be the same as pair address, will try to use available positions instead'
    //   );
    // }

    // // Try to find the position by the provided address
    // let position = userPositions.find(pos => pos.publicKey.toBase58() === params.positionAddress);

    // // If position not found but we have positions, use the first one as fallback
    // if (!position && userPositions.length > 0) {
    //   console.warn(
    //     `Position ${params.positionAddress} not found, using first available position as fallback`
    //   );
    //   position = userPositions[0];
    //   console.log(`Using fallback position: ${position.publicKey.toBase58()}`);
    // }

    // if (!position) {
    //   throw new Error(
    //     `Position not found. Available positions: ${userPositions.length}. Make sure you own this position.`
    //   );
    // }

    // // Get bin range from position
    // const binData = position.positionData.positionBinData;

    // if (binData.length === 0) {
    //   throw new Error('Position has no active bins');
    // }

    // // Sort bin IDs
    // const binIds = binData.map(bin => bin.binId).sort((a, b) => a - b);
    const fromBinId = params.fromBinId || 0;
    const toBinId = params.toBinId || 0;

    const percentageToRemove = params.percentageToRemove ?? 100;
    const bpsToRemove = new BN(Math.floor(percentageToRemove * 100));

    let txSignature: string = '';
    const removeLiquidityTx = await dlmmPool.removeLiquidity({
      position: new PublicKey(params.positionAddress),
      user: params.userWallet,
      fromBinId,
      toBinId,
      bps: bpsToRemove,
      shouldClaimAndClose: params.shouldClaimAndClose ?? false,
    });

    // Handle both single transaction and array of transactions
    if (Array.isArray(removeLiquidityTx)) {
      // Handle multiple transactions with retry logic
      for (const tx of removeLiquidityTx) {
        const { signature } = await sendTransactionCentral(
          tx,
          params.userWallet,
          params.broadcastCallback
        );
        if (signature) {
          txSignature = signature;
        }
      }
    } else {
      const { signature } = await sendTransactionCentral(
        removeLiquidityTx,
        params.userWallet,
        params.broadcastCallback
      );
      if (signature) {
        txSignature = signature;
      }
    }

    return txSignature || null;
  } catch (error) {
    console.error('Error removing liquidity:', error);
    return null;
  }
}

/**
 * Claim swap fees from positions
 *
 * @param connection Solana connection
 * @param pairAddress Meteora pair address
 * @param userWallet User wallet
 * @param positionAddresses Optional specific position addresses (otherwise claims from all)
 * @returns Transaction signature or null if failed
 */
export async function claimSwapFees(
  connection: Connection,
  pairAddress: string,
  userWallet: PublicKey,
  positionAddresses?: string[]
): Promise<string | null> {
  try {
    // Initialize DLMM instance
    const pairPublicKey = new PublicKey(pairAddress);
    const dlmmPool = await DLMM.create(connection, pairPublicKey);

    // Get user positions
    const { userPositions } = await dlmmPool.getPositionsByUserAndLbPair(userWallet);

    if (userPositions.length === 0) {
      return null;
    }

    // Filter positions if specific ones requested
    const positionsToUse = positionAddresses
      ? userPositions.filter(pos => positionAddresses.includes(pos.publicKey.toBase58()))
      : userPositions;

    if (positionsToUse.length === 0) {
      return null;
    }

    // Claim swap fees
    const claimFeeTx = await dlmmPool.claimAllSwapFee({
      owner: userWallet,
      positions: positionsToUse,
    });

    // Check if we got a transaction or array of transactions
    if (!claimFeeTx) {
      return null;
    }

    // Handle single transaction
    const tx = Array.isArray(claimFeeTx) ? claimFeeTx[0] : claimFeeTx;

    // Send and confirm transaction

    const { signature: txSignature } = await sendTransactionCentral(
      tx,
      userWallet,
      undefined // broadcastCallback is undefined since this is not a user-facing transaction
    );

    return txSignature;
  } catch (error) {
    console.error('Error claiming swap fees:', error);
    return null;
  }
}

/**
 * Close a position (must have no liquidity)
 * If position has liquidity, will attempt to remove it first.
 * With autoSwapToSol=true, will automatically swap all received tokens to SOL.
 *
 * @param connection Solana connection
 * @param pairAddress Meteora pair address
 * @param positionAddress Position address to close
 * @param userWallet User wallet
 * @param autoSwapToSol Whether to automatically swap received tokens to SOL
 * @param lpType The type of position ('manual' or 'copy')
 * @param broadcastCallback Optional callback that gets called when transaction is broadcasted
 * @returns Transaction signature or null if failed
 */
export async function closePosition(
  pairAddress: string,
  positionAddress: string,
  userWallet: PublicKey,
  broadcastCallback?: (signature: string) => Promise<void>
): Promise<{
  txSignature: string;
  tokenX: string;
  tokenY: string;
  tokenXDecimal: number;
  tokenYDecimal: number;
} | null> {
  // Get database position (non-blocking)
  let dbPosition = null;
  try {
    dbPosition = await getPositionByAddress(positionAddress);
  } catch (dbError) {
    console.warn('Error looking up position in database:', dbError);
  }

  try {
    const heliusConnection = getHeliusConnection();
    const dlmmPool = await DLMM.create(heliusConnection, new PublicKey(pairAddress));
    const PositionData = await dlmmPool.getPosition(new PublicKey(positionAddress));

    // Get pool token info
    const tokenX = dlmmPool.tokenX.publicKey.toString();
    const tokenY = dlmmPool.tokenY.publicKey.toString();
    const tokenYDecimal = dlmmPool.tokenY.mint.decimals;
    const tokenXDecimal = dlmmPool.tokenX.mint.decimals;

    // Validate position has bin data
    const binData = PositionData.positionData.positionBinData;
    if (binData.length === 0) {
      throw new Error('Position has no bin data');
    }

    // Extract bin range
    const binIds = binData.map(bin => bin.binId);
    const fromBinId = Math.min(...binIds);
    const toBinId = Math.max(...binIds);

    // Create remove liquidity transaction
    const removeLiquidityTx = await dlmmPool.removeLiquidity({
      position: new PublicKey(positionAddress),
      user: userWallet,
      fromBinId,
      toBinId,
      bps: new BN(10000), // 100%
      shouldClaimAndClose: true,
    });

    // Send transaction(s)
    const txSignature = await sendTransactions(removeLiquidityTx, userWallet, broadcastCallback);
    if (!txSignature) {
      return null;
    }

    // Update database position
    await updatePositionInDatabase(txSignature, userWallet, tokenX, tokenY, dbPosition);

    return { txSignature, tokenX, tokenY, tokenXDecimal, tokenYDecimal };
  } catch (error) {
    console.error('Error closing position:', error);
    return null;
  }
}

// Helper function to send transactions
async function sendTransactions(
  removeLiquidityTx: any,
  userWallet: PublicKey,
  broadcastCallback?: (signature: string) => Promise<void>
): Promise<string | null> {
  let txSignature = '';
  
  try {
    const transactions = Array.isArray(removeLiquidityTx) ? removeLiquidityTx : [removeLiquidityTx];
    
    for (const tx of transactions) {
      const { signature } = await sendTransactionCentral(tx, userWallet, broadcastCallback);
      if (signature) {
        txSignature = signature;
      }
    }
  } catch (error) {
    console.error('Error sending transactions:', error);
  }

  return txSignature || null;
}

// Helper function to update position in database
async function updatePositionInDatabase(
  txSignature: string,
  userWallet: PublicKey,
  tokenX: string,
  tokenY: string,
  dbPosition: any
): Promise<void> {
  if (!dbPosition) return;

  try {
    const [getTokenBalances, getTokenBalances2] = await Promise.all([
      getTokenReceivedForMint(connection, txSignature, userWallet, tokenX),
      getTokenReceivedForMint(connection, txSignature, userWallet, tokenY)
    ]);

    const tokenPrices = await fetchTokenPrices([tokenX, tokenY]);
    const token0Price = tokenPrices[tokenX].price || 0;
    const token1Price = tokenPrices[tokenY].price || 0;
    
    const standardFee = 0.05704;
    const token0Amount = getTokenBalances;
    const token1Amount = getTokenBalances2 - standardFee;
    const totalValueUsd = token0Amount * token0Price + token1Amount * token1Price;
    const profitInUsd = totalValueUsd - (dbPosition?.total_value_usd || 0);

    await updatePositionStatus(dbPosition.id, 'closed', {
      closed_at: new Date().toISOString(),
      total_value_usd_closed: totalValueUsd,
      profit_usd: profitInUsd ?? 0,
      transaction_signature: txSignature,
    });

    // Generate PnL card for the closed position
    try {
      const { queuePnlCard } = require('../utils/tasks/queueTasks');
      
      // Get user's Telegram ID from database
      const { getSupabaseClient } = require('../db/supabaseClient');
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase
        .from('users')
        .select('telegram_id')
        .eq('id', dbPosition.user_id)
        .single();
      
      if (userData?.telegram_id) {
        await queuePnlCard({
          chatId: parseInt(userData.telegram_id),
          userId: dbPosition.user_id,
          positionAddress: dbPosition.position_address,
        });
        console.log(`PnL card queued for position ${dbPosition.position_address} to chat ${userData.telegram_id}`);
      } else {
        console.warn(`No Telegram ID found for user ${dbPosition.user_id}, skipping PnL card`);
      }
    } catch (error) {
      console.error('Error queueing PnL card:', error);
    }
  } catch (balanceError) {
    console.error('Error fetching token balances or updating position:', balanceError);
    
    // Fallback: update position as closed without exact balances
    await updatePositionStatus(dbPosition.id, 'closed', {
      closed_at: new Date().toISOString(),
      transaction_signature: txSignature,
    });
  }
}

/**
 * Main function to remove liquidity based on decoded transaction data
 *
 * @param connection Solana connection
 * @param decodedTx Decoded transaction data
 * @param userWallet User wallet
 * @param userId User ID
 * @param broadcastCallback Optional callback that gets called when transaction is broadcasted
 * @returns Transaction signature or null if failed
 */
export async function removeLiquidityFromDecodedTx(
  connection: Connection,
  decodedTx: any,
  userWallet: PublicKey,
  userId: string,
  broadcastCallback?: (signature: string) => Promise<void>
): Promise<string | null> {
  try {
    const pairAddress = decodedTx.pairAddress || decodedTx.liquidityPoolAddress;
    if (!pairAddress) {
      throw new Error('Pair address not found in decoded transaction');
    }

    // Find position to remove liquidity from
    const positionInfo = await findPositionToRemove(connection, decodedTx, userWallet, userId, pairAddress);
    if (!positionInfo) {
      console.error('No position address found, cannot proceed with liquidity removal');
      return null;
    }

    // Execute liquidity removal
    const txSignature = await executeRemoveLiquidity(positionInfo, broadcastCallback);
    if (!txSignature) {
      return null;
    }

    // Update database positions
    await updateDatabasePositions(connection, txSignature, decodedTx, positionInfo);

    return txSignature;
  } catch (error) {
    console.error('Error removing liquidity from decoded transaction:', error);
    return null;
  }
}

// Helper function to find the position to remove liquidity from
async function findPositionToRemove(
  connection: Connection,
  decodedTx: any,
  userWallet: PublicKey,
  userId: string,
  pairAddress: string
) {
  const dbPositions = await getOpenPositionsByPairAndTelegram(pairAddress, userId);
  const fromBinIdDecoded = decodedTx.fromBinId;
  const toBinIdDecoded = decodedTx.toBinId;

  // Try to find position by source position address
  if (decodedTx.sourcePositionAddress) {
    const matchedPosition = dbPositions.find((pos: any) => 
      pos.source_position_address === decodedTx.sourcePositionAddress
    );
    if (matchedPosition) {
      return {
        positionAddress: matchedPosition.position_address,
        fromBinId: matchedPosition.lower_bin_id,
        toBinId: matchedPosition.upper_bin_id,
        dbPositions,
        percentageToRemove: decodedTx.bpsToRemove / 100 || 100,
        pairAddress,
        userWallet
      };
    }
  }

  // Try to find position by bin range matching
  if (dbPositions.length > 0 && fromBinIdDecoded && toBinIdDecoded) {
    const matchedDbPosition = findClosestPositionByBinRange(
      dbPositions,
      fromBinIdDecoded,
      toBinIdDecoded
    );
    if (matchedDbPosition) {
      return {
        positionAddress: matchedDbPosition.position_address,
        fromBinId: matchedDbPosition.lower_bin_id,
        toBinId: matchedDbPosition.upper_bin_id,
        dbPositions,
        percentageToRemove: decodedTx.bpsToRemove / 100 || 100,
        pairAddress,
        userWallet
      };
    }
  }

  // Fallback: get positions from chain
  const chainPositions = await getUserPositions(connection, pairAddress, userWallet);
  if (chainPositions.length === 0) {
    return null;
  }

  let targetPosition = chainPositions[0];

  // Try to find matching position by bin overlap
  if (fromBinIdDecoded && toBinIdDecoded) {
    const matchingPosition = chainPositions.find(position => {
      return position.binIds.some(
        (binId: number) => binId >= fromBinIdDecoded && binId <= toBinIdDecoded
      );
    });
    if (matchingPosition) {
      targetPosition = matchingPosition;
    }
  }

  return {
    positionAddress: targetPosition.publicKey,
    fromBinId: Math.min(...targetPosition.binIds),
    toBinId: Math.max(...targetPosition.binIds),
    dbPositions,
    percentageToRemove: decodedTx.bpsToRemove / 100 || 100,
    pairAddress,
    userWallet
  };
}

// Helper function to execute liquidity removal
async function executeRemoveLiquidity(
  positionInfo: any,
  broadcastCallback?: (signature: string) => Promise<void>
): Promise<string | null> {
  const shouldClaimAndClose = positionInfo.percentageToRemove >= 100;

  const params: RemoveLiquidityParams = {
    pairAddress: positionInfo.pairAddress,
    userWallet: positionInfo.userWallet,
    positionAddress: positionInfo.positionAddress,
    percentageToRemove: positionInfo.percentageToRemove,
    fromBinId: positionInfo.fromBinId || 0,
    toBinId: positionInfo.toBinId || 0,
    shouldClaimAndClose,
    autoSwapToSol: shouldClaimAndClose,
    broadcastCallback,
  };

  return await removeLiquidity(params);
}

// Helper function to update database positions
async function updateDatabasePositions(
  connection: Connection,
  txSignature: string,
  decodedTx: any,
  positionInfo: any
): Promise<void> {
  if (!positionInfo.dbPositions || positionInfo.dbPositions.length === 0) {
    return;
  }

  try {
    const [getTokenBalances, getTokenBalances2] = await Promise.all([
      getTokenReceivedForMint(connection, txSignature, positionInfo.userWallet, decodedTx.tokenXMint),
      getTokenReceivedForMint(connection, txSignature, positionInfo.userWallet, decodedTx.tokenYMint)
    ]);

    const tokenPrices = await fetchTokenPrices([
      decodedTx.tokenXMint,
      decodedTx.tokenYMint,
    ]);

    const token0Price = tokenPrices[decodedTx.tokenXMint].price || 0;
    const token1Price = tokenPrices[decodedTx.tokenYMint].price || 0;
    const shouldClaimAndClose = positionInfo.percentageToRemove >= 100;

    const dbPosition = positionInfo.dbPositions.find(
      (pos: any) => pos.position_address === positionInfo.positionAddress
    );

    if (!dbPosition) return;

    if (shouldClaimAndClose) {
      const standardFee = 0.058;
      const token0Amount = getTokenBalances;
      const token1Amount = getTokenBalances2 - standardFee;
      const totalValueUsd = token0Amount * token0Price + token1Amount * token1Price;
      const profitInUsd = totalValueUsd - (dbPosition?.total_value_usd || 0);

      await updatePositionStatus(dbPosition.id, 'closed', {
        closed_at: new Date().toISOString(),
        total_value_usd_closed: totalValueUsd,
        profit_usd: profitInUsd ?? 0,
        transaction_signature: txSignature,
      });

      // Generate PnL card for the closed position
      try {
        const { queuePnlCard } = require('../utils/tasks/queueTasks');
        
        // Get user's Telegram ID from database
        const { getSupabaseClient } = require('../db/supabaseClient');
        const supabase = getSupabaseClient();
        const { data: userData } = await supabase
          .from('users')
          .select('telegram_id')
          .eq('id', dbPosition.user_id)
          .single();
        
        if (userData?.telegram_id) {
          await queuePnlCard({
            chatId: parseInt(userData.telegram_id),
            userId: dbPosition.user_id,
            positionAddress: dbPosition.position_address,
          });
          console.log(`PnL card queued for position ${dbPosition.position_address} to chat ${userData.telegram_id}`);
        } else {
          console.warn(`No Telegram ID found for user ${dbPosition.user_id}, skipping PnL card`);
        }
      } catch (error) {
        console.error('Error queueing PnL card:', error);
      }
    } else {
      const token0Amount = getTokenBalances;
      const token1Amount = getTokenBalances2;
      const totalValueUsd = token0Amount * token0Price + token1Amount * token1Price;

      await updatePositionStatus(dbPosition.id, 'open', {
        total_value_usd_closed: totalValueUsd,
        transaction_signature: txSignature,
      });
    }
  } catch (updateError) {
    console.error('Error updating position status in database:', updateError);
  }
}

/**
 * Find the position that most closely matches the bin ID range
 * @param positions Array of database positions
 * @param binIds Array of bin IDs from the decoded transaction
 * @returns The closest matching position or undefined if none found
 */
function findClosestPositionByBinRange(
  positions: {
    id: number;
    position_address: string;
    lower_bin_id: number;
    upper_bin_id: number;
    created_at: string;
    [key: string]: any;
  }[],
  fromBinId: number,
  toBinId: number
):
  | {
      id: number;
      position_address: string;
      lower_bin_id: number;
      upper_bin_id: number;
      created_at: string;
      [key: string]: any;
    }
  | undefined {
  if (!positions || positions.length === 0 || !fromBinId || !toBinId) {
    return undefined;
  }

  // Calculate min and max bin IDs from the transaction
  const txMinBinId = fromBinId;
  const txMaxBinId = toBinId;

  // First try to find an exact match (both lower and upper bin IDs match)
  const exactMatch = positions.find(
    pos => pos.lower_bin_id === txMinBinId && pos.upper_bin_id === txMaxBinId
  );

  if (exactMatch) {
    return exactMatch;
  }

  // If no exact match, find the closest position based on bin overlap percentage
  let bestMatch: (typeof positions)[0] | undefined = undefined;
  let bestOverlapPercentage = 0;

  positions.forEach(pos => {
    // Calculate overlap range
    const overlapStart = Math.max(pos.lower_bin_id, txMinBinId);
    const overlapEnd = Math.min(pos.upper_bin_id, txMaxBinId);

    // If there's any overlap
    if (overlapStart <= overlapEnd) {
      const txBinCount = txMaxBinId - txMinBinId + 1;
      const overlapCount = overlapEnd - overlapStart + 1;

      // Calculate overlap as percentage of the transaction bin range
      const overlapPercentage = overlapCount / txBinCount;

      if (overlapPercentage > bestOverlapPercentage) {
        bestOverlapPercentage = overlapPercentage;
        bestMatch = pos;
      }
    }
  });

  if (bestMatch) {
  } else {
    // If no overlap, just return the most recently created position
    if (positions.length > 0) {
      bestMatch = [...positions].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )[0];

      if (bestMatch) {
      }
    }
  }

  return bestMatch;
}
