/**
 * Queue System Type Definitions
 * Types for BullMQ job processing
 */

import { Job } from 'bullmq';
import { Telegraf } from 'telegraf';

/**
 * Base job data interface
 */
export interface BaseJobData {
  userId: number;
  telegramId: number;
  timestamp: number;
}

/**
 * LP creation job data
 */
export interface LPCreateJobData extends BaseJobData {
  poolAddress: string;
  positionAddress: string;
  amountX: string;
  amountY: string;
  lowerBinId: number;
  upperBinId: number;
  traderAddress: string;
  maxInvestmentAmount?: number;
}

/**
 * LP removal job data
 */
export interface LPRemoveJobData extends BaseJobData {
  poolAddress: string;
  positionAddress: string;
  removePercentage: number; // 0-100
}

/**
 * LP rebalance job data
 */
export interface LPRebalanceJobData extends BaseJobData {
  poolAddress: string;
  positionAddress: string;
  newLowerBinId: number;
  newUpperBinId: number;
}

/**
 * Token buy/sell job data
 */
export interface TokenTradeJobData extends BaseJobData {
  inputMint: string;
  outputMint: string;
  amount: string;
  slippageBps: number;
}

/**
 * Position fetch job data
 */
export interface PositionFetchJobData extends BaseJobData {
  positionAddress: string;
  poolAddress: string;
}

/**
 * Position refresh job data
 */
export interface PositionRefreshJobData extends BaseJobData {
  // Refresh all positions or specific ones
  positionAddresses?: string[];
}

/**
 * Transaction processing job data
 */
export interface TransactionProcessJobData extends BaseJobData {
  signature: string;
  transactionData: any;
}

/**
 * PnL card generation job data
 */
export interface PnLCardJobData extends BaseJobData {
  positionId: number;
}

/**
 * Job result interface
 */
export interface JobResult<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  timestamp: number;
}

/**
 * Queue processing context
 */
export interface QueueContext {
  bot: Telegraf;
  job: Job;
}

/**
 * Task handler function type
 */
export type TaskHandler<T extends BaseJobData = BaseJobData, R = any> = (
  data: T,
  context: QueueContext
) => Promise<JobResult<R>>;

