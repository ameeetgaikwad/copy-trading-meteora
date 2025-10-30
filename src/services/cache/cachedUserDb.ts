/**
 * Cached User Database Operations
 *
 * Wrapper around userDb operations that adds Redis caching
 */

import * as userDb from '../../db/userDb';
import redisCache from './redisCache';
import { createCachedFetcher } from './dbCache';
import { getSupabaseClient } from '../../db/supabaseClient';
// Import userService for position operations
import * as userService from '../userService';

// Cache TTLs in seconds
const TTL = {
  USER: 3600, // 1 hour for user data
  USER_LIST: 300, // 5 minutes for user lists
  WALLET_INFO: 3600, // 1 hour for wallet info,
  POSITION: 300, // 5 minutes for positions
  POSITION_LIST: 120, // 2 minutes for position lists
};

/**
 * Get a user by Telegram ID with Redis caching
 * @param telegramId The Telegram user ID
 * @returns The user or null if not found
 */
export const getUserByTelegramId = createCachedFetcher<userDb.IUser | null, [number]>(
  'user:telegram_id:',
  telegramId => telegramId,
  TTL.USER,
  userDb.getUserByTelegramId
);

/**
 * Get a user by Privy wallet ID with Redis caching
 * @param privyWalletId The Privy wallet ID
 * @returns The user or null if not found
 */
export const getUserByPrivyWalletId = createCachedFetcher<userDb.IUser | null, [string]>(
  'user:privy_wallet_id:',
  privyWalletId => privyWalletId,
  TTL.USER,
  userDb.getUserByPrivyWalletId
);

/**
 * Get user wallet info with Redis caching
 * @param telegramId The Telegram ID of the user
 * @returns Wallet information or null if not found
 */
export const getUserWalletInfo = createCachedFetcher<
  {
    walletAddress: string;
    privyWalletId: string;
    walletCreatedAt: Date;
    walletChainType: string;
  } | null,
  [number]
>('user_wallet_info:', telegramId => telegramId, TTL.WALLET_INFO, userDb.getUserWalletInfo);

/**
 * Create or update a user in the database and invalidate cache
 * @param telegramUser User data from Telegram
 * @returns The created/updated user
 */
export async function createOrUpdateUser(telegramUser: {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}): Promise<userDb.IUser | null> {
  try {
    const result = await userDb.createOrUpdateUser(telegramUser);

    // Invalidate user cache
    if (result) {
      await redisCache.invalidateCache('user:telegram_id:', telegramUser.id);
    }

    return result;
  } catch (error) {
    console.error('[CACHED USER DB] Error creating/updating user:', error);
    return null;
  }
}

/**
 * Add a target trader to user's tracking list and invalidate cache
 * @param telegramId User's Telegram ID
 * @param address The trader's Solana address
 * @param name Optional name for the trader
 * @param maxLpAmount Optional maximum LP amount in SOL
 * @returns Updated user or null on error
 */
export async function addTargetTrader(
  telegramId: number,
  address: string,
  name?: string,
  maxLpAmount?: number
): Promise<userDb.IUser | null> {
  try {
    const result = await userDb.addTargetTrader(telegramId, address, name, maxLpAmount);

    // Invalidate relevant caches
    if (result) {
      await redisCache.invalidateCache('user:telegram_id:', telegramId);
      await redisCache.invalidateCache('trader_list:', telegramId);
    }

    return result;
  } catch (error) {
    console.error('[CACHED USER DB] Error adding target trader:', error);
    return null;
  }
}

/**
 * Remove a target trader from user's tracking list and invalidate cache
 * @param telegramId User's Telegram ID
 * @param address The trader's Solana address
 * @returns Updated user or null on error
 */
export async function removeTargetTrader(
  telegramId: number,
  address: string
): Promise<userDb.IUser | null> {
  try {
    const result = await userDb.removeTargetTrader(telegramId, address);

    // Invalidate relevant caches
    if (result) {
      await redisCache.invalidateCache('user:telegram_id:', telegramId);
      await redisCache.invalidateCache('trader_list:', telegramId);
    }

    return result;
  } catch (error) {
    console.error('[CACHED USER DB] Error removing target trader:', error);
    return null;
  }
}

/**
 * Update a user's wallet with Privy wallet information and invalidate cache
 * @param telegramId The Telegram ID of the user
 * @param walletData The wallet data from Privy
 * @returns True if successful, false otherwise
 */
export async function updateUserWithPrivyWallet(
  telegramId: number,
  walletData: {
    id: string;
    address: string;
    chain_type: string;
    created_at: number;
  }
): Promise<boolean> {
  try {
    const result = await userDb.updateUserWithPrivyWallet(telegramId, walletData);

    // Invalidate relevant caches
    if (result) {
      await redisCache.invalidateCache('user:telegram_id:', telegramId);
      await redisCache.invalidateCache('user:privy_wallet_id:', walletData.id);
      await redisCache.invalidateCache('user_wallet_info:', telegramId);
      await redisCache.invalidateCache('wallet:', walletData.address);
    }

    return result;
  } catch (error) {
    console.error('[CACHED USER DB] Error updating user with Privy wallet:', error);
    return false;
  }
}

/**
 * Get all subscribed users with active target traders (with caching)
 * @returns Array of users with subscription
 */
export async function getSubscribedUsers(): Promise<userDb.IUser[]> {
  try {
    const cacheKey = 'subscribed_users';

    // Try to get from cache first
    const cached = await redisCache.get<userDb.IUser[]>(cacheKey);
    if (cached !== null) {
      console.log('[CACHED USER DB] Cache hit for subscribed users');
      return cached;
    }

    // If not in cache, fetch from DB
    console.log('[CACHED USER DB] Cache miss for subscribed users, fetching from DB');
    const result = await userDb.getSubscribedUsers();

    // Cache the result (shorter TTL as this may change frequently)
    await redisCache.set(cacheKey, result, 300); // 5 minutes TTL

    return result;
  } catch (error) {
    console.error('[CACHED USER DB] Error getting subscribed users:', error);
    return [];
  }
}

/**
 * Invalidate all caches for a specific user
 * @param telegramId User's Telegram ID
 */
export async function invalidateUserCaches(telegramId: number): Promise<void> {
  try {
    // Get user data to get associated IDs (Privy wallet ID, etc.)
    const user = await userDb.getUserByTelegramId(telegramId);

    // Invalidate direct user caches
    await redisCache.invalidateCache('user:telegram_id:', telegramId);
    await redisCache.invalidateCache('user_wallet_info:', telegramId);
    await redisCache.invalidateCache('trader_list:', telegramId);

    // Invalidate related caches if we have the data
    if (user) {
      if (user.privy_wallet_id) {
        await redisCache.invalidateCache('user:privy_wallet_id:', user.privy_wallet_id);
      }

      if (user.wallet_address) {
        await redisCache.invalidateCache('wallet:', user.wallet_address);
      }
    }

    console.log(`[CACHED USER DB] Invalidated caches for user ${telegramId}`);
  } catch (error) {
    console.error(`[CACHED USER DB] Error invalidating caches for user ${telegramId}:`, error);
  }
}

/**
 * Get user positions with Redis caching
 * @param userId User's database ID
 * @param status Position status to filter by
 * @returns Array of positions
 */
export async function getUserPositions(
  userId: number,
  status: 'open' | 'closed' | 'error' | 'all' = 'open'
) {
  try {
    const cacheKey = `position_list:${userId}:${status}`;

    // Try to get from cache first
    const cached = await redisCache.get<any[]>(cacheKey);
    if (cached !== null) {
      console.log(
        `[CACHED USER DB] Cache hit for user positions (userId: ${userId}, status: ${status})`
      );
      return cached;
    }

    // If not in cache, fetch from DB using userService
    console.log(
      `[CACHED USER DB] Cache miss for user positions, fetching from DB (userId: ${userId}, status: ${status})`
    );

    const supabase = getSupabaseClient();
    let query = supabase.from('positions').select('*').eq('user_id', userId);

    // Add status filter unless 'all' is requested
    if (status !== 'all') {
      query = query.eq('status', status);
    }

    // Order by created_at desc to get newest first
    query = query.order('created_at', { ascending: false });

    const { data, error } = await query;

    if (error) {
      console.error('Error getting user positions:', error);
      throw new Error('Failed to get positions from database');
    }

    // Cache the result
    if (data) {
      await redisCache.set(cacheKey, data, TTL.POSITION_LIST);
    }

    return data || [];
  } catch (error) {
    console.error(`[CACHED USER DB] Error getting user positions for ${userId}:`, error);
    return [];
  }
}

/**
 * Get position by position address with Redis caching
 * @param positionAddress The position address to look up
 * @returns Position data or null if not found
 */
export async function getPositionByAddress(positionAddress: string) {
  try {
    const cacheKey = `position:address:${positionAddress}`;

    // Try to get from cache first
    const cached = await redisCache.get<any>(cacheKey);
    if (cached !== null) {
      console.log(`[CACHED USER DB] Cache hit for position address: ${positionAddress}`);
      return cached;
    }

    // If not in cache, fetch from DB
    console.log(`[CACHED USER DB] Cache miss for position address: ${positionAddress}`);

    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('positions')
      .select('*')
      .eq('position_address', positionAddress)
      .single();

    if (error && error.code !== 'PGRST116') {
      // PGRST116 is "no rows returned" error
      console.error('Error getting position by address:', error);
      throw new Error('Database error while looking up position');
    }

    // Cache the result if found
    if (data) {
      await redisCache.set(cacheKey, data, TTL.POSITION);
    }

    return data || null;
  } catch (error) {
    console.error(`[CACHED USER DB] Error getting position by address ${positionAddress}:`, error);
    return null;
  }
}

/**
 * Update a position's status and invalidate related caches
 * @param positionId Position's database ID
 * @param status New status
 * @param additionalData Additional data to update
 * @returns Updated position data
 */
export async function updatePositionStatus(
  positionId: number,
  status: 'open' | 'closed' | 'error',
  additionalData: any = {}
) {
  try {
    // First get the position to get the user ID for cache invalidation
    const supabase = getSupabaseClient();
    const { data: position } = await supabase
      .from('positions')
      .select('user_id, position_address')
      .eq('id', positionId)
      .single();

    // Update the position using userService
    const result = await userService.updatePositionStatus(positionId, status, additionalData);

    // Invalidate caches
    if (result && position) {
      // Invalidate position caches
      await redisCache.invalidateCache('position:address:', position.position_address);

      // Invalidate position list caches for this user
      const statuses = ['open', 'closed', 'error', 'all'];
      for (const s of statuses) {
        await redisCache.invalidateCache(`position_list:${position.user_id}:`, s);
      }
    }

    return result;
  } catch (error) {
    console.error(`[CACHED USER DB] Error updating position status for ${positionId}:`, error);
    throw error;
  }
}

/**
 * Store a new position and invalidate relevant caches
 * @param userId User's database ID
 * @param traderWalletAddress Trader's wallet address
 * @param position Position data
 * @returns Created position data
 */
export async function storePosition(userId: number, position: any) {
  try {
    // Store the position using userService
    const result = await userService.storePosition(userId, position);

    // Invalidate position list caches for this user
    if (result) {
      const statuses = ['open', 'all']; // Only invalidate open and all since this is a new position
      for (const status of statuses) {
        await redisCache.invalidateCache(`position_list:${userId}:`, status);
      }
    }

    return result;
  } catch (error) {
    console.error(`[CACHED USER DB] Error storing position for user ${userId}:`, error);
    throw error;
  }
}

/**
 * Get the global user settings for a user with Redis caching
 * @param userId User's database ID
 * @returns Global user settings
 */
export async function getTradeSettings(userId: number) {
  try {
    const cacheKey = `trade_settings:${userId}`;

    // Try to get from cache first
    const cached = await redisCache.get<any>(cacheKey);
    if (cached !== null) {
      console.log(`[CACHED USER DB] Cache hit for trade settings (userId: ${userId})`);
      return cached;
    }

    // If not in cache, fetch using userService
    console.log(
      `[CACHED USER DB] Cache miss for trade settings, fetching from DB (userId: ${userId})`
    );

    const supabase = getSupabaseClient();

    // First try to get from global_user_settings
    const { data, error } = await supabase
      .from('global_user_settings')
      .select('*')
      .eq('user_id', userId)
      .single();

    let result;

    if (!error) {
      result = data;
    } else if (error.code === '42P01') {
      // If we got a "relation does not exist" error, try the old table
      console.log('global_user_settings table does not exist, trying trade_settings');

      // Try to get from trade_settings
      const { data: oldData, error: oldError } = await supabase
        .from('trade_settings')
        .select('*')
        .eq('user_id', userId)
        .single();

      if (oldError) {
        console.error('Error getting trade settings (fallback):', oldError);
        throw new Error('Failed to get trade settings');
      }

      // Add the new fields with default values
      result = {
        ...oldData,
        priority_fee: 0.0001,
        rebalance: false,
        degen_mode: false,
      };
    } else {
      console.error('Error getting global user settings:', error);

      // Return default settings as a last resort
      result = {
        id: 0,
        user_id: userId,
        default_sol_amount: 0.1,
        max_slippage: 1.0,
        auto_compound: false,
        notify_on_trade: true,
        priority_fee: 0.0001,
        rebalance: false,
        degen_mode: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    }

    // Cache the result
    if (result) {
      await redisCache.set(cacheKey, result, 3600); // 1 hour TTL
    }

    return result;
  } catch (error) {
    console.error(`[CACHED USER DB] Error getting trade settings for ${userId}:`, error);

    // Return default settings as a last resort
    return {
      id: 0,
      user_id: userId,
      default_sol_amount: 0.1,
      max_slippage: 1.0,
      auto_compound: false,
      notify_on_trade: true,
      priority_fee: 0.0001,
      rebalance: false,
      degen_mode: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }
}

/**
 * Update a user's global settings and invalidate cache
 * @param userId User's database ID
 * @param settings Updated settings
 * @returns Updated settings
 */
export async function updateTradeSettings(
  userId: number,
  settings: Partial<{
    default_sol_amount: number;
    max_slippage: number;
    auto_compound: boolean;
    notify_on_trade: boolean;
    priority_fee: number;
    rebalance: boolean;
    degen_mode: boolean;
  }>
) {
  try {
    // Use userService to update settings
    const result = await userService.updateTradeSettings(userId, settings);

    // Invalidate cache
    if (result) {
      const cacheKey = `trade_settings:${userId}`;
      await redisCache.delete(cacheKey);
    }

    return result;
  } catch (error) {
    console.error(`[CACHED USER DB] Error updating trade settings for ${userId}:`, error);
    throw error;
  }
}

export default {
  getUserByTelegramId,
  getUserByPrivyWalletId,
  getUserWalletInfo,
  createOrUpdateUser,
  addTargetTrader,
  removeTargetTrader,
  updateUserWithPrivyWallet,
  getSubscribedUsers,
  invalidateUserCaches,
  getUserPositions,
  getPositionByAddress,
  updatePositionStatus,
  storePosition,
  getTradeSettings,
  updateTradeSettings,
};
