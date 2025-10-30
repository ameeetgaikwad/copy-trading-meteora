/**
 * Meteora Add Liquidity Implementation
 *
 * This file provides functionality to add liquidity to Meteora DLMM pools
 * based on decoded transaction data.
 */

import { Connection, PublicKey, Keypair } from '@solana/web3.js';
import DLMM, { StrategyType } from '@meteora-ag/dlmm';
import { BN } from '@coral-xyz/anchor';
import { sendTransactionCentral } from '../solana/transaction';
import { storePosition } from '../services/userService';
import { fetchTokenPrices } from '../utils/tokenUtils/tokenPrices';

// Interface for add liquidity parameters
export interface AddLiquidityParams {
  pairAddress: string;
  userWallet: PublicKey;
  amountX: number | string;
  amountY: number | string;
  tokenXDecimals: number;
  tokenYDecimals: number;
  tokenXSymbol?: string; // Token X symbol from decoded transaction
  tokenYSymbol?: string; // Token Y symbol from decoded transaction
  tokenXPrice?: number; // Token X price from decoded transaction
  tokenYPrice?: number; // Token Y price from decoded transaction
  tokenXMint?: string; // Token X mint address
  tokenYMint?: string; // Token Y mint address
  minBinId?: number;
  maxBinId?: number;
  strategyType?: number;
  existingPositionAddress?: string;
  skipConfirmation: boolean;
  userId?: number; // User ID in database
  traderId?: number; // Trader ID in database for copy trading
  traderWalletAddress?: string; // Trader wallet address for copy trading
  lpType?: 'manual' | 'copy'; // Position type (manual or copy)
  broadcastCallback?: (signature: string) => Promise<void>; // Callback for when the transaction is broadcast
  originalPositionAddress?: string; // Original position address for copy-LP operations
}

interface TokenInfo {
  tokenXMint: string;
  tokenYMint: string;
  tokenXSymbol: string;
  tokenYSymbol: string;
  tokenXPrice: number;
  tokenYPrice: number;
}

interface BinRange {
  minBinId: number;
  maxBinId: number;
}

interface ProcessedAmounts {
  requestedXAmount: number;
  requestedYAmount: number;
  totalXAmount: BN;
  totalYAmount: BN;
}

export async function createPositionAndAddLiquidity(
  connection: Connection,
  params: AddLiquidityParams
): Promise<string | null> {
  try {
    const dlmmPool = await initializeDlmmPool(connection, params.pairAddress);
    const activeBin = await dlmmPool.getActiveBin();
    const newPosition = new Keypair();

    const tokenInfo = await getTokenInfo(dlmmPool, params);
    const processedAmounts = processAmounts(params);
    const binRange = getBinRange(params, activeBin.binId);

    const createPositionTx = await dlmmPool.initializePositionAndAddLiquidityByStrategy({
      positionPubKey: newPosition.publicKey,
      user: params.userWallet,
      totalXAmount: processedAmounts.totalXAmount,
      totalYAmount: processedAmounts.totalYAmount,
      strategy: {
        maxBinId: binRange.maxBinId,
        minBinId: binRange.minBinId,
        strategyType: params.strategyType ?? StrategyType.Spot,
      },
    });

    const { signature: txSignature } = await sendTransactionCentral(
      createPositionTx,
      params.userWallet,
      params.broadcastCallback,
      newPosition
    );

    if (txSignature && params.userId) {
      await storePositionInDatabase(
        params,
        newPosition.publicKey.toBase58(),
        tokenInfo,
        processedAmounts,
        binRange,
        activeBin.binId,
        txSignature
      );
    }

    return txSignature;
  } catch (error) {
    console.error('Error creating position and adding liquidity:', error);
    return null;
  }
}

/**
 * Helper function to determine if we should add to existing position or create new one
 *
 * @param connection Solana connection
 * @param pairAddress Meteora pair address
 * @param userWallet User wallet
 * @returns Position address or null if no position found
 */
export async function findExistingPosition(
  connection: Connection,
  pairAddress: string,
  userWallet: PublicKey
): Promise<string | null> {
  try {
    const dlmmPool = await initializeDlmmPool(connection, pairAddress);
    const { userPositions } = await dlmmPool.getPositionsByUserAndLbPair(userWallet);
    
    return userPositions.length > 0 ? userPositions[0].publicKey.toBase58() : null;
  } catch (error) {
    console.error('Error finding existing position:', error);
    return null;
  }
}

/**
 * Main function to add liquidity based on decoded transaction data
 * Will automatically determine whether to create new position or add to existing
 * Optimized for speed by skipping confirmation when adding to existing positions
 *
 * @param connection Solana connection
 * @param decodedTx Decoded transaction data
 * @param userWallet User wallet
 * @param userId User's database ID (optional)
 * @param traderId Associated trader ID for copy trading (optional)
 * @param traderWalletAddress Trader wallet address (optional)
 * @param lpType Type of position ('manual' or 'copy') (optional)
 * @returns Transaction signature or null if failed
 */
export async function addLiquidityFromDecodedTx(
  connection: Connection,
  decodedTx: any,
  userWallet: PublicKey,
  userId?: number,
  lpType?: 'manual' | 'copy',
  traderId?: number,
  traderWalletAddress?: string
): Promise<string | null> {
  try {
    const params = buildParamsFromDecodedTx(decodedTx, userWallet, userId, lpType, traderId, traderWalletAddress);
    return await createPositionAndAddLiquidity(connection, params);
  } catch (error) {
    console.error('Error adding liquidity from decoded transaction:', error);
    return null;
  }
}

async function initializeDlmmPool(connection: Connection, pairAddress: string) {
  const pairPublicKey = new PublicKey(pairAddress);
  return await DLMM.create(connection, pairPublicKey);
}

async function getTokenInfo(dlmmPool: any, params: AddLiquidityParams): Promise<TokenInfo> {
  const tokenXMint = dlmmPool.tokenX.publicKey.toString();
  const tokenYMint = dlmmPool.tokenY.publicKey.toString();

  let tokenXSymbol = params.tokenXSymbol || 'Unknown';
  let tokenYSymbol = params.tokenYSymbol || 'Unknown';
  let tokenXPrice = params.tokenXPrice || 0;
  let tokenYPrice = params.tokenYPrice || 0;

  if (!params.tokenXSymbol || !params.tokenYSymbol) {
    try {
      if (!params.tokenXSymbol) {
        tokenXSymbol = (dlmmPool.tokenX.mint as any).symbol || tokenXMint;
      }
      if (!params.tokenYSymbol) {
        tokenYSymbol = (dlmmPool.tokenY.mint as any).symbol || tokenYMint;
      }
    } catch (err) {}
  }

  if (!tokenXPrice || !tokenYPrice) {
    try {
      const tokenPrices = await fetchTokenPrices([tokenXMint, tokenYMint]);
      tokenXPrice = tokenPrices[tokenXMint].price || 0;
      tokenYPrice = tokenPrices[tokenYMint].price || 0;
    } catch (error) {
      console.error('Error fetching token prices:', error);
    }
  }

  return {
    tokenXMint,
    tokenYMint,
    tokenXSymbol,
    tokenYSymbol,
    tokenXPrice,
    tokenYPrice,
  };
}

function processAmounts(params: AddLiquidityParams): ProcessedAmounts {
  const requestedXAmount = typeof params.amountX === 'string' ? parseFloat(params.amountX) : params.amountX;
  const requestedYAmount = typeof params.amountY === 'string' ? parseFloat(params.amountY) : params.amountY;

  const totalXAmount = new BN(Math.floor(requestedXAmount * 10 ** params.tokenXDecimals));
  const totalYAmount = new BN(Math.floor(requestedYAmount * 10 ** params.tokenYDecimals));

  return {
    requestedXAmount,
    requestedYAmount,
    totalXAmount,
    totalYAmount,
  };
}

function getBinRange(params: AddLiquidityParams, activeBinId: number): BinRange {
  const TOTAL_RANGE_INTERVAL = 10;
  
  return {
    minBinId: params.minBinId ?? activeBinId - TOTAL_RANGE_INTERVAL,
    maxBinId: params.maxBinId ?? activeBinId + TOTAL_RANGE_INTERVAL,
  };
}

async function storePositionInDatabase(
  params: AddLiquidityParams,
  positionAddress: string,
  tokenInfo: TokenInfo,
  amounts: ProcessedAmounts,
  binRange: BinRange,
  activeBinId: number,
  txSignature: string
): Promise<void> {
  try {
    let totalValueUsd: number | undefined = undefined;
    if (tokenInfo.tokenXPrice && tokenInfo.tokenYPrice) {
      const xValue = amounts.requestedXAmount * tokenInfo.tokenXPrice;
      const yValue = amounts.requestedYAmount * tokenInfo.tokenYPrice;
      totalValueUsd = xValue + yValue;
    }

    const sourcePositionAddress = params.originalPositionAddress || null;
    
    await storePosition(params.userId!, {
      pool_address: params.pairAddress,
      position_address: positionAddress,
      token0_symbol: tokenInfo.tokenXSymbol,
      token1_symbol: tokenInfo.tokenYSymbol,
      token0_mint: tokenInfo.tokenXMint,
      token1_mint: tokenInfo.tokenYMint,
      token0_decimals: params.tokenXDecimals,
      token1_decimals: params.tokenYDecimals,
      token0_amount: amounts.requestedXAmount.toString(),
      token1_amount: amounts.requestedYAmount.toString(),
      token0_price_usd: tokenInfo.tokenXPrice,
      token1_price_usd: tokenInfo.tokenYPrice,
      total_value_usd: totalValueUsd,
      lower_bin_id: binRange.minBinId,
      upper_bin_id: binRange.maxBinId,
      active_bin_id: activeBinId,
      transaction_signature: txSignature,
      lp_type: params.lpType || 'manual',
      source_position_address: sourcePositionAddress,
    });
  } catch (dbError) {
    console.error('Error storing position in database:', dbError);
  }
}

function buildParamsFromDecodedTx(
  decodedTx: any,
  userWallet: PublicKey,
  userId?: number,
  lpType?: 'manual' | 'copy',
  traderId?: number,
  traderWalletAddress?: string
): AddLiquidityParams {
  const amountX = parseFloat(decodedTx.tokenXAmount || '0');
  const amountY = parseFloat(decodedTx.tokenYAmount || '0');
  const tokenXDecimals = decodedTx.tokenXDecimals || 9;
  const tokenYDecimals = decodedTx.tokenYDecimals || 9;

  const { minBinId, maxBinId, strategyType } = extractStrategyInfo(decodedTx);
  const { finalAmountX, finalAmountY } = ensureMinimumAmounts(amountX, amountY, tokenXDecimals, tokenYDecimals);

  return {
    pairAddress: decodedTx.pairAddress,
    userWallet: new PublicKey(userWallet),
    amountX: finalAmountX.toString(),
    amountY: finalAmountY.toString(),
    tokenXDecimals,
    tokenYDecimals,
    tokenXSymbol: decodedTx.tokenXSymbol || decodedTx.tokenX?.symbol,
    tokenYSymbol: decodedTx.tokenYSymbol || decodedTx.tokenY?.symbol,
    tokenXPrice: parseTokenPrice(decodedTx.tokenXPriceUSD || decodedTx.tokenXPrice),
    tokenYPrice: parseTokenPrice(decodedTx.tokenYPriceUSD || decodedTx.tokenYPrice),
    tokenXMint: decodedTx.tokenXMint || decodedTx.tokenX?.mint || '',
    tokenYMint: decodedTx.tokenYMint || decodedTx.tokenY?.mint || '',
    minBinId,
    maxBinId,
    strategyType,
    existingPositionAddress: undefined,
    skipConfirmation: false,
    userId,
    traderId,
    traderWalletAddress,
    lpType: lpType || 'copy',
    originalPositionAddress: decodedTx.sourcePositionAddress || null,
  };
}

function extractStrategyInfo(decodedTx: any): { minBinId?: number; maxBinId?: number; strategyType?: number } {
  if (!decodedTx?.strategy) {
    return {};
  }

  const strategyParams = decodedTx.strategy;
  const lower = Object.keys(decodedTx.strategy.strategyType)[0];
  
  let strategyType = 0;
  if (lower?.includes('bidask')) {
    strategyType = 2;
  } else if (lower?.includes('curve')) {
    strategyType = 1;
  }

  return {
    minBinId: strategyParams.minBinId,
    maxBinId: strategyParams.maxBinId,
    strategyType,
  };
}

function ensureMinimumAmounts(
  amountX: number,
  amountY: number,
  tokenXDecimals: number,
  tokenYDecimals: number
): { finalAmountX: number; finalAmountY: number } {
  const MIN_AMOUNT = 0;
  let finalAmountX = amountX;
  let finalAmountY = amountY;

  if (finalAmountX < MIN_AMOUNT && finalAmountY >= MIN_AMOUNT) {
    finalAmountX = MIN_AMOUNT;
  }
  if (finalAmountY < MIN_AMOUNT && finalAmountX >= MIN_AMOUNT) {
    finalAmountY = MIN_AMOUNT;
  }
  if (finalAmountX < MIN_AMOUNT && finalAmountY < MIN_AMOUNT) {
    finalAmountX = MIN_AMOUNT;
    finalAmountY = MIN_AMOUNT;
  }

  return {
    finalAmountX: finalAmountX / Math.pow(10, tokenXDecimals),
    finalAmountY: finalAmountY / Math.pow(10, tokenYDecimals),
  };
}

function parseTokenPrice(price: any): number {
  if (typeof price === 'string') {
    return parseFloat(price);
  }
  return price || 0;
}
