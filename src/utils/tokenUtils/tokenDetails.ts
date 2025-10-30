/**
 * Utility functions for fetching token details from Helius API
 */

import axios from 'axios';
import { getHeliusConnection, getHeliusRpcUrl, getHeliusSDK } from '../../solana/connection';
import { LAMPORTS_PER_SOL, ParsedAccountData, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddress } from '@solana/spl-token';
import { address, createSolanaRpc } from '@solana/kit';
import { CONFIG } from '../../configs/config';

// Interface for token details returned by the function
export interface TokenDetails {
  symbol: string;
  decimals: number;
  price: number;
}

type TokenData = {
  name: string;
  symbol: string;
  decimals: number;
  price: number;
};

/**
 * Fetches multiple token details (symbol, decimals, price) from Helius API
 * @param tokenMints Array of token mint addresses
 * @returns Object mapping token mint addresses to their details
 */
export async function fetchMultipleTokenDetails(
  tokenMints: string[]
): Promise<Record<string, TokenDetails>> {
  try {
    if (!tokenMints || tokenMints.length === 0) {
      return {};
    }

    // Filter out any invalid token addresses
    const validTokenMints = tokenMints.filter(
      mint => mint && typeof mint === 'string' && mint.trim() !== ''
    );

    if (validTokenMints.length === 0) {
      return {};
    }

    const apiKey = CONFIG.HELIUS_API_KEY || '';
    const options = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({
        jsonrpc: '2.0',
        id: '1',
        method: 'getAssetBatch',
        params: {
          ids: validTokenMints,
          options: {
            showInscription: false,
            showFungible: false,
            showCollectionMetadata: false,
            showUnverifiedCollections: true,
          },
        },
      }),
    };

    const response = await axios(`https://mainnet.helius-rpc.com/?api-key=${apiKey}`, options);

    if (!response.data || !response.data.result) {
      console.error('Invalid response format from Helius API:', response.data);
      return {};
    }

    const tokenDetails: Record<string, TokenDetails> = {};

    // Process each token in the results
    response.data.result.forEach((token: any) => {
      if (
        (token.interface === 'FungibleToken' || token.interface === 'Custom') &&
        token.token_info
      ) {
        const tokenId = token.id;
        tokenDetails[tokenId] = {
          symbol: token.token_info.symbol || '',
          decimals: token.token_info.decimals || 0,
          price: token.token_info.price_info?.price_per_token || 0,
        };
      }
    });

    return tokenDetails;
  } catch (error) {
    console.error('Error fetching token details from Helius:', error);
    return {};
  }
}

export async function fetchTokenSolTracker(tokenAddress: string) {
  try {
    const BASE_URL = 'https://data.solanatracker.io';
    const API_KEY = CONFIG.SOLANA_TRACKER_API_KEY || '';
    const response = await axios.get(`${BASE_URL}/tokens/${tokenAddress}`, {
      headers: {
        'x-api-key': API_KEY,
        'Content-Type': 'application/json',
      },
    });
    return response.data;
  } catch (error) {
    console.error(`Error fetching token details from SolanaTracker for ${tokenAddress}:`, error);
    return null;
  }
}

export async function fetchTokenHelius(tokenAddress: string): Promise<TokenData | null> {
  try {
    const helius = await getHeliusSDK();
    const response = await helius.rpc.getAsset({
      id: tokenAddress,
      displayOptions: {
        showCollectionMetadata: false,
      },
    });

    return {
      name: response?.content?.metadata?.name || response?.token_info?.symbol || 'Unknown',
      symbol: response?.token_info?.symbol || '',
      decimals: response?.token_info?.decimals || 0,
      price: response?.token_info?.price_info?.price_per_token || 0,
    };
  } catch (error) {
    console.error(`Error fetching token details from SolanaTracker for ${tokenAddress}:`, error);
    return null;
  }
}

export async function fetchBalanceRPC(
  userWalletAddress: string,
  tokenMintAddress: string
): Promise<string | null> {
  try {
    const connection = getHeliusConnection();
    const tokenAccount = await getTokenAccount(userWalletAddress, tokenMintAddress);

    if (!tokenAccount) {
      console.warn('Token account does not exist.');
      return null;
    }

    const tokenAccountInfo = await connection.getParsedAccountInfo(new PublicKey(tokenAccount));
    const parsed = (tokenAccountInfo.value?.data as ParsedAccountData)?.parsed;

    if (!parsed) return null;

    const balance = parsed.info?.tokenAmount?.uiAmountString;

    return balance || null;
  } catch (error) {
    console.error(`Error fetching token balance for ${tokenMintAddress}:`, error);
    return null;
  }
}

export async function getTokenAccount(userWalletAddress: string, tokenMintAddress: string) {
  const walletPublicKey = new PublicKey(userWalletAddress);
  const mintPublicKey = new PublicKey(tokenMintAddress);
  const associatedTokenAddress = await getAssociatedTokenAddress(mintPublicKey, walletPublicKey);
  return associatedTokenAddress.toBase58();
}

export async function fetchMultipleTokensSolTracker(tokenAddresses: string[]) {
  const results: Record<string, any> = {};
  const requests = tokenAddresses.map(address => fetchTokenSolTracker(address));
  const responses = await Promise.all(requests.map(p => p.catch((): null => null)));
  tokenAddresses.forEach((address, index) => {
    results[address] = responses[index];
  });

  return results;
}

/**
 * Fetches token balances for a wallet address from SolanaTracker
 * @param walletAddress The wallet address to fetch token balances for
 * @returns Token balance data or null if there was an error
 */
export async function fetchTokenBalanceSolTracker(walletAddress: string) {
  try {
    const BASE_URL = 'https://data.solanatracker.io';
    const API_KEY = CONFIG.SOLANA_TRACKER_API_KEY || '';

    const response = await axios.get(`${BASE_URL}/wallet/${walletAddress}`, {
      headers: {
        'x-api-key': API_KEY,
        'Content-Type': 'application/json',
      },
    });

    return response.data;
  } catch (error) {
    console.error(
      `Error fetching token balances from SolanaTracker for wallet ${walletAddress}:`,
      error
    );
    return null;
  }
}

export async function fetchTokenJup(tokenAddress: string) {
  const JUPITER_API_KEY = CONFIG.JUPITER_API_KEY || '';
  const jupiterHeaders = {
    'Content-Type': 'application/json',
    'x-api-key': JUPITER_API_KEY,
  };
  const response = await axios.get(`https://api.jup.ag/tokens/v1/token/${tokenAddress}`, {
    headers: jupiterHeaders,
  });
  return response.data;
}

export async function fetchTokenBalanceKit(mintAddress: string, ownerAddress: string) {
  // Add validation for input addresses
  if (!mintAddress || typeof mintAddress !== 'string' || mintAddress.trim() === '') {
    console.error('Invalid mint address provided:', mintAddress);
    return { amount: '0', decimals: 9 };
  }

  if (!ownerAddress || typeof ownerAddress !== 'string' || ownerAddress.trim() === '') {
    console.error('Invalid owner address provided:', ownerAddress);
    return { amount: '0', decimals: 9 };
  }

  const rpcUrl = getHeliusRpcUrl();
  if (!rpcUrl) {
    console.error('No RPC URL available');
    return { amount: '0', decimals: 9 };
  }

  try {
    const solanaRpc = createSolanaRpc(rpcUrl);

    // Use try/catch for address parsing to handle invalid addresses
    let ownerPublicKey, mintAccount;
    try {
      ownerPublicKey = address(ownerAddress);
      mintAccount = address(mintAddress);
    } catch (error) {
      console.error('Invalid address format:', error);
      return { amount: '0', decimals: 9 };
    }

    // Add timeout to getTokenAccountsByOwner call
    const timeoutPromise = new Promise<any>((_, reject) =>
      setTimeout(() => reject(new Error('RPC request timed out')), 10000)
    );

    const accountsPromise = solanaRpc
      .getTokenAccountsByOwner(ownerPublicKey, { mint: mintAccount }, { encoding: 'jsonParsed' })
      .send();

    const tokenAccounts: any = await Promise.race([accountsPromise, timeoutPromise]);

    // Check if token accounts exist
    if (!tokenAccounts.value || tokenAccounts.value.length === 0) {
      return { amount: '0', decimals: 9 };
    }

    try {
      const tokenBalance = tokenAccounts.value[0].account.data.parsed.info.tokenAmount.amount;
      const tokenDecimals = tokenAccounts.value[0].account.data.parsed.info.tokenAmount.decimals;
      return { amount: tokenBalance, decimals: tokenDecimals };
    } catch (parseError) {
      console.error('Error parsing token account data:', parseError);
      return { amount: '0', decimals: 9 };
    }
  } catch (error) {
    console.error(`Error fetching token balance for ${mintAddress}:`, error);
    return { amount: '0', decimals: 9 };
  }
}

export async function fetchSolanaBalanceKit(ownerAddress: string) {
  // Add validation for owner address
  if (!ownerAddress || typeof ownerAddress !== 'string' || ownerAddress.trim() === '') {
    console.error('Invalid owner address provided:', ownerAddress);
    return { balance: 0 };
  }

  const rpcUrl = getHeliusRpcUrl();
  if (!rpcUrl) {
    console.error('No RPC URL available');
    return { balance: 0 };
  }

  try {
    const solanaRpc = createSolanaRpc(rpcUrl);

    // Use try/catch for address parsing to handle invalid addresses
    let ownerPublicKey;
    try {
      ownerPublicKey = address(ownerAddress);
    } catch (error) {
      console.error('Invalid address format:', {
        address: ownerAddress,
        error,
      });
      return { balance: 0 };
    }

    // Add timeout to getBalance call
    const timeoutPromise = new Promise<any>((_, reject) =>
      setTimeout(() => reject(new Error('RPC request timed out')), 10000)
    );

    const balancePromise = solanaRpc.getBalance(ownerPublicKey).send();
    const balanceResponse: any = await Promise.race([balancePromise, timeoutPromise]);

    const solanaBalance = Number(balanceResponse.value) / LAMPORTS_PER_SOL;
    return { balance: solanaBalance };
  } catch (error) {
    console.error(`Error fetching SOL balance for ${ownerAddress}:`, error);
    return { balance: 0 };
  }
}

export default {
  fetchMultipleTokenDetails,
  fetchTokenSolTracker,
  fetchMultipleTokensSolTracker,
  fetchTokenBalanceSolTracker,
  fetchTokenBalanceKit,
  fetchSolanaBalanceKit,
};
