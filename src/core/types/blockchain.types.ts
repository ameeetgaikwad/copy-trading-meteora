/**
 * Blockchain Type Definitions
 * Types for Solana, Meteora, and blockchain operations
 */

import { Connection, Keypair, PublicKey, Transaction } from '@solana/web3.js';
import BN from 'bn.js';

/**
 * Transaction result with signature and status
 */
export interface TransactionResult {
  signature: string;
  success: boolean;
  error?: string;
}

/**
 * Token information
 */
export interface TokenInfo {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logoURI?: string;
  priceUSD?: number;
}

/**
 * Token balance information
 */
export interface TokenBalance {
  mint: string;
  amount: string;
  decimals: number;
  uiAmount: number;
  uiAmountString: string;
}

/**
 * Meteora pool information
 */
export interface MeteoraPoolInfo {
  address: string;
  tokenX: TokenInfo;
  tokenY: TokenInfo;
  binStep: number;
  baseFeePercentage: string;
  currentPrice: number;
  tvl: number;
  volume24h?: number;
  fees24h?: number;
}

/**
 * Meteora position information
 */
export interface MeteoraPosition {
  address: string;
  poolAddress: string;
  owner: string;
  lowerBinId: number;
  upperBinId: number;
  liquidityAmountX: BN;
  liquidityAmountY: BN;
  feeX: BN;
  feeY: BN;
  rewardOne: BN;
  rewardTwo: BN;
  isInRange: boolean;
}

/**
 * Decoded Meteora transaction data
 */
export interface DecodedMeteoraTransaction {
  type: 'addLiquidity' | 'removeLiquidity' | 'claimFees' | 'swap';
  poolAddress: string;
  positionAddress?: string;
  user: string;
  tokenX: string;
  tokenY: string;
  amountX: string;
  amountY: string;
  binRange?: {
    lower: number;
    upper: number;
  };
  timestamp: number;
  signature: string;
}

/**
 * Priority fee configuration
 */
export interface PriorityFeeConfig {
  priorityFeeMicroLamports: number;
  computeUnitLimit?: number;
}

/**
 * Transaction send options
 */
export interface TransactionSendOptions {
  initialPriorityFee?: number;
  maxRetries?: number;
  skipPreflight?: boolean;
  commitment?: 'processed' | 'confirmed' | 'finalized';
}

/**
 * Swap quote from Jupiter
 */
export interface JupiterSwapQuote {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct: number;
  marketInfos: Array<{
    id: string;
    label: string;
    inputMint: string;
    outputMint: string;
    notEnoughLiquidity: boolean;
    inAmount: string;
    outAmount: string;
    priceImpactPct: number;
  }>;
}

/**
 * Helius webhook transaction data
 */
export interface HeliusWebhookTransaction {
  signature: string;
  type: string;
  timestamp: number;
  slot: number;
  nativeTransfers?: Array<{
    fromUserAccount: string;
    toUserAccount: string;
    amount: number;
  }>;
  tokenTransfers?: Array<{
    fromUserAccount: string;
    toUserAccount: string;
    fromTokenAccount: string;
    toTokenAccount: string;
    tokenAmount: number;
    mint: string;
  }>;
  accountData?: Array<{
    account: string;
    nativeBalanceChange: number;
    tokenBalanceChanges?: Array<{
      mint: string;
      rawTokenAmount: {
        tokenAmount: string;
        decimals: number;
      };
      userAccount: string;
    }>;
  }>;
  instructions?: Array<{
    programId: string;
    data: string;
    accounts: string[];
  }>;
}

