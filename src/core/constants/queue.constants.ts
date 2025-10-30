/**
 * Queue System Constants
 * Configuration for BullMQ task queues
 */

/**
 * Queue names
 */
export const QUEUE_NAMES = {
  LP_CREATE: 'lp-create-queue',
  LP_REMOVE: 'lp-remove-queue',
  LP_REBALANCE: 'lp-rebalance-queue',
  TOKEN_BUY: 'token-buy-queue',
  TOKEN_SELL: 'token-sell-queue',
  POSITION_FETCH: 'position-fetch-queue',
  POSITION_REFRESH: 'position-refresh-queue',
  TRANSACTION_PROCESS: 'transaction-process-queue',
  PNL_CARD: 'pnl-card-queue',
} as const;

/**
 * Queue processing configuration
 */
export const QUEUE_CONFIG = {
  CONCURRENT_JOBS: 10,
  MAX_ATTEMPTS: 3,
  BACKOFF_DELAY_MS: 5000, // Initial backoff delay
  BACKOFF_TYPE: 'exponential' as const,
  JOB_TIMEOUT_MS: 300000, // 5 minutes
} as const;

/**
 * Queue job priorities
 */
export const JOB_PRIORITIES = {
  CRITICAL: 1,
  HIGH: 5,
  NORMAL: 10,
  LOW: 15,
} as const;

