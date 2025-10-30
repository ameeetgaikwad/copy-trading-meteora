/**
 * Token Balances Helper
 *
 * Utilities for fetching and managing token balances for users.
 */

import { Connection, PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';

// Interface for token balance information
export interface TokenBalance {
  mint: string;
  address: string;
  amount: string;
  decimals: number;
  uiAmount: string;
  owner: string;
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_DECIMALS = 9;

function createSolBalance(walletAddress: string, balance: number): TokenBalance {
  return {
    mint: SOL_MINT,
    address: walletAddress,
    amount: balance.toString(),
    decimals: SOL_DECIMALS,
    uiAmount: (balance / 1e9).toString(),
    owner: walletAddress,
  };
}

function parseTokenAccount(account: any, walletAddress: string): TokenBalance {
  const parsedInfo = account.account.data.parsed.info;
  const tokenBalance = parsedInfo.tokenAmount;

  return {
    mint: parsedInfo.mint,
    address: account.pubkey.toString(),
    amount: tokenBalance.amount,
    decimals: tokenBalance.decimals,
    uiAmount: tokenBalance.uiAmountString,
    owner: walletAddress,
  };
}

/**
 * Get all token balances for a wallet
 *
 * @param connection Solana connection
 * @param walletAddress Wallet public key as string
 * @returns Array of token balances
 */
export async function getTokenBalances(
  connection: Connection,
  walletAddress: string
): Promise<TokenBalance[]> {
  try {
    const pubKey = new PublicKey(walletAddress);
    
    const [solBalance, tokenAccounts] = await Promise.all([
      connection.getBalance(pubKey),
      connection.getParsedTokenAccountsByOwner(pubKey, { programId: TOKEN_PROGRAM_ID })
    ]);

    const balances = [createSolBalance(walletAddress, solBalance)];
    const tokenBalances = tokenAccounts.value.map(account => 
      parseTokenAccount(account, walletAddress)
    );

    return [...balances, ...tokenBalances];
  } catch (error) {
    console.error('Error fetching token balances:', error);
    return [];
  }
}

/**
 * Get SOL balance for a wallet
 *
 * @param connection Solana connection
 * @param walletAddress Wallet public key as string
 * @returns SOL balance in lamports
 */
export async function getSolBalance(
  connection: Connection,
  walletAddress: string
): Promise<number> {
  try {
    const pubKey = new PublicKey(walletAddress);
    return await connection.getBalance(pubKey);
  } catch (error) {
    console.error('Error fetching SOL balance:', error);
    return 0;
  }
}

/**
 * Get balance for a specific token
 *
 * @param connection Solana connection
 * @param walletAddress Wallet public key as string
 * @param mintAddress Token mint address
 * @returns Token balance or null if not found
 */
export async function getTokenBalance(
  connection: Connection,
  walletAddress: string,
  mintAddress: string
): Promise<TokenBalance | null> {
  try {
    if (mintAddress === SOL_MINT) {
      const solBalance = await getSolBalance(connection, walletAddress);
      return createSolBalance(walletAddress, solBalance);
    }

    const tokenBalances = await getTokenBalances(connection, walletAddress);
    return tokenBalances.find(b => b.mint === mintAddress) || null;
  } catch (error) {
    console.error('Error fetching specific token balance:', error);
    return null;
  }
}

/**
 * Checks if a wallet has sufficient token balance
 *
 * @param connection Solana connection
 * @param walletAddress Wallet public key as string
 * @param mintAddress Token mint address
 * @param requiredAmount Required token amount (as UI amount)
 * @returns Whether the wallet has sufficient balance
 */
export async function hasSufficientTokenBalance(
  connection: Connection,
  walletAddress: string,
  mintAddress: string,
  requiredAmount: number
): Promise<boolean> {
  try {
    if (mintAddress === SOL_MINT) {
      const solBalanceInLamports = await getSolBalance(connection, walletAddress);
      const solBalanceInSol = solBalanceInLamports / 1e9;
      return solBalanceInSol >= requiredAmount;
    }

    const tokenBalance = await getTokenBalance(connection, walletAddress, mintAddress);
    if (!tokenBalance) return 0 >= requiredAmount;

    const balance = parseFloat(tokenBalance.uiAmount);
    return balance >= requiredAmount;
  } catch (error) {
    console.error('Error checking token balance sufficiency:', error);
    return false;
  }
}
