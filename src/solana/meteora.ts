import {
  PublicKey,
  Keypair,
  TransactionResponse,
  VersionedTransactionResponse,
} from '@solana/web3.js';
import { AnchorProvider } from '@coral-xyz/anchor';
import DLMM from '@meteora-ag/dlmm';
import bs58 from 'bs58';
import { Metaplex } from '@metaplex-foundation/js';
import { ENV, TokenListProvider } from '@solana/spl-token-registry';
import { getDrpcConnection, getHeliusConnection, getQuickNodeConnection } from '../solana/connection';
import axios from 'axios';
import { getPositionByAddress } from '../services/userService';
import { fetchTokenPrices } from '../utils/tokenUtils/tokenPrices';
import { CONFIG } from '../configs/config';

// Define SPL token program ID directly
// Metaplex metadata program ID

// Use the standardized connection
const connection = getHeliusConnection();

const meteoraProgramId = new PublicKey(
  CONFIG.METEORA_PROGRAM_ID || '51tQJzZkPJtTZQ5RmeLQDYqP7xZXCQ7Pj6rqJrQ2LDx1'
);

// Initialize Metaplex
const metaplex = Metaplex.make(connection);

// Token registry cache and resolver
let tokenListPromise: Promise<any> | null = null;
let tokenMap: Map<string, any> | null = null;

// Known token symbols for common tokens without requiring a fetch
const KNOWN_TOKENS: { [key: string]: { symbol: string; decimals: number; name?: string } } = {
  So11111111111111111111111111111111111111112: { symbol: 'SOL', decimals: 9, name: 'Solana' },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', decimals: 6, name: 'USD Coin' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', decimals: 6, name: 'Tether USD' },
  vampfi111111111111111111111111111111111111: { symbol: 'VAMP', decimals: 9, name: 'VAMP Token' },
  vampc21iqFMEKJgYADNbRUmDWCY69vwdmhM9MJYiUZi2: {
    symbol: 'vampcoin2',
    decimals: 9,
    name: 'Vampire Coin 2',
  },
};

// Define interfaces for position data
interface FormattedPosition {
  poolName: string;
  token0Amount: number;
  token1Amount: number;
  token0Symbol: string;
  token1Symbol: string;
  positionAddress?: string;
  pairAddress: string;
  lowerBinId: number;
  upperBinId: number;
  totalClaimableFeeX: string;
  totalClaimableFeeY: string;
  activeId?: number;
  totalValueUsd?: number;
  token0ValueUsd?: number;
  token1ValueUsd?: number;
  token0Price?: number;
  token1Price?: number;
  token0Mint?: string;
  token1Mint?: string;
  token0Decimals?: number;
  token1Decimals?: number;
  isMock?: boolean;
  positionType?: string;
}

/**
 * Gets the wallet keypair from private key
 * @returns {Keypair} Solana wallet keypair
 */
function getWallet(): Keypair {
  const privateKey = CONFIG.WALLET_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('WALLET_PRIVATE_KEY is not set in environment variables');
  }
  const secretKey = bs58.decode(privateKey);
  return Keypair.fromSecretKey(secretKey);
}

/**
 * Initialize the Meteora provider for DLMM SDK
 * @returns {AnchorProvider} Initialized Anchor provider
 */
function getProvider(): AnchorProvider {
  // Create a read-only provider with the wallet
  const wallet = getWallet();
  const provider = new AnchorProvider(
    connection,
    {
      publicKey: wallet.publicKey,
      signTransaction: () => Promise.reject(new Error('Not implemented')),
      signAllTransactions: () => Promise.reject(new Error('Not implemented')),
    },
    { commitment: 'confirmed' }
  );

  return provider;
}

/**
 * Gets the SOL balance for a given address
 * @param {string} address - Solana address to check balance for
 * @returns {Promise<number>} Balance in lamports
 */
async function getAddressBalance(address: string): Promise<number> {
  try {
    const pubKey = new PublicKey(address);
    const balance = await connection.getBalance(pubKey);
    return balance;
  } catch (error) {
    console.error('Error fetching address balance:', error);
    throw error;
  }
}

/**
 * Attempts to fetch user positions directly from DLMM or falls back to simpler methods
 * @param {PublicKey} ownerPubkey - Owner public key
 * @returns {Promise<Map<string, any> | null>} Map of positions or null if error
 */
async function fetchUserPositions(ownerPubkey: PublicKey): Promise<Map<string, any> | null> {
  try {
    console.log('Attempting to fetch positions using DLMM.getAllLbPairPositionsByUser...');

    // Try to use the SDK method with just two parameters (simplified version)
    const quicknodeConnection = getQuickNodeConnection();
    const positions = await DLMM.getAllLbPairPositionsByUser(quicknodeConnection, ownerPubkey);
    console.log(`Positions: ${positions}`);

    if (!positions) {
      console.log('No positions returned from SDK');
      return null;
    }

    // Debug output of what we got
    console.log(`Raw SDK response: Positions map of size ${positions.size}`);

    // Check if positions is a Map
    if (!(positions instanceof Map)) {
      console.log('SDK returned something, but not a Map. Type:', typeof positions);
      return null;
    }

    return positions;
  } catch (error) {
    console.error('Error with DLMM.getAllLbPairPositionsByUser:', error);
    console.log('Failed to fetch positions, will return mock data');
    return null;
  }
}

/**
 * Initialize the token list from Solana token registry
 * @returns {Promise<Map<string, any>>} Token map
 */
async function getTokenList(): Promise<Map<string, any>> {
  if (tokenMap) {
    return tokenMap;
  }

  if (!tokenListPromise) {
    console.log('Initializing token list from registry...');
    tokenListPromise = new TokenListProvider()
      .resolve()
      .then(provider => {
        const list = provider.filterByChainId(ENV.MainnetBeta).getList();
        console.log(`Loaded ${list.length} tokens from registry`);
        tokenMap = list.reduce((map, item) => {
          map.set(item.address, item);
          return map;
        }, new Map());
        return tokenMap;
      })
      .catch(err => {
        console.error('Error loading token list:', err);
        return new Map();
      });
  }

  return tokenListPromise;
}

/**
 * Fetches token metadata using Metaplex and token registry
 * @param {string} mintAddress - The token mint address
 * @returns {Promise<{symbol: string, decimals: number, name?: string}>} Token metadata
 */
export async function fetchTokenMetadata(
  mintAddress: string
): Promise<{ symbol: string; decimals: number; name?: string }> {
  try {
    // Check if it's a known token first for fast lookup
    if (KNOWN_TOKENS[mintAddress]) {
      return KNOWN_TOKENS[mintAddress];
    }

    console.log(`Fetching metadata for token: ${mintAddress}`);

    // Create PublicKey object from the mint address
    const mintPubkey = new PublicKey(mintAddress);

    // Default values if we can't find metadata
    let symbol = mintAddress.slice(-4);
    let name = undefined;
    let decimals = 9; // Default to 9 for SOL compatibility

    try {
      const tokenDataJupiter = await axios.get(`https://tokens.jup.ag/token/${mintAddress}`);
      if (tokenDataJupiter.data) {
        name = tokenDataJupiter.data.name;
        symbol = tokenDataJupiter.data.symbol;
        decimals = tokenDataJupiter.data.decimals;
        console.log(`Found token data from Jupiter: ${symbol} (${name})`);
        return { symbol, decimals, name };
      }
      // First try Metaplex metadata
      const metadataAccount = metaplex.nfts().pdas().metadata({ mint: mintPubkey });
      const metadataAccountInfo = await connection.getAccountInfo(metadataAccount);

      if (metadataAccountInfo) {
        try {
          const token = await metaplex.nfts().findByMint({ mintAddress: mintPubkey });
          if (token) {
            name = token.name;
            symbol = token.symbol;
            console.log(`Found Metaplex metadata for ${mintAddress}: ${symbol} (${name})`);
            return { symbol, decimals, name };
          }
        } catch (metaplexError) {
          console.warn(`Error fetching Metaplex metadata for ${mintAddress}:`, metaplexError);
        }
      }

      // Fall back to token registry
      const tokenListMap = await getTokenList();
      const tokenInfo = tokenListMap.get(mintAddress);

      if (tokenInfo) {
        symbol = tokenInfo.symbol;
        name = tokenInfo.name;
        decimals = tokenInfo.decimals;
        console.log(`Found token registry data for ${mintAddress}: ${symbol} (${name})`);
      } else {
        console.log(`No metadata found for ${mintAddress}, using fallback`);
      }
    } catch (error) {
      console.warn(`Failed to fetch any metadata for ${mintAddress}:`, error);
    }

    return { symbol, decimals, name };
  } catch (error) {
    console.error(`Error in token metadata fetch for ${mintAddress}:`, error);
    return { symbol: mintAddress.slice(-4), decimals: 9 };
  }
}

async function getPositionsWithSDK(ownerAddress: string): Promise<FormattedPosition[]> {
  try {
    console.log(`Fetching positions for ${ownerAddress.slice(0, 8)}...`);

    const ownerPubkey = new PublicKey(ownerAddress);
    const positionsMap = await fetchUserPositions(ownerPubkey);

    console.log('POSITIONS MAP KEYS:', positionsMap ? Array.from(positionsMap.keys()) : 'null');

    if (positionsMap && positionsMap.size > 0) {
      console.log(`Found positions for ${positionsMap.size} pools`);

      const positions: FormattedPosition[] = [];

      for (const [pairAddress, positionInfos] of positionsMap.entries()) {
        try {
          if (!positionInfos) {
            console.log(`No position data for pair ${pairAddress}`);
            continue;
          }

          const positionData = Array.isArray(positionInfos) ? positionInfos : [positionInfos];
          if (positionData.length === 0) {
            console.log(`Empty position array for pair ${pairAddress}`);
            continue;
          }

          for (const positionInfo of positionData) {
            try {
              const lbPositions = positionInfo.lbPairPositionsData || [];

              for (const posData of lbPositions) {
                try {
                  const positionType =
                    (await getPositionByAddress(posData.publicKey.toString()))?.lp_type || 'manual';
                  const positionAddress = posData.publicKey.toString();
                  const lowerBinId = posData.positionData.lowerBinId;
                  const upperBinId = posData.positionData.upperBinId;
                  const totalClaimableFeeX = posData.positionData.feeX;
                  const totalClaimableFeeY = posData.positionData.feeY;
                  const tokenXAmount = posData.positionData.totalXAmount;
                  const tokenYAmount = posData.positionData.totalYAmount;

                  // Token metadata defaults
                  let token0Symbol = 'UNKNOWN';
                  let token1Symbol = 'UNKNOWN';
                  let token0Mint: string | undefined = undefined;
                  let token1Mint: string | undefined = undefined;
                  let token0Decimals = 9;
                  let token1Decimals = 9;

                  if (positionInfo.lbPair) {
                    token0Mint = positionInfo.lbPair.tokenXMint?.toString();
                    token1Mint = positionInfo.lbPair.tokenYMint?.toString();
                  }

                  if (token0Mint) {
                    try {
                      const xMetadata = await fetchTokenMetadata(token0Mint);
                      token0Symbol = xMetadata.symbol;
                      token0Decimals = xMetadata.decimals;
                    } catch (error) {
                      console.error('Error fetching token X metadata:', error);
                      token0Symbol = token0Mint.slice(-4);
                    }
                  }

                  if (token1Mint) {
                    try {
                      const yMetadata = await fetchTokenMetadata(token1Mint);
                      token1Symbol = yMetadata.symbol;
                      token1Decimals = yMetadata.decimals;
                    } catch (error) {
                      console.error('Error fetching token Y metadata:', error);
                      token1Symbol = token1Mint.slice(-4);
                    }
                  }

                  const token0Amount = tokenXAmount / 10 ** token0Decimals;
                  const token1Amount = tokenYAmount / 10 ** token1Decimals;

                  const prices = await fetchTokenPrices([token0Mint, token1Mint]);
                  const token0Price = prices[token0Mint];
                  const token1Price = prices[token1Mint];

                  const token0ValueUsd = token0Amount * token0Price.price;
                  const token1ValueUsd = token1Amount * token1Price.price;
                  const totalValueUsd = token0ValueUsd + token1ValueUsd;

                  let activeId: number | undefined = undefined;
                  if (positionInfo.lbPair?.activeId !== undefined) {
                    activeId = Number(positionInfo.lbPair.activeId);
                  }

                  const poolName = `${token0Symbol}-${token1Symbol}`;

                  positions.push({
                    poolName,
                    token0Amount: tokenXAmount,
                    token1Amount: tokenYAmount,
                    token0Symbol,
                    token1Symbol,
                    pairAddress,
                    positionAddress,
                    lowerBinId,
                    upperBinId,
                    totalClaimableFeeX: totalClaimableFeeX.toString(),
                    totalClaimableFeeY: totalClaimableFeeY.toString(),
                    activeId,
                    totalValueUsd,
                    token0ValueUsd,
                    token1ValueUsd,
                    token0Price: token0Price.price,
                    token1Price: token1Price.price,
                    token0Mint,
                    token1Mint,
                    token0Decimals,
                    token1Decimals,
                    positionType,
                  });

                  console.log(
                    `Added position: ${poolName}, Lower=${lowerBinId}, Upper=${upperBinId}, Active=${activeId || 'unknown'}`
                  );
                } catch (innerError) {
                  console.error('Error processing one of multiple positions:', innerError);
                }
              }
            } catch (positionError) {
              console.error('Error processing individual position:', positionError);
            }
          }
        } catch (error) {
          console.error(`Error processing positions for pair ${pairAddress}:`, error);
        }
      }

      if (positions.length > 0) {
        console.log(`Returning ${positions.length} real positions`);
        return positions;
      } else {
        console.log('No positions were successfully processed');
        return [];
      }
    } else {
      console.log('No positions found or error fetching');
      return [];
    }
  } catch (error) {
    console.error('Error fetching positions with SDK:', error);
    return [];
  }
}

/**
 * Gets the Meteora LP positions for the user's wallet
 * @returns {Promise<FormattedPosition[]>} Array of LP positions
 */
async function getPositions(): Promise<FormattedPosition[]> {
  try {
    const wallet = getWallet();
    return await getPositionsWithSDK(wallet.publicKey.toString());
  } catch (error) {
    console.error('Error getting positions:', error);
    return [];
  }
}

/**
 * Gets the Meteora LP positions for the target trader
 * @returns {Promise<FormattedPosition[]>} Array of target trader's LP positions
 */
async function getTargetPositions(): Promise<FormattedPosition[]> {
  try {
    const targetAddress = CONFIG.TARGET_TRADER_ADDRESS;

    if (!targetAddress) {
      console.error('TARGET_TRADER_ADDRESS not set in environment variables');
      return [];
    }

    return await getPositionsWithSDK(targetAddress);
  } catch (error) {
    console.error('Error getting target trader positions:', error);
    return [];
  }
}

/**
 * Checks if a transaction is a Meteora LP transaction
 * @param {TransactionResponse | VersionedTransactionResponse} tx - Transaction to check
 * @returns {Promise<boolean>} True if it's a Meteora LP transaction
 */
async function isMeteoraLpTransaction(
  tx: TransactionResponse | VersionedTransactionResponse
): Promise<boolean> {
  try {
    // Check if the transaction includes the Meteora program ID
    const accountKeys =
      'accountKeys' in tx.transaction.message
        ? tx.transaction.message.accountKeys
        : tx.transaction.message.staticAccountKeys;

    return accountKeys.some(key => key.toString() === meteoraProgramId.toString());
  } catch (error) {
    console.error('Error checking if transaction is Meteora LP:', error);
    return false;
  }
}

/**
 * Parses a Meteora LP transaction to extract details
 * @param {TransactionResponse | VersionedTransactionResponse} tx - Transaction to parse
 * @returns {Promise<{ action: string, amounts: { token0: string, token1: string }, token0: string, token1: string }>} Transaction details
 */
async function parseMeteoraTransaction(
  tx: TransactionResponse | VersionedTransactionResponse
): Promise<{
  action: string;
  amounts: { token0: string; token1: string };
  token0: string;
  token1: string;
}> {
  try {
    // For now, just log the transaction details and return mock data
    console.log(`Parsing transaction: ${tx.transaction.signatures[0]}`);

    // Extract accounts involved
    const accountKeys =
      'accountKeys' in tx.transaction.message
        ? tx.transaction.message.accountKeys
        : tx.transaction.message.staticAccountKeys;
    console.log(`Transaction involves ${accountKeys.length} accounts`);

    // In a real implementation, you would:
    // 1. Decode the transaction instruction data to identify the Meteora function call
    // 2. Determine the action (addLiquidity, removeLiquidity, etc.)
    // 3. Extract token amounts and pool details

    return {
      action: 'addLiquidity',
      amounts: {
        token0: '1000000000', // 1 SOL
        token1: '10000000', // 10 USDC (6 decimals)
      },
      token0: 'SOL',
      token1: 'USDC',
    };
  } catch (error) {
    console.error('Error parsing Meteora transaction:', error);
    throw error;
  }
}

/**
 * Gets positions for a specific wallet address without using the environment wallet
 * @param walletPublicKey The public key of the wallet to get positions for
 * @returns Array of formatted positions or empty array if no positions
 */
async function getPositionsWithCustomWallet(
  walletPublicKey: PublicKey
): Promise<FormattedPosition[]> {
  try {
    console.log(`Fetching positions for custom wallet: ${walletPublicKey.toString()}`);
    return await getPositionsWithSDK(walletPublicKey.toString());
  } catch (error) {
    console.error('Error getting positions for custom wallet:', error);
    return [];
  }
}

/**
 * Fetch a single Meteora position by position address
 * @param positionAddress Position public key address
 * @param pairAddress Optional pair/pool address to look in first
 * @returns Position data or null if not found/error
 */
export async function fetchSinglePosition(
  positionAddress: string,
  pairAddress: string
): Promise<any | null> {
  try {
    const quicknodeConnection = getDrpcConnection();
    const positionPubkey = new PublicKey(positionAddress);
    const pairPublicKey = new PublicKey(pairAddress);

    if (pairAddress && positionAddress) {
      try {
        const dlmmPool = await DLMM.create(quicknodeConnection, pairPublicKey);
        const position = await dlmmPool.getPosition(positionPubkey);
        if (position) {
          console.log(`Found position ${positionAddress} in specified pool ${pairAddress}`);
          return {
            position,
          };
        } else {
          console.log(`Position not found in specified pool ${pairAddress}, will search all pools`);
        }
      } catch (poolError) {
        console.log(`Error checking specified pool ${pairAddress}:`, poolError);
        console.log('Falling back to searching all pools');
      }
    }
  } catch (error) {
    console.error('Error fetching single position:', error);
    return null;
  }
}

export {
  getWallet,
  getProvider,
  getAddressBalance,
  getPositions,
  getTargetPositions,
  isMeteoraLpTransaction,
  parseMeteoraTransaction,
  getPositionsWithCustomWallet,
  connection,
  meteoraProgramId,
};
