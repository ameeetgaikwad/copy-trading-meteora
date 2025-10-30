import {
  TaskType,
  addTask,
  queuePositionRefresh,
  queueLpCreate,
  queueLpRemove,
  queueLpRebalance,
  queueTokenBuy,
  queueTokenSell,
  queuePositionFetch,
  queueTransactionProcess,
  queueLiquidityAction,
  storePositionData as storePositionDataBullMQ,
  getPositionData as getPositionDataBullMQ,
  getAllPositionData as getAllPositionDataBullMQ,
  clearUserPositionData as clearUserPositionDataBullMQ,
  getQueueSize,
} from '../../utils/tasks/queueTasks';

import { redisHelpers } from '../redis/redisClient';

// Define TransactionJob interface for compatibility
export interface TransactionJob {
  id: string;
  userId: number;
  task: string;
  payload: any;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  createdAt: number;
  updatedAt: number;
  result?: any;
  error?: string;
}

// For backward compatibility with code that uses the old TransactionQueue
export class TransactionQueue {
  private static instance: TransactionQueue;
  public statusCallbacks = new Map<string, (job: TransactionJob) => void>();

  private constructor() {
    console.log('Using BullMQ compatibility layer for TransactionQueue');
  }

  public static getInstance(): TransactionQueue {
    if (!TransactionQueue.instance) {
      TransactionQueue.instance = new TransactionQueue();
    }
    return TransactionQueue.instance;
  }

  /**
   * Register a task handler function - No-op in the BullMQ version
   * Task handlers are now registered directly in the BullMQ worker
   */
  public registerTask(name: string, _fn: (payload: any) => Promise<any>): void {
    console.log(`Task handler registration for '${name}' ignored - using BullMQ handlers`);
  }

  /**
   * Add a task to the queue, mapping old task names to new TaskType enum
   * This signature matches the old TransactionQueue.addToQueue(userId, task, payload)
   * but internally adapts it to work with our new BullMQ implementation
   */
  public async addToQueue(userId: number, taskName: string, payload: any = {}): Promise<string> {
    // Include userId in the payload for the new task functions
    const updatedPayload = { ...payload, userId };

    // Map old task names to new TaskType enum
    switch (taskName) {
      case 'POSITION_REFRESH':
        return await queuePositionRefresh(updatedPayload);
      case 'LP_CREATE':
        return await queueLpCreate(updatedPayload);
      case 'LP_REMOVE':
        return await queueLpRemove(updatedPayload);
      case 'LP_REBALANCE':
        return await queueLpRebalance(updatedPayload);
      case 'TOKEN_BUY':
        return await queueTokenBuy(updatedPayload);
      case 'TOKEN_SELL':
        return await queueTokenSell(updatedPayload);
      case 'POSITION_FETCH':
        return await queuePositionFetch(updatedPayload);
      case 'TRANSACTION_PROCESS':
        return await queueTransactionProcess(updatedPayload);
      case 'SEND_SWAP':
        // Directly map to TOKEN_BUY which uses Jupiter swap under the hood
        return await queueTokenBuy(updatedPayload);
      case 'LIQUIDITY_ACTION':
        // Use the dedicated function for liquidity actions
        return await queueLiquidityAction(updatedPayload);
      default:
        console.warn(`Unknown task type '${taskName}', using generic task`);
        return await addTask(taskName as unknown as TaskType, updatedPayload);
    }
  }

  /**
   * Register a callback for job status updates
   * This is called when a job is added to the queue and will be triggered
   * when the job completes with the real transaction signature
   */
  public async onJobUpdate(jobId: string, callback: (job: TransactionJob) => void): Promise<void> {
    // Store in memory
    this.statusCallbacks.set(jobId, callback);

    // Also store a marker in Redis to know this job expects a callback
    // We don't store the callback itself in Redis because functions can't be serialized
    try {
      const redisKey = `job_callback:${jobId}`;
      // Store for 1 hour (3600 seconds)
      await redisHelpers.set(redisKey, 'true', 3600);
      console.log(`Job status callback registered for job ${jobId} (with Redis backup)`);
    } catch (redisError) {
      console.warn(`Could not store job callback in Redis for ${jobId}:`, redisError);
      console.log(`Job status callback registered for job ${jobId} (memory only)`);
    }
  }

  /**
   * Check if a job has a registered callback (including Redis check)
   */
  public async hasCallback(jobId: string): Promise<boolean> {
    // First check memory
    if (this.statusCallbacks.has(jobId)) {
      return true;
    }

    // Then check Redis
    try {
      const redisKey = `job_callback:${jobId}`;
      const hasRedisCallback = await redisHelpers.get(redisKey);
      return hasRedisCallback === 'true';
    } catch (redisError) {
      console.warn(`Error checking Redis for job callback ${jobId}:`, redisError);
      return false;
    }
  }

  /**
   * Get queue length - simplified in BullMQ version
   * In the old system this took a userId parameter but we ignore it in the compatibility layer
   */
  public async getQueueLength(_userId?: number): Promise<number> {
    // In BullMQ we can't easily filter by user, so we return total queue size
    return await getQueueSize();
  }

  /**
   * Start processing - No-op in BullMQ (processing starts automatically)
   */
  public startProcessing(): void {
    console.log('Queue processing is handled automatically by BullMQ');
  }

  /**
   * Reset locks - No-op in BullMQ (handled automatically)
   */
  public async resetLocks(): Promise<void> {
    console.log('Lock management is handled automatically by BullMQ');
  }

  /**
   * Store position data
   */
  public async storePositionData(
    userId: number,
    positionId: string,
    positionData: any
  ): Promise<void> {
    await storePositionDataBullMQ(userId, positionId, positionData);
  }

  /**
   * Get position data
   */
  public async getPositionData(userId: number, positionId: string): Promise<any | null> {
    return await getPositionDataBullMQ(userId, positionId);
  }

  /**
   * Get all position data
   */
  public async getAllPositionData(userId: number): Promise<Map<string, any>> {
    return await getAllPositionDataBullMQ(userId);
  }

  /**
   * Clear all position data
   */
  public async clearUserPositionData(userId: number): Promise<void> {
    await clearUserPositionDataBullMQ(userId);
  }
}

// Export the sendSwap and processLiquidityAction functions for backward compatibility
export async function sendSwap(payload: any) {
  return await addTask(TaskType.TOKEN_BUY, payload);
}
