/**
 * Priority Fee Service
 * Manages dynamic priority fees for Solana transactions
 */

import { Connection } from '@solana/web3.js';
import { config } from '../../../core/config';

/**
 * Priority levels for transactions
 */
export enum PriorityLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  VERY_HIGH = 'VERY_HIGH',
  ABSURD = 'ABSURD',
}

/**
 * QuickNode priority fee response
 */
interface PriorityFeeEstimateResponse {
  jsonrpc: string;
  id: number;
  result: {
    context: {
      slot: number;
    };
    per_compute_unit: {
      extreme: number;
      high: number;
      medium: number;
      low: number;
      percentiles: Record<string, number>;
    };
    per_transaction: {
      extreme: number;
      high: number;
      medium: number;
      low: number;
      percentiles: Record<string, number>;
    };
    recommended: number;
  };
}

/**
 * Default reference account for fee estimation (Meteora)
 */
const DEFAULT_REFERENCE_ACCOUNT = 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo';

/**
 * Priority Fee Service
 * Provides dynamic fee estimation for optimal transaction processing
 */
export class PriorityFeeService {
  private static instance: PriorityFeeService;
  private quicknodeEndpoint: string;

  private constructor() {
    const apiKey = config.externalApis.quicknode.apiKey;
    if (!apiKey) {
      console.warn('QuickNode API key not configured. Priority fee estimation may be limited.');
      this.quicknodeEndpoint = '';
    } else {
      this.quicknodeEndpoint = `https://rough-greatest-dust.solana-mainnet.quiknode.pro/${apiKey}/`;
    }
  }

  /**
   * Get singleton instance
   */
  public static getInstance(): PriorityFeeService {
    if (!PriorityFeeService.instance) {
      PriorityFeeService.instance = new PriorityFeeService();
    }
    return PriorityFeeService.instance;
  }

  /**
   * Get default priority fee based on level
   */
  public getDefaultFee(level: PriorityLevel): number {
    switch (level) {
      case PriorityLevel.LOW:
        return 25_000; // 0.000025 SOL

      case PriorityLevel.MEDIUM:
        return 50_000; // 0.00005 SOL

      case PriorityLevel.HIGH:
        return 100_000; // 0.0001 SOL

      case PriorityLevel.VERY_HIGH:
        return 200_000; // 0.0002 SOL

      case PriorityLevel.ABSURD:
        return 300_000; // 0.0003 SOL

      default:
        return 50_000;
    }
  }

  /**
   * Get general priority fee estimate (not transaction-specific)
   */
  public async getGeneralFeeEstimate(
    referenceAccount: string = DEFAULT_REFERENCE_ACCOUNT
  ): Promise<PriorityFeeEstimateResponse | null> {
    if (!this.quicknodeEndpoint) {
      console.warn('QuickNode not configured, using default fees');
      return null;
    }

    try {
      const response = await fetch(this.quicknodeEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'qn_estimatePriorityFees',
          params: {
            last_n_blocks: 100,
            account: referenceAccount,
            api_version: 2,
          },
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching general priority fee:', error);
      return null;
    }
  }

  /**
   * Get recommended fee from estimate response
   */
  public getRecommendedFee(
    estimate: PriorityFeeEstimateResponse | null,
    level: PriorityLevel = PriorityLevel.MEDIUM
  ): number {
    if (!estimate) {
      return this.getDefaultFee(level);
    }

    try {
      const { per_compute_unit } = estimate.result;

      switch (level) {
        case PriorityLevel.LOW:
          return Math.max(per_compute_unit.low, this.getDefaultFee(PriorityLevel.LOW));

        case PriorityLevel.MEDIUM:
          return Math.max(per_compute_unit.medium, this.getDefaultFee(PriorityLevel.MEDIUM));

        case PriorityLevel.HIGH:
          return Math.max(per_compute_unit.high, this.getDefaultFee(PriorityLevel.HIGH));

        case PriorityLevel.VERY_HIGH:
          return Math.max(per_compute_unit.extreme, this.getDefaultFee(PriorityLevel.VERY_HIGH));

        case PriorityLevel.ABSURD:
          return Math.max(
            per_compute_unit.extreme * 1.5,
            this.getDefaultFee(PriorityLevel.ABSURD)
          );

        default:
          return estimate.result.recommended || this.getDefaultFee(level);
      }
    } catch (error) {
      console.error('Error parsing fee estimate:', error);
      return this.getDefaultFee(level);
    }
  }

  /**
   * Get priority fee for transaction
   */
  public async getPriorityFeeForTransaction(
    priorityLevel: PriorityLevel = PriorityLevel.MEDIUM
  ): Promise<number> {
    try {
      const estimate = await this.getGeneralFeeEstimate();
      return this.getRecommendedFee(estimate, priorityLevel);
    } catch (error) {
      console.error('Error getting priority fee:', error);
      return this.getDefaultFee(priorityLevel);
    }
  }

  /**
   * Get priority fee estimate from connection (Helius-specific)
   */
  public async getHeliusFeeEstimate(
    connection: Connection,
    serializedTransaction: string,
    priorityLevel: string = 'High'
  ): Promise<number> {
    try {
      const response = await fetch(connection.rpcEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: '1',
          method: 'getPriorityFeeEstimate',
          params: [
            {
              transaction: serializedTransaction,
              options: {
                priorityLevel: priorityLevel,
                recommended: true,
              },
            },
          ],
        }),
      });

      const result = await response.json();

      if (result.error) {
        throw new Error(`Fee estimation failed: ${JSON.stringify(result.error)}`);
      }

      return result.result.priorityFeeEstimate;
    } catch (error) {
      console.error('Error getting Helius fee estimate:', error);
      return this.getDefaultFee(PriorityLevel.HIGH);
    }
  }

  /**
   * Calculate fee with multiplier for retries
   */
  public calculateRetryFee(baseFee: number, retryCount: number, multiplier: number = 1.5): number {
    return Math.floor(baseFee * Math.pow(multiplier, retryCount));
  }
}

// Export singleton instance and convenience functions
export const priorityFeeService = PriorityFeeService.getInstance();

export const getPriorityFee = (level?: PriorityLevel) =>
  priorityFeeService.getPriorityFeeForTransaction(level);

export const getDefaultPriorityFee = (level: PriorityLevel) =>
  priorityFeeService.getDefaultFee(level);

