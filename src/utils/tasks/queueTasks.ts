// Define global position data mapping type
declare global {
  var positionDataMapping: Map<string, any>;
}

import { Queue, Worker, Job, QueueEvents, JobsOptions } from 'bullmq';
import Redis from 'ioredis';
import { v4 as uuidv4 } from 'uuid';
import { handlePositionRefreshTask, PositionRefreshPayload } from './handlePositionRefreshTask';
import { handleLpCreateTask, LpCreatePayload } from './handleLpCreateTask';
import { handleLpRemoveTask, LpRemovePayload } from './handleLpRemoveTask';
import { handleTokenBuyTask, TokenBuyPayload } from './handleTokenBuyTask';
import { handleTokenSellTask, TokenSellPayload } from './handleTokenSellTask';
import { handlePositionFetchTask, PositionFetchPayload } from './handlePositionFetchTask';
import {
  handleTransactionProcessTask,
  TransactionProcessPayload,
} from './handleTransactionProcessTask';
import { handlePnlCardTask, PnlCardPayload } from './handlePnlCardTask';
import { PublicKey } from '@solana/web3.js';
import { getQuickNodeConnection } from '../../solana/connection';
import { getUserWalletByTelegramId } from '../../services/userService';
import { handleMeteoraLiquidityAction } from '../../actions/handleMeteoraLiquidityAction';
import { CONFIG } from '../../configs/config';

// Create Redis client for BullMQ
let redisClient: Redis;

// Attempt to connect to Redis
try {
  redisClient = new Redis(CONFIG.REDIS_URL, {
    tls: {},
    maxRetriesPerRequest: null,
  });
  console.log('Redis client created with URL');
} catch (error) {
  console.error('Error creating Redis client with URL:', error);
  throw new Error('Failed to connect to Redis. Please check your REDIS_URL environment variable.');
}

// Set up Redis error handling
redisClient.on('error', err => {
  console.error('Redis client error in queueTasks:', err);
});

redisClient.on('connect', () => {
  console.log('Redis client connected in queueTasks');
});

// Define task types for better type safety
export enum TaskType {
  POSITION_REFRESH = 'position_refresh',
  LP_CREATE = 'lp_create',
  LP_REMOVE = 'lp_remove',
  TOKEN_BUY = 'token_buy',
  TOKEN_SELL = 'token_sell',
  POSITION_FETCH = 'position_fetch',
  TRANSACTION_PROCESS = 'transaction_process',
  LIQUIDITY_ACTION = 'liquidity_action',
  LP_REBALANCE = 'lp_rebalance',
  PNL_CARD = 'pnl_card',
}

// Store queue instances
const queues: Record<string, Queue> = {};

// Create queues for each task type
Object.values(TaskType).forEach(taskType => {
  queues[taskType] = new Queue(taskType, {
    connection: redisClient,
    defaultJobOptions: {
      attempts: 1,
      backoff: {
        type: 'exponential',
        delay: 1000,
      },
      removeOnComplete: 100, // Keep last 100 completed jobs
      removeOnFail: 200, // Keep last 200 failed jobs
    },
  });
});

// Create workers for each task type
const workers: Worker[] = [];

// Position refresh worker
workers.push(
  new Worker(
    TaskType.POSITION_REFRESH,
    async (job: Job<PositionRefreshPayload>) => {
      console.log(`Processing ${TaskType.POSITION_REFRESH} job ${job.id}`);
      return await handlePositionRefreshTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 10, // Process up to 10 jobs concurrently
      lockDuration: 30000, // 30 seconds lock
    }
  )
);

// LP create worker
workers.push(
  new Worker(
    TaskType.LP_CREATE,
    async (job: Job<LpCreatePayload>) => {
      console.log(`Processing ${TaskType.LP_CREATE} job ${job.id}`);
      return await handleLpCreateTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 5, // Process up to 5 jobs concurrently
      lockDuration: 60000, // 60 seconds lock (LP creation can take longer)
    }
  )
);

// LP remove worker
workers.push(
  new Worker(
    TaskType.LP_REMOVE,
    async (job: Job<LpRemovePayload>) => {
      console.log(`Processing ${TaskType.LP_REMOVE} job ${job.id}`);
      return await handleLpRemoveTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 5, // Process up to 5 jobs concurrently
      lockDuration: 60000, // 60 seconds lock
    }
  )
);

// Token buy worker
workers.push(
  new Worker(
    TaskType.TOKEN_BUY,
    async (job: Job<TokenBuyPayload>) => {
      console.log(`Processing ${TaskType.TOKEN_BUY} job ${job.id}`);
      return await handleTokenBuyTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 10, // Process up to 10 jobs concurrently
      lockDuration: 30000, // 30 seconds lock
    }
  )
);

// Token sell worker
workers.push(
  new Worker(
    TaskType.TOKEN_SELL,
    async (job: Job<TokenSellPayload>) => {
      console.log(`Processing ${TaskType.TOKEN_SELL} job ${job.id}`);
      return await handleTokenSellTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 10, // Process up to 10 jobs concurrently
      lockDuration: 30000, // 30 seconds lock
    }
  )
);

// Position fetch worker
workers.push(
  new Worker(
    TaskType.POSITION_FETCH,
    async (job: Job<PositionFetchPayload>) => {
      console.log(`Processing ${TaskType.POSITION_FETCH} job ${job.id}`);
      return await handlePositionFetchTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 10, // Process up to 10 jobs concurrently
      lockDuration: 30000, // 30 seconds lock
    }
  )
);

// Transaction process worker
workers.push(
  new Worker(
    TaskType.TRANSACTION_PROCESS,
    async (job: Job<TransactionProcessPayload>) => {
      console.log(`Processing ${TaskType.TRANSACTION_PROCESS} job ${job.id}`);
      return await handleTransactionProcessTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 10, // Process up to 10 jobs concurrently
      lockDuration: 30000, // 30 seconds lock
    }
  )
);

// Liquidity action worker
workers.push(
  new Worker(
    TaskType.LIQUIDITY_ACTION,
    async (job: Job) => {
      console.log(`Processing ${TaskType.LIQUIDITY_ACTION} job ${job.id}`);
      let txSignature = null;

      try {
        // Get the job payload
        const payload = job.data;
        console.log(`Processing job payload:`, payload);
        const connection = getQuickNodeConnection();

        // Get user wallet from telegram ID
        const userWallet = await getUserWalletByTelegramId(Number(payload.telegramId));

        if (!userWallet) {
          throw new Error(`User ${payload.telegramId} has no wallet information`);
        }

        // Set additional parameters for copy LP operations
        const sourcePositionAddress = payload.originalPositionAddress || null;
        if (sourcePositionAddress) {
          console.log(`Using source position address for copy-LP: ${sourcePositionAddress}`);
          payload.decodedTx.originalPositionAddress = sourcePositionAddress;
        }

        // Execute the blockchain transaction and wait for the result
        console.log(`Executing blockchain transaction for job ${job.id}...`);
        txSignature = await handleMeteoraLiquidityAction(
          connection,
          payload.decodedTx,
          payload.userId,
          new PublicKey(userWallet),
          payload.telegramId
        );

        if (!txSignature) {
          throw new Error('Transaction failed - no signature returned');
        }

        console.log(`Transaction completed with signature: ${txSignature}`);

        // Call the callback directly to trigger the notification
        await triggerJobCallback(job.id, {
          id: job.id,
          userId: payload.userId,
          task: 'LIQUIDITY_ACTION',
          payload: payload, // Preserve the full original payload
          status: 'completed',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          result: {
            success: true,
            txSignature: txSignature,
          },
        });

        // Return the transaction result
        return { success: true, txSignature };
      } catch (error) {
        console.error(`Error processing liquidity action for job ${job.id}:`, error);

        // If we have an error but already got a txSignature, still return success
        if (txSignature) {
          console.log(
            `Returning success despite error because we have a transaction signature: ${txSignature}`
          );

          // Trigger callback with the signature we have
          await triggerJobCallback(job.id, {
            id: job.id,
            userId: job.data.userId,
            task: 'LIQUIDITY_ACTION',
            payload: job.data, // Preserve the full original payload
            status: 'completed',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            result: {
              success: true,
              txSignature: txSignature,
            },
          });

          return { success: true, txSignature };
        }

        // Trigger callback with failure
        await triggerJobCallback(job.id, {
          id: job.id,
          userId: job.data.userId,
          task: 'LIQUIDITY_ACTION',
          payload: job.data, // Preserve the full original payload
          status: 'failed',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          error: error instanceof Error ? error.message : String(error),
        });

        throw error;
      }
    },
    {
      connection: redisClient,
      concurrency: 5,
      lockDuration: 60000,
    }
  )
);

// LP rebalance worker
workers.push(
  new Worker(
    TaskType.LP_REBALANCE,
    async (job: Job) => {
      console.log(`Processing ${TaskType.LP_REBALANCE} job ${job.id}`);
      const { handleLpRebalanceTask } = require('./handleLpRebalanceTask');
      return await handleLpRebalanceTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 5,
      lockDuration: 120000, // 120 seconds lock (rebalancing can take longer)
    }
  )
);

// PnL card worker
workers.push(
  new Worker(
    TaskType.PNL_CARD,
    async (job: Job<PnlCardPayload>) => {
      console.log(`Processing ${TaskType.PNL_CARD} job ${job.id}`);
      return await handlePnlCardTask(job.data);
    },
    {
      connection: redisClient,
      concurrency: 10, // Process up to 10 jobs concurrently (image generation is relatively fast)
      lockDuration: 30000, // 30 seconds lock
    }
  )
);

// Set up error handlers for all workers
workers.forEach(worker => {
  worker.on('error', err => {
    console.error(`Worker error: ${err}`);
  });

  worker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed: ${err.message}`);
  });
});

// Register for job completion events
const queueEvents = new QueueEvents(TaskType.POSITION_REFRESH, { connection: redisClient });

queueEvents.on('completed', ({ jobId, returnvalue }) => {
  console.log(`Job ${jobId} completed with result: ${JSON.stringify(returnvalue)}`);
});

queueEvents.on('failed', ({ jobId, failedReason }) => {
  console.error(`Job ${jobId} failed with reason: ${failedReason}`);
});

// Function to add a task to a queue
export async function addTask<T>(
  taskType: TaskType,
  data: T,
  options?: JobsOptions
): Promise<string> {
  const queue = queues[taskType];
  const jobId = uuidv4();
  await queue.add(taskType, data, { ...options, jobId });
  return jobId;
}

// Helper functions for different task types
export async function queuePositionRefresh(data: PositionRefreshPayload): Promise<string> {
  return addTask(TaskType.POSITION_REFRESH, data);
}

export async function queueLpCreate(data: LpCreatePayload): Promise<string> {
  return addTask(TaskType.LP_CREATE, data);
}

export async function queueLpRemove(data: LpRemovePayload): Promise<string> {
  return addTask(TaskType.LP_REMOVE, data);
}

export async function queueTokenBuy(data: TokenBuyPayload): Promise<string> {
  return addTask(TaskType.TOKEN_BUY, data);
}

export async function queueTokenSell(data: TokenSellPayload): Promise<string> {
  return addTask(TaskType.TOKEN_SELL, data);
}

export async function queuePositionFetch(data: PositionFetchPayload): Promise<string> {
  return addTask(TaskType.POSITION_FETCH, data);
}

export async function queueTransactionProcess(data: TransactionProcessPayload): Promise<string> {
  return addTask(TaskType.TRANSACTION_PROCESS, data);
}

// Helper for liquidity actions
export async function queueLiquidityAction(data: any): Promise<string> {
  return addTask(TaskType.LIQUIDITY_ACTION, data);
}

export async function queueLpRebalance(data: any): Promise<string> {
  return addTask(TaskType.LP_REBALANCE, data);
}

// Helper for PnL card generation
export async function queuePnlCard(data: PnlCardPayload): Promise<string> {
  return addTask(TaskType.PNL_CARD, data);
}

// Get the queue size
export async function getQueueSize(): Promise<number> {
  const counts = await Promise.all(
    Object.values(queues).map(async queue => {
      const count = await queue.count();
      return count;
    })
  );
  return counts.reduce((sum, count) => sum + count, 0);
}

// Function to return all queue instances
export function getQueues(): Record<string, Queue> {
  return queues;
}

// Position data storage using Redis
// Keys will be in the format: `position:${userId}:${positionId}`

// Store position data
export async function storePositionData(
  userId: number,
  positionId: string,
  data: any
): Promise<void> {
  const key = `position:${userId}:${positionId}`;
  await redisClient.set(key, JSON.stringify(data));
}

// Get position data
export async function getPositionData(userId: number, positionId: string): Promise<any | null> {
  const key = `position:${userId}:${positionId}`;
  const data = await redisClient.get(key);
  return data ? JSON.parse(data) : null;
}

// Get all position data for a user
export async function getAllPositionData(userId: number): Promise<Map<string, any>> {
  const pattern = `position:${userId}:*`;
  const keys = await redisClient.keys(pattern);
  const result = new Map<string, any>();

  if (keys.length === 0) {
    return result;
  }

  const values = await redisClient.mget(keys);

  keys.forEach((key, index) => {
    const positionId = key.split(':')[2]; // Extract position ID from key
    const value = values[index];
    if (value) {
      result.set(positionId, JSON.parse(value));
    }
  });

  return result;
}

// Clear all position data for a user
export async function clearUserPositionData(userId: number): Promise<void> {
  const pattern = `position:${userId}:*`;
  const keys = await redisClient.keys(pattern);

  if (keys.length > 0) {
    await redisClient.del(keys);
  }
}

// Shutdown function to gracefully close connections
export async function shutdownQueue(): Promise<void> {
  console.log('Shutting down BullMQ queues and workers...');

  // Close all workers
  await Promise.all(workers.map(worker => worker.close()));

  // Close all queue connections
  await Promise.all(Object.values(queues).map(queue => queue.close()));

  // Close Redis client
  await redisClient.quit();

  console.log('BullMQ shutdown complete');
}

// Initialize global position data mapping for backward compatibility
if (typeof global.positionDataMapping === 'undefined') {
  global.positionDataMapping = new Map<string, any>();
}

/**
 * Helper function to trigger a job callback
 */
async function triggerJobCallback(jobId: string, job: any): Promise<void> {
  try {
    // Import directly to avoid circular imports
    const { TransactionQueue } = require('../../services/redis/transactionQueueCompat');
    const txQueue = TransactionQueue.getInstance();

    if (!txQueue) {
      console.error(`Cannot trigger callback - transaction queue not available`);
      return;
    }

    // Check if statusCallbacks map exists
    if (!txQueue.statusCallbacks) {
      console.error(`Cannot trigger callback - statusCallbacks map not available`);

      // Try to reinitialize the map if it's missing
      txQueue.statusCallbacks = new Map();
      console.log(`Reinitialized statusCallbacks map`);
    }

    // Check if we have a callback registered for this job
    const callback = txQueue.statusCallbacks.get(jobId);
    const hasCallback = callback || (await txQueue.hasCallback(jobId));

    if (callback && typeof callback === 'function') {
      console.log(`Triggering callback for job ${jobId} with status: ${job.status}`);
      callback(job);
      txQueue.statusCallbacks.delete(jobId);

      // Also clear from Redis
      try {
        const redisHelpers = require('../../services/redis/redisClient').redisHelpers;
        await redisHelpers.del(`job_callback:${jobId}`);
      } catch (redisError) {
        console.warn(`Error clearing Redis callback marker for job ${jobId}:`, redisError);
      }

      console.log(`Successfully triggered callback for job ${jobId}`);
    } else if (hasCallback) {
      console.warn(`Callback registered in Redis but not found in memory for job ${jobId}`);

      // FALLBACK: Send notification directly if we know a callback was expected
      await sendFallbackNotification(jobId, job);
    } else {
      console.warn(`No callback found for job ${jobId}`);

      // Check if we should try sending a fallback notification
      if (job.status === 'completed' && job.result?.txSignature) {
        await sendFallbackNotification(jobId, job);
      }
    }
  } catch (error) {
    console.error(`Error triggering job callback for ${jobId}:`, error);

    // Last resort fallback
    if (job.status === 'completed' && job.result?.txSignature) {
      try {
        await sendFallbackNotification(jobId, job);
      } catch (fallbackError) {
        console.error(`Failed to send even fallback notification:`, fallbackError);
      }
    }
  }
}

/**
 * Send a fallback notification when callback is missing or fails
 */
async function sendFallbackNotification(jobId: string, job: any): Promise<void> {
  if (job.payload?.telegramId && job.result?.txSignature) {
    try {
      console.log(`Using fallback notification method for job ${jobId}`);
      const { sendCompletionNotification } = require('../../webhooks/heliusWebhook');
      const { getBot } = require('../../bot');

      sendCompletionNotification(
        getBot(),
        job.payload.telegramId,
        job.result.txSignature,
        job.payload.decodedTx,
        job.payload.traderName || 'Unknown Trader',
        job.payload.traderAddress || 'Unknown'
      );
      console.log(`Fallback notification sent for job ${jobId}`);
    } catch (fallbackError) {
      console.error(`Error sending fallback notification: ${fallbackError}`);
    }
  } else {
    console.error(`Cannot send fallback notification - missing required data`, {
      hasTelegramId: !!job.payload?.telegramId,
      hasTxSignature: !!job.result?.txSignature,
      hasDecodedTx: !!job.payload?.decodedTx,
    });
  }
}
