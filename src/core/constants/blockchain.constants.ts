/**
 * Blockchain Constants
 * Solana and Meteora-specific constants
 */

/**
 * Solana network configuration
 */
export const SOLANA_NETWORK = {
  COMMITMENT: 'confirmed' as const,
  PREFLIGHT_COMMITMENT: 'processed' as const,
  MAX_RETRIES: 3,
  CONFIRMATION_TIMEOUT_MS: 60000, // 60 seconds
} as const;

/**
 * Transaction priority fee configuration
 */
export const PRIORITY_FEES = {
  INITIAL_MICROLAMPORTS: 1000000, // 0.001 SOL
  MAX_MICROLAMPORTS: 5000000, // 0.005 SOL
  MULTIPLIER_ON_RETRY: 1.5,
} as const;

/**
 * Meteora DLMM configuration
 */
export const METEORA_CONFIG = {
  BASIS_POINTS_FULL: 10000, // 100% in basis points
  MIN_BIN_ID: -443636,
  MAX_BIN_ID: 443636,
} as const;

/**
 * Token decimals for common tokens
 */
export const TOKEN_DECIMALS = {
  SOL: 9,
  USDC: 6,
  USDT: 6,
} as const;

/**
 * Native SOL token mint address
 */
export const SOL_MINT_ADDRESS = 'So11111111111111111111111111111111111111112' as const;

/**
 * Lamports per SOL
 */
export const LAMPORTS_PER_SOL = 1_000_000_000 as const;

