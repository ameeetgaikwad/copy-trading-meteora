import { redisHelpers } from './redisClient';

/**
 * Redis-based state manager for LP creation state
 * Allows for state persistence across multiple instances
 */
export class RedisStateManager {
  private static instance: RedisStateManager;
  private readonly LP_STATE_PREFIX = 'lp_state:';
  private readonly SWAP_STATE_PREFIX = 'swap_state:'; // New prefix for swap operations
  private readonly TRADER_STATE_PREFIX = 'trader_state:'; // New prefix for trader operations
  private readonly ONBOARDING_STATE_PREFIX = 'onboarding:'; // New prefix for onboarding state

  private constructor() {
    // Private constructor for singleton
  }

  /**
   * Get the singleton instance
   */
  public static getInstance(): RedisStateManager {
    if (!RedisStateManager.instance) {
      RedisStateManager.instance = new RedisStateManager();
    }
    return RedisStateManager.instance;
  }

  /**
   * Set LP state for a user
   * @param userId The user's Telegram ID
   * @param state The state to store
   */
  public async setLPState<T>(userId: number, state: T): Promise<void> {
    // Set state with 60-second expiration
    await redisHelpers.set(`${this.LP_STATE_PREFIX}${userId}`, state, 60);
  }

  /**
   * Get LP state for a user
   * @param userId The user's Telegram ID
   * @returns The state or null if not found
   */
  public async getLPState<T>(userId: number): Promise<T | null> {
    return await redisHelpers.get<T>(`${this.LP_STATE_PREFIX}${userId}`);
  }

  /**
   * Delete LP state for a user
   * @param userId The user's Telegram ID
   */
  public async deleteLPState(userId: number): Promise<void> {
    await redisHelpers.delete(`${this.LP_STATE_PREFIX}${userId}`);
  }

  /**
   * Check if LP state exists for a user
   * @param userId The user's Telegram ID
   * @returns True if state exists, false otherwise
   */
  public async hasLPState(userId: number): Promise<boolean> {
    return await redisHelpers.exists(`${this.LP_STATE_PREFIX}${userId}`);
  }

  /**
   * Set user LP state - alias for setLPState
   * @param userId The user's Telegram ID
   * @param state The LP state to store
   */
  public async setUserLPState<T>(userId: number, state: T): Promise<void> {
    try {
      await this.setLPState(userId, state);
      console.log(`[REDIS] Successfully saved LP state for user ${userId}`);
    } catch (error) {
      console.error(`[REDIS] Error saving LP state for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Get user LP state - alias for getLPState
   * @param userId The user's Telegram ID
   * @returns The LP state or null if not found
   */
  public async getUserLPState<T>(userId: number): Promise<T | null> {
    console.log(`[REDIS] Getting LP state for user ${userId}`);
    try {
      const result = await this.getLPState<T>(userId);
      return result;
    } catch (error) {
      console.error(`[REDIS] Error getting LP state for user ${userId}:`, error);
      return null;
    }
  }

  /**
   * Check if user LP state exists - alias for hasLPState
   * @param userId The user's Telegram ID
   * @returns True if LP state exists, false otherwise
   */
  public async hasUserLPState(userId: number): Promise<boolean> {
    try {
      const exists = await this.hasLPState(userId);
      return exists;
    } catch (error) {
      console.error(`[REDIS] Error checking LP state for user ${userId}:`, error);
      return false;
    }
  }

  /**
   * Set swap state for a user (for token buy/sell operations)
   * @param userId The user's Telegram ID
   * @param state The state to store
   */
  public async setSwapState<T>(userId: number, state: T): Promise<void> {
    // Set state with 30-second expiration
    await redisHelpers.set(`${this.SWAP_STATE_PREFIX}${userId}`, state, 30);
  }

  /**
   * Get swap state for a user (for token buy/sell operations)
   * @param userId The user's Telegram ID
   * @returns The state or null if not found
   */
  public async getSwapState<T>(userId: number): Promise<T | null> {
    return await redisHelpers.get<T>(`${this.SWAP_STATE_PREFIX}${userId}`);
  }

  /**
   * Delete swap state for a user (for token buy/sell operations)
   * @param userId The user's Telegram ID
   */
  public async deleteSwapState(userId: number): Promise<void> {
    await redisHelpers.delete(`${this.SWAP_STATE_PREFIX}${userId}`);
  }

  /**
   * Check if swap state exists for a user (for token buy/sell operations)
   * @param userId The user's Telegram ID
   * @returns True if state exists, false otherwise
   */
  public async hasSwapState(userId: number): Promise<boolean> {
    return await redisHelpers.exists(`${this.SWAP_STATE_PREFIX}${userId}`);
  }

  /**
   * Set user swap state - alias for setSwapState
   * @param userId The user's Telegram ID
   * @param state The swap state to store
   */
  public async setUserSwapState<T>(userId: number, state: T): Promise<void> {
    try {
      await this.setSwapState(userId, state);
    } catch (error) {
      console.error(`[REDIS] Error saving swap state for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Get user swap state - alias for getSwapState
   * @param userId The user's Telegram ID
   * @returns The swap state or null if not found
   */
  public async getUserSwapState<T>(userId: number): Promise<T | null> {
    try {
      const result = await this.getSwapState<T>(userId);
      return result;
    } catch (error) {
      console.error(`[REDIS] Error getting swap state for user ${userId}:`, error);
      return null;
    }
  }

  /**
   * Check if user swap state exists - alias for hasSwapState
   * @param userId The user's Telegram ID
   * @returns True if swap state exists, false otherwise
   */
  public async hasUserSwapState(userId: number): Promise<boolean> {
    return await this.hasSwapState(userId);
  }

  /**
   * Check if user state exists
   * @param userId The user's Telegram ID
   * @returns True if state exists, false otherwise
   */
  public async hasUserState(userId: number): Promise<boolean> {
    return await this.exists(userId);
  }

  /**
   * Get user state for a user
   * @param userId The user's Telegram ID
   * @returns The state or null if not found
   */
  public async getUserState<T>(userId: number): Promise<T | null> {
    return await this.get<T>(userId);
  }

  /**
   * Generic methods for any state
   */

  /**
   * Set state for a user
   */
  public async set<T>(userId: number, state: T): Promise<void> {
    await redisHelpers.set(`user:${userId}`, state);
  }

  /**
   * Get state for a user
   */
  public async get<T>(userId: number): Promise<T | null> {
    return await redisHelpers.get<T>(`user:${userId}`);
  }

  /**
   * Delete state for a user
   */
  public async delete(userId: number): Promise<void> {
    await redisHelpers.delete(`user:${userId}`);
  }

  /**
   * Check if state exists for a user
   */
  public async exists(userId: number): Promise<boolean> {
    return await redisHelpers.exists(`user:${userId}`);
  }

  /**
   * Set trader state for a user
   * @param userId The user's Telegram ID
   * @param state The state to store
   */
  public async setTraderState<T>(userId: number, state: T): Promise<void> {
    // Set state with 120-second expiration (longer for multi-step trader flow)
    await redisHelpers.set(`${this.TRADER_STATE_PREFIX}${userId}`, state, 120);
  }

  /**
   * Get trader state for a user
   * @param userId The user's Telegram ID
   * @returns The state or null if not found
   */
  public async getTraderState<T>(userId: number): Promise<T | null> {
    return await redisHelpers.get<T>(`${this.TRADER_STATE_PREFIX}${userId}`);
  }

  /**
   * Delete trader state for a user
   * @param userId The user's Telegram ID
   */
  public async deleteTraderState(userId: number): Promise<void> {
    await redisHelpers.delete(`${this.TRADER_STATE_PREFIX}${userId}`);
  }

  /**
   * Check if trader state exists for a user
   * @param userId The user's Telegram ID
   * @returns True if state exists, false otherwise
   */
  public async hasTraderState(userId: number): Promise<boolean> {
    return await redisHelpers.exists(`${this.TRADER_STATE_PREFIX}${userId}`);
  }

  /**
   * Set user trader state - alias for setTraderState
   * @param userId The user's Telegram ID
   * @param state The trader state to store
   */
  public async setUserTraderState<T>(userId: number, state: T): Promise<void> {
    try {
      await this.setTraderState(userId, state);
    } catch (error) {
      console.error(`[REDIS] Error saving trader state for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Get user trader state - alias for getTraderState
   * @param userId The user's Telegram ID
   * @returns The trader state or null if not found
   */
  public async getUserTraderState<T>(userId: number): Promise<T | null> {
    try {
      const result = await this.getTraderState<T>(userId);
      return result;
    } catch (error) {
      console.error(`[REDIS] Error getting trader state for user ${userId}:`, error);
      return null;
    }
  }

  /**
   * Check if user trader state exists - alias for hasTraderState
   * @param userId The user's Telegram ID
   * @returns True if trader state exists, false otherwise
   */
  public async hasUserTraderState(userId: number): Promise<boolean> {
    return await this.hasTraderState(userId);
  }

  /**
   * Clear user trader state - alias for deleteTraderState
   * @param userId The user's Telegram ID
   */
  public async clearUserTraderState(userId: number): Promise<void> {
    try {
      await this.deleteTraderState(userId);
    } catch (error) {
      console.error(`[REDIS] Error clearing trader state for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Set onboarding state for a user
   * @param telegramId The user's Telegram ID
   * @param state The state to store
   * @param expireSeconds Time in seconds until state expires (default: 600 = 10 minutes)
   */
  public async setOnboardingState(
    telegramId: number,
    state: { step: string; referralCode?: string },
    expireSeconds: number = 600
  ): Promise<void> {
    try {
      await redisHelpers.set(`${this.ONBOARDING_STATE_PREFIX}${telegramId}`, state, expireSeconds);
    } catch (error) {
      console.error(`[REDIS] Error saving onboarding state for user ${telegramId}:`, error);
      throw error;
    }
  }

  /**
   * Get onboarding state for a user
   * @param telegramId The user's Telegram ID
   * @returns The state or null if not found
   */
  public async getOnboardingState(
    telegramId: number
  ): Promise<{ step: string; referralCode?: string } | null> {
    try {
      const result = await redisHelpers.get<{ step: string; referralCode?: string }>(
        `${this.ONBOARDING_STATE_PREFIX}${telegramId}`
      );

      return result;
    } catch (error) {
      console.error(`[REDIS] Error getting onboarding state for user ${telegramId}:`, error);
      return null;
    }
  }

  /**
   * Delete onboarding state for a user
   * @param telegramId The user's Telegram ID
   */
  public async deleteOnboardingState(telegramId: number): Promise<void> {
    try {
      await redisHelpers.delete(`${this.ONBOARDING_STATE_PREFIX}${telegramId}`);
    } catch (error) {
      console.error(`[REDIS] Error clearing onboarding state for user ${telegramId}:`, error);
      throw error;
    }
  }

  /**
   * Check if onboarding state exists for a user
   * @param telegramId The user's Telegram ID
   * @returns True if state exists, false otherwise
   */
  public async hasOnboardingState(telegramId: number): Promise<boolean> {
    try {
      const exists = await redisHelpers.exists(`${this.ONBOARDING_STATE_PREFIX}${telegramId}`);
      return exists;
    } catch (error) {
      console.error(`[REDIS] Error checking onboarding state for user ${telegramId}:`, error);
      return false;
    }
  }
}

/**
 * Helper function to safely get user state data from context
 */
export async function getUserStateData<T>(
  ctx: any,
  requiredProps: Array<keyof T> = [],
  answerCallback = true
): Promise<{ userId: number; state: T } | null> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired or user not found');
      }
      return null;
    }

    const stateManager = RedisStateManager.getInstance();
    if (!(await stateManager.exists(userId))) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      }
      return null;
    }

    const state = await stateManager.get<T>(userId);
    if (!state || !isValidState<T>(state, requiredProps)) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('Invalid session data');
      }
      return null;
    }

    return { userId, state };
  } catch (error) {
    console.error('Error getting user state:', error);
    if (answerCallback && 'callback_query' in ctx.update) {
      await ctx.answerCbQuery('Error retrieving session data');
    }
    return null;
  }
}

/**
 * Helper function to safely get user swap state data from context
 */
export async function getUserSwapStateData<T>(
  ctx: any,
  requiredProps: Array<keyof T> = [],
  answerCallback = true
): Promise<{ userId: number; state: T } | null> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('User not identified');
      } else if (answerCallback) {
        await ctx.reply('🔴 Error: Could not identify user.');
      }
      return null;
    }

    const stateManager = RedisStateManager.getInstance();
    if (!(await stateManager.hasUserSwapState(userId))) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else if (answerCallback) {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return null;
    }

    const state = await stateManager.getUserSwapState<T>(userId);
    if (!state || !isValidState<T>(state, requiredProps)) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session data not found');
      } else if (answerCallback) {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return null;
    }

    return { userId, state };
  } catch (error) {
    console.error('Error getting swap state:', error);
    if (answerCallback && 'callback_query' in ctx.update) {
      await ctx.answerCbQuery('Error processing your request');
    } else if (answerCallback) {
      await ctx.reply('🔴 An error occurred. Please try again.');
    }
    return null;
  }
}

/**
 * Helper function to safely get user trader state data from context
 */
export async function getUserTraderStateData<T>(
  ctx: any,
  requiredProps: Array<keyof T> = [],
  answerCallback = true
): Promise<{ userId: number; state: T } | null> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('User not identified');
      } else if (answerCallback) {
        await ctx.reply('🔴 Error: Could not identify user.');
      }
      return null;
    }

    const stateManager = RedisStateManager.getInstance();
    if (!(await stateManager.hasUserTraderState(userId))) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else if (answerCallback) {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return null;
    }

    const state = await stateManager.getUserTraderState<T>(userId);
    if (!state || !isValidState<T>(state, requiredProps)) {
      if (answerCallback && 'callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session data not found');
      } else if (answerCallback) {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return null;
    }

    return { userId, state };
  } catch (error) {
    console.error('Error getting trader state:', error);
    if (answerCallback && 'callback_query' in ctx.update) {
      await ctx.answerCbQuery('Error processing your request');
    } else if (answerCallback) {
      await ctx.reply('🔴 An error occurred. Please try again.');
    }
    return null;
  }
}

/**
 * Type guard for checking if a state has required properties
 */
export function isValidState<T>(state: any, requiredProps: Array<keyof T>): state is T {
  if (!state || typeof state !== 'object') {
    return false;
  }

  for (const prop of requiredProps) {
    if (!(prop in state)) {
      return false;
    }
  }

  return true;
}
