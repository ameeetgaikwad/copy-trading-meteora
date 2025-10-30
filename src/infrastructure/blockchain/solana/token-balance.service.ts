/**
 * Token Balance Service
 * Service for fetching and managing token balances on Solana
 */

import { Connection, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddress, getAccount } from '@solana/spl-token';
import { TokenBalance, TokenInfo } from '../../../core/types/blockchain.types';
import { getSolanaConnection } from './connection.manager';
import { SOL_MINT_ADDRESS, LAMPORTS_PER_SOL } from '../../../core/constants';

/**
 * Token Balance Service
 * Provides methods for fetching token balances
 */
export class TokenBalanceService {
  private static instance: TokenBalanceService;
  private connection: Connection;

  private constructor() {
    this.connection = getSolanaConnection();
  }

  /**
   * Get singleton instance
   */
  public static getInstance(): TokenBalanceService {
    if (!TokenBalanceService.instance) {
      TokenBalanceService.instance = new TokenBalanceService();
    }
    return TokenBalanceService.instance;
  }

  /**
   * Get SOL balance for an address
   */
  public async getSolBalance(address: string): Promise<number> {
    try {
      const publicKey = new PublicKey(address);
      const balance = await this.connection.getBalance(publicKey);
      return balance / LAMPORTS_PER_SOL;
    } catch (error) {
      console.error('Error getting SOL balance:', error);
      return 0;
    }
  }

  /**
   * Get SPL token balance for an address
   */
  public async getTokenBalance(
    walletAddress: string,
    mintAddress: string
  ): Promise<TokenBalance | null> {
    try {
      const walletPublicKey = new PublicKey(walletAddress);
      const mintPublicKey = new PublicKey(mintAddress);

      // Get associated token account
      const tokenAccount = await getAssociatedTokenAddress(
        mintPublicKey,
        walletPublicKey
      );

      try {
        const accountInfo = await getAccount(this.connection, tokenAccount);

        return {
          mint: mintAddress,
          amount: accountInfo.amount.toString(),
          decimals: 0, // Will be fetched separately if needed
          uiAmount: Number(accountInfo.amount),
          uiAmountString: accountInfo.amount.toString(),
        };
      } catch (error) {
        // Token account doesn't exist, return zero balance
        return {
          mint: mintAddress,
          amount: '0',
          decimals: 0,
          uiAmount: 0,
          uiAmountString: '0',
        };
      }
    } catch (error) {
      console.error('Error getting token balance:', error);
      return null;
    }
  }

  /**
   * Get all token balances for a wallet
   */
  public async getAllTokenBalances(walletAddress: string): Promise<TokenBalance[]> {
    try {
      const publicKey = new PublicKey(walletAddress);
      const tokenAccounts = await this.connection.getParsedTokenAccountsByOwner(
        publicKey,
        { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') }
      );

      const balances: TokenBalance[] = [];

      for (const { account } of tokenAccounts.value) {
        const parsedInfo = account.data.parsed.info;
        
        balances.push({
          mint: parsedInfo.mint,
          amount: parsedInfo.tokenAmount.amount,
          decimals: parsedInfo.tokenAmount.decimals,
          uiAmount: parsedInfo.tokenAmount.uiAmount,
          uiAmountString: parsedInfo.tokenAmount.uiAmountString,
        });
      }

      return balances;
    } catch (error) {
      console.error('Error getting all token balances:', error);
      return [];
    }
  }

  /**
   * Check if a wallet has sufficient balance
   */
  public async hasSufficientBalance(
    walletAddress: string,
    mintAddress: string,
    requiredAmount: number
  ): Promise<boolean> {
    try {
      if (mintAddress === SOL_MINT_ADDRESS) {
        const solBalance = await this.getSolBalance(walletAddress);
        return solBalance >= requiredAmount;
      } else {
        const balance = await this.getTokenBalance(walletAddress, mintAddress);
        return balance ? balance.uiAmount >= requiredAmount : false;
      }
    } catch (error) {
      console.error('Error checking balance:', error);
      return false;
    }
  }
}

// Export singleton instance and convenience functions
export const tokenBalanceService = TokenBalanceService.getInstance();

export const getSolBalance = (address: string) =>
  tokenBalanceService.getSolBalance(address);

export const getTokenBalance = (walletAddress: string, mintAddress: string) =>
  tokenBalanceService.getTokenBalance(walletAddress, mintAddress);

export const getAllTokenBalances = (walletAddress: string) =>
  tokenBalanceService.getAllTokenBalances(walletAddress);

