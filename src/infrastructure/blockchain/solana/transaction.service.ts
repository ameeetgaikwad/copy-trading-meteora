/**
 * Transaction Service
 * Service for sending and managing Solana transactions
 */

import {
  Connection,
  Transaction,
  VersionedTransaction,
  Keypair,
  TransactionSignature,
  SendOptions,
} from '@solana/web3.js';
import { TransactionResult } from '../../../core/types/blockchain.types';
import { getSolanaConnection } from './connection.manager';
import { priorityFeeService, PriorityLevel } from './priority-fee.service';
import {
  SOLANA_NETWORK,
  PRIORITY_FEES,
} from '../../../core/constants';

/**
 * Transaction send configuration
 */
export interface TransactionSendConfig {
  maxRetries?: number;
  initialPriorityLevel?: PriorityLevel;
  skipPreflight?: boolean;
  commitment?: 'processed' | 'confirmed' | 'finalized';
}

/**
 * Transaction Service
 * Provides methods for sending transactions with retry logic
 */
export class TransactionService {
  private static instance: TransactionService;
  private connection: Connection;

  private constructor() {
    this.connection = getSolanaConnection();
  }

  /**
   * Get singleton instance
   */
  public static getInstance(): TransactionService {
    if (!TransactionService.instance) {
      TransactionService.instance = new TransactionService();
    }
    return TransactionService.instance;
  }

  /**
   * Send a transaction with retry logic
   */
  public async sendTransaction(
    transaction: Transaction | VersionedTransaction,
    signers: Keypair[],
    config: TransactionSendConfig = {}
  ): Promise<TransactionResult> {
    const {
      maxRetries = SOLANA_NETWORK.MAX_RETRIES,
      initialPriorityLevel = PriorityLevel.MEDIUM,
      skipPreflight = false,
      commitment = SOLANA_NETWORK.COMMITMENT,
    } = config;

    let lastError: Error | null = null;
    let currentPriorityFee = await priorityFeeService.getPriorityFeeForTransaction(
      initialPriorityLevel
    );

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        console.log(`Transaction attempt ${attempt + 1}/${maxRetries}`);

        // Sign the transaction
        if (transaction instanceof Transaction) {
          transaction.feePayer = signers[0].publicKey;
          transaction.recentBlockhash = (
            await this.connection.getLatestBlockhash()
          ).blockhash;
          transaction.sign(...signers);
        }

        // Send options
        const sendOptions: SendOptions = {
          skipPreflight,
          preflightCommitment: commitment,
          maxRetries: 0, // We handle retries ourselves
        };

        // Send the transaction
        const signature = await this.connection.sendRawTransaction(
          transaction instanceof Transaction
            ? transaction.serialize()
            : transaction.serialize(),
          sendOptions
        );

        console.log(`Transaction sent: ${signature}`);

        // Wait for confirmation
        const confirmation = await this.connection.confirmTransaction(
          signature,
          commitment
        );

        if (confirmation.value.err) {
          throw new Error(`Transaction failed: ${JSON.stringify(confirmation.value.err)}`);
        }

        console.log(`✅ Transaction confirmed: ${signature}`);

        return {
          signature,
          success: true,
        };
      } catch (error: any) {
        lastError = error;
        console.error(`Attempt ${attempt + 1} failed:`, error.message);

        // Calculate new priority fee for next attempt
        if (attempt < maxRetries - 1) {
          currentPriorityFee = priorityFeeService.calculateRetryFee(
            currentPriorityFee,
            attempt + 1
          );
          
          // Wait before retrying
          await this.delay(Math.min(2000 * (attempt + 1), 10000));
        }
      }
    }

    return {
      signature: '',
      success: false,
      error: lastError?.message || 'Transaction failed after all retries',
    };
  }

  /**
   * Poll for transaction confirmation
   */
  public async pollTransactionStatus(
    signature: TransactionSignature,
    timeoutMs: number = SOLANA_NETWORK.CONFIRMATION_TIMEOUT_MS
  ): Promise<boolean> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeoutMs) {
      try {
        const status = await this.connection.getSignatureStatus(signature);

        if (status?.value && !status.value.err) {
          return true;
        }

        if (status?.value?.err) {
          console.error('Transaction failed:', status.value.err);
          return false;
        }
      } catch (error) {
        console.error('Error polling transaction status:', error);
      }

      await this.delay(500);
    }

    return false;
  }

  /**
   * Get transaction details
   */
  public async getTransaction(signature: TransactionSignature) {
    try {
      return await this.connection.getTransaction(signature, {
        maxSupportedTransactionVersion: 0,
      });
    } catch (error) {
      console.error('Error fetching transaction:', error);
      return null;
    }
  }

  /**
   * Utility delay function
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Export singleton instance and convenience functions
export const transactionService = TransactionService.getInstance();

export const sendTransaction = (
  transaction: Transaction | VersionedTransaction,
  signers: Keypair[],
  config?: TransactionSendConfig
) => transactionService.sendTransaction(transaction, signers, config);

