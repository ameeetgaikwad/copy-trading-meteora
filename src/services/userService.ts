/**
 * User management service for handling users and their wallets
 */
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import { getSupabaseClient } from '../db/supabaseClient';
import { Context } from 'telegraf';
import redisCache from './cache/redisCache';
import { redisHelpers } from '../services/redis/redisClient';
import { CONFIG } from '../configs/config';

const USE_REDIS_CACHE = false; // Disabled caching for database data

/**
 * Create a new Solana wallet keypair
 * @returns Generated keypair
 */
export function generateWallet(): { publicKey: string; privateKey: string } {
  const keypair = Keypair.generate();
  return {
    publicKey: keypair.publicKey.toString(),
    privateKey: bs58.encode(keypair.secretKey),
  };
}

export async function getPrivyWalletId(userId: number): Promise<string | null> {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, using mock user wallet');
      return ''; // Mock keypair for development
    }

    console.log(`Fetching privy wallet ID for userId: ${userId}`);

    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user_privy_id:${userId}`;
      const cached = await redisHelpers.get<string>(cacheKey, false);
      if (cached !== null) {
        console.log(`[CACHED] Found cached privy wallet ID for user ${userId}`);
        return cached;
      }
      console.log(`[CACHED] Cache miss for privy wallet ID for user ${userId}`);
    }

    // If not in cache or cache is disabled, fetch from DB
    const supabase = getSupabaseClient();

    // Fetch the user's privy wallet ID
    const { data, error } = await supabase
      .from('users')
      .select('privy_wallet_id')
      .eq('id', userId)
      .single();

    if (error) {
      console.error(`Error fetching privy key for userId ${userId}:`, error);
      return null;
    }

    if (!data || !data.privy_wallet_id) {
      console.error(`No privy key found for user ${userId}`);
      return null;
    }

    console.log(`[DB] Found privy wallet ID in database for user ${userId}`);

    // Cache the result if Redis is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user_privy_id:${userId}`;
      await redisCache.set(cacheKey, data.privy_wallet_id, 3600); // 1 hour TTL
      console.log(`[CACHED] Stored privy wallet ID in cache for user ${userId}`);
    }

    return data.privy_wallet_id;
  } catch (error) {
    console.error(`Error getting privy wallet ID for userId ${userId}:`, error);
    return null;
  }
}

export async function getPrivyWalletIdFromAddress(userWallet: string): Promise<string | null> {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, using mock user wallet');
      return ''; // Mock keypair for development
    }

    console.log(`Fetching privy wallet ID for wallet address: ${userWallet}`);

    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      // Try to get from cache first
      const cacheKey = `wallet_privy_id:${userWallet}`;
      // Explicitly specify isJson=false since privy_wallet_id is a plain string
      const cached = await redisHelpers.get<string>(cacheKey, false);
      if (cached !== null) {
        console.log(`[CACHED] Found cached privy wallet ID for wallet address ${userWallet}`);
        return cached;
      }
      console.log(`[CACHED] Cache miss for privy wallet ID for wallet address ${userWallet}`);
    }

    // If not in cache or cache is disabled, fetch from DB
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('users')
      .select('privy_wallet_id')
      .eq('wallet_address', userWallet)
      .single();

    if (error) {
      console.error(`Error fetching privy key for wallet ${userWallet}:`, error);
      return null;
    }

    if (!data || !data.privy_wallet_id) {
      console.error(`No privy key found for wallet ${userWallet}`);
      return null;
    }

    console.log(`[DB] Found privy wallet ID in database for wallet address ${userWallet}`);

    // Cache the result if Redis is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `wallet_privy_id:${userWallet}`;
      // Also explicitly set as non-JSON string
      await redisCache.set(cacheKey, data.privy_wallet_id, 3600); // 1 hour TTL
      console.log(`[CACHED] Stored privy wallet ID in cache for wallet address ${userWallet}`);
    }

    return data.privy_wallet_id;
  } catch (error) {
    console.error(`Error getting privy wallet ID for wallet ${userWallet}:`, error);
    return null;
  }
}

/**
 * Get user's wallet keypair by user ID
 * @param userId User's database ID
 * @returns Solana keypair or null if not found
 */
export async function getUserWalletAddressById(userId: number): Promise<string | null> {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, using mock user wallet');
      return 'mock-wallet-address'; // Mock keypair for development
    }

    console.log(`Fetching wallet address for userId: ${userId}`);

    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user_wallet_address:${userId}`;
      const cached = await redisHelpers.get<string>(cacheKey, false);
      if (cached !== null) {
        console.log(`[CACHED] Found cached wallet address for user ${userId}`);
        return cached;
      }
      console.log(`[CACHED] Cache miss for wallet address for user ${userId}`);
    }

    // If not in cache or cache is disabled, fetch from DB
    const supabase = getSupabaseClient();

    // Fetch the user's wallet address
    const { data, error } = await supabase
      .from('users')
      .select('wallet_address')
      .eq('id', userId)
      .single();

    if (error) {
      console.error(`Error fetching wallet address for userId ${userId}:`, error);
      return null;
    }

    if (!data || !data.wallet_address) {
      console.error(`No wallet address found for user ${userId}`);
      return null;
    }

    console.log(`[DB] Found wallet address in database for user ${userId}`);

    // Cache the result if Redis is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user_wallet_address:${userId}`;
      await redisCache.set(cacheKey, data.wallet_address, 3600); // 1 hour TTL
      console.log(`[CACHED] Stored wallet address in cache for user ${userId}`);
    }

    return data.wallet_address;
  } catch (error) {
    console.error(`Error getting wallet address for userId ${userId}:`, error);
    return null;
  }
}

/**
 * Get user's wallet keypair by user ID
 * @param userId User's database ID
 * @returns Solana keypair or null if not found
 */
export async function getUserWalletByTelegramId(telegramId: number): Promise<string | null> {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, using mock user wallet');
      return 'mock-wallet-address'; // Mock keypair for development
    }

    console.log(`Fetching wallet address for userId: ${telegramId}`);

    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user_wallet_address:${telegramId}`;
      const cached = await redisHelpers.get<string>(cacheKey, false);
      if (cached !== null) {
        console.log(`[CACHED] Found cached wallet address for user ${telegramId}`);
        return cached;
      }
      console.log(`[CACHED] Cache miss for wallet address for user ${telegramId}`);
    }

    // If not in cache or cache is disabled, fetch from DB
    const supabase = getSupabaseClient();

    // Fetch the user's wallet address
    const { data, error } = await supabase
      .from('users')
      .select('wallet_address')
      .eq('telegram_id', telegramId)
      .single();

    if (error) {
      console.error(`Error fetching wallet address for userId ${telegramId}:`, error);
      return null;
    }

    if (!data || !data.wallet_address) {
      console.error(`No wallet address found for user ${telegramId}`);
      return null;
    }

    return data.wallet_address;
  } catch (error) {
    console.error(`Error getting wallet address for userId ${telegramId}:`, error);
    return null;
  }
}

/**
 * Create or update a user in the database
 * @param ctx Telegram context
 * @returns The user object
 */
export async function getOrCreateUser(ctx: Context): Promise<any> {
  try {
    // Extract user info from telegram context
    const telegramUser = ctx.from;
    if (!telegramUser || !telegramUser.id) {
      throw new Error('Could not get user information from context');
    }

    const telegramId = telegramUser.id;

    console.log(`Getting or creating user for telegramId: ${telegramId}`);

    // Try to get user from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user:${telegramId}`;
      const cachedUser = await redisCache.get<any>(cacheKey);
      if (cachedUser !== null) {
        console.log(
          `[CACHED] Found cached user for telegramId ${telegramId}, userId ${cachedUser.id}`
        );
        return cachedUser;
      }
      console.log(`[CACHED] Cache miss for user with telegramId ${telegramId}`);
    }

    // If not in cache or cache is disabled, query database
    const supabase = getSupabaseClient();
    const { data: existingUser, error: fetchError } = await supabase
      .from('users')
      .select('*')
      .eq('telegram_id', telegramId)
      .single();

    if (fetchError && fetchError.code !== 'PGRST116') {
      // PGRST116 = not found
      console.error(`Error fetching user for telegramId ${telegramId}:`, fetchError);
      throw fetchError;
    }

    if (existingUser) {
      console.log(
        `[DB] Found existing user for telegramId ${telegramId}, userId ${existingUser.id}`
      );

      // Update existing user information
      const { data: updatedUser, error: updateError } = await supabase
        .from('users')
        .update({
          username: telegramUser.username,
          first_name: telegramUser.first_name,
          last_name: telegramUser.last_name,
          updated_at: new Date().toISOString(),
        })
        .eq('telegram_id', telegramId)
        .select()
        .single();

      if (updateError) {
        console.error(`Error updating user for telegramId ${telegramId}:`, updateError);
        throw updateError;
      }

      console.log(`[DB] Updated user for telegramId ${telegramId}, userId ${updatedUser.id}`);

      // Cache the updated user if Redis is enabled
      if (USE_REDIS_CACHE) {
        const cacheKey = `user:${telegramId}`;
        await redisCache.set(cacheKey, updatedUser, 3600); // 1 hour TTL
        console.log(
          `[CACHED] Stored updated user in cache for telegramId ${telegramId}, userId ${updatedUser.id}`
        );
      }

      return updatedUser;
    }

    console.log(`[DB] Creating new user for telegramId ${telegramId}`);

    // Create new user (without wallet - that will be done separately with Privy)
    const { data: newUser, error: createError } = await supabase
      .from('users')
      .insert({
        telegram_id: telegramId,
        username: telegramUser.username,
        first_name: telegramUser.first_name,
        last_name: telegramUser.last_name,
        is_subscribed: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (createError) {
      console.error(`Error creating user for telegramId ${telegramId}:`, createError);
      throw createError;
    }

    console.log(`[DB] Created new user for telegramId ${telegramId}, userId ${newUser.id}`);

    // Create default global user settings
    const { error: settingsError } = await supabase.from('global_user_settings').insert({
      user_id: newUser.id,
      default_sol_amount: 0.1,
      max_slippage: 1.0,
      notify_on_trade: true,
      priority_fee: 0.0001,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    if (settingsError) {
      console.error(`Error creating user settings for userId ${newUser.id}:`, settingsError);
      // Don't fail the whole operation if just settings creation fails
    } else {
      console.log(`[DB] Created default settings for userId ${newUser.id}`);
    }

    // Cache the new user if Redis is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user:${telegramId}`;
      await redisCache.set(cacheKey, newUser, 3600); // 1 hour TTL
      console.log(
        `[CACHED] Stored new user in cache for telegramId ${telegramId}, userId ${newUser.id}`
      );
    }

    return newUser;
  } catch (error) {
    console.error('Error in getOrCreateUser:', error);
    throw error;
  }
}

/**
 * Get the global user settings for a user
 * @param userId User's database ID
 * @returns Global user settings
 */
export async function getTradeSettings(userId: number) {
  // Skip if Supabase is not enabled
  if (CONFIG.USE_SUPABASE !== 'true') {
    console.log('Supabase is disabled, using mock global user settings');
    // Return mock settings
    return {
      id: 1,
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

  console.log(`Fetching trade settings for userId: ${userId}`);

  // Try to get from cache first if Redis cache is enabled
  if (USE_REDIS_CACHE) {
    const cacheKey = `trade_settings:${userId}`;
    const cached = await redisCache.get<any>(cacheKey);
    if (cached !== null) {
      console.log(`[CACHED] Found cached trade settings for user ${userId}`);
      return cached;
    }
    console.log(`[CACHED] Cache miss for trade settings for user ${userId}`);
  }

  const supabase = getSupabaseClient();

  try {
    // First try to get from global_user_settings
    const { data, error } = await supabase
      .from('global_user_settings')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (!error) {
      console.log(`[DB] Found trade settings in database for user ${userId}`);

      // Cache the result if Redis is enabled
      if (USE_REDIS_CACHE) {
        const cacheKey = `trade_settings:${userId}`;
        await redisCache.set(cacheKey, data, 3600); // 1 hour TTL
        console.log(`[CACHED] Stored trade settings in cache for user ${userId}`);
      }
      return data;
    }

    // If we got a "relation does not exist" error, try the old table
    if (error.code === '42P01') {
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
      const enhancedData = {
        ...oldData,
        priority_fee: 0.0001,
        rebalance: false,
        degen_mode: false,
        is_fast_rpc: false,
      };

      console.log(`[DB] Found trade settings in fallback database table for user ${userId}`);

      // Cache the result if Redis is enabled
      if (USE_REDIS_CACHE) {
        const cacheKey = `trade_settings:${userId}`;
        await redisCache.set(cacheKey, enhancedData, 3600); // 1 hour TTL
        console.log(`[CACHED] Stored fallback trade settings in cache for user ${userId}`);
      }

      return enhancedData;
    }

    console.error('Error getting global user settings:', error);
    throw new Error('Failed to get global user settings');
  } catch (error) {
    console.error('Error in getTradeSettings:', error);

    // Return default settings as a last resort
    const defaultSettings = {
      id: 0,
      user_id: userId,
      default_sol_amount: 0.1,
      max_slippage: 1.0,
      auto_compound: false,
      notify_on_trade: true,
      priority_fee: 0.0001,
      rebalance: false,
      degen_mode: false,
      is_fast_rpc: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    console.log(`[DEFAULT] Using default trade settings for user ${userId}`);

    // Cache the default settings
    if (USE_REDIS_CACHE) {
      const cacheKey = `trade_settings:${userId}`;
      await redisCache.set(cacheKey, defaultSettings, 3600); // 1 hour TTL
      console.log(`[CACHED] Stored default trade settings in cache for user ${userId}`);
    }

    return defaultSettings;
  }
}

/**
 * Update a user's global settings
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
    is_fast_rpc: boolean;
  }>
) {
  // Don't use the cached version for updating since we need to directly update the database
  // We'll just invalidate the cache after the update

  const supabase = getSupabaseClient();

  try {
    // First try to update global_user_settings
    const { data, error } = await supabase
      .from('global_user_settings')
      .update({
        ...settings,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .select()
      .single();

    if (!error) {
      // Invalidate Redis cache if it's enabled
      if (USE_REDIS_CACHE) {
        const cacheKey = `trade_settings:${userId}`;
        await redisCache.delete(cacheKey);
      }
      return data;
    }

    // If we got a "relation does not exist" error, try the old table
    if (error.code === '42P01') {
      console.log('global_user_settings table does not exist, trying to update trade_settings');

      // Extract only the fields that exist in the old table
      const oldTableSettings: any = {};
      if (settings.default_sol_amount !== undefined) {
        oldTableSettings.default_sol_amount = settings.default_sol_amount;
      }
      if (settings.max_slippage !== undefined) {
        oldTableSettings.max_slippage = settings.max_slippage;
      }
      if (settings.auto_compound !== undefined) {
        oldTableSettings.auto_compound = settings.auto_compound;
      }
      if (settings.notify_on_trade !== undefined) {
        oldTableSettings.notify_on_trade = settings.notify_on_trade;
      }

      oldTableSettings.updated_at = new Date().toISOString();

      // Only try to update the old table if we have fields to update
      if (Object.keys(oldTableSettings).length > 1) {
        // > 1 because updated_at is always included
        const { data: oldData, error: oldError } = await supabase
          .from('trade_settings')
          .update(oldTableSettings)
          .eq('user_id', userId)
          .select()
          .single();

        if (oldError) {
          console.error('Error updating trade settings (fallback):', oldError);
          throw new Error('Failed to update trade settings');
        }

        // Invalidate Redis cache if it's enabled
        if (USE_REDIS_CACHE) {
          const cacheKey = `trade_settings:${userId}`;
          await redisCache.delete(cacheKey);
        }

        // Return the updated data with default values for new fields
        return {
          ...oldData,
          priority_fee: settings.priority_fee ?? 0.0001,
          rebalance: settings.rebalance ?? false,
          degen_mode: settings.degen_mode ?? false,
          is_fast_rpc: settings.is_fast_rpc ?? false,
        };
      }
    }

    console.error('Error updating global user settings:', error);
    throw new Error('Failed to update global user settings');
  } catch (error) {
    console.error('Error in updateTradeSettings:', error);
    throw new Error('Failed to update settings');
  }
}

/**
 * Get tracked traders for a user
 * @param userId User's database ID
 * @param activeOnly Whether to return only active traders
 * @returns Array of tracked traders
 */
export async function getTrackedTraders(userId: number, activeOnly: boolean = false) {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, returning mock traders');
      // Return mock traders
      return [
        {
          id: 1,
          user_id: userId,
          address: 'mockTrader1Address',
          name: 'Mock Trader 1',
          max_lp_amount: 0.5,
          is_active: true,
          added_at: new Date().toISOString(),
        },
        {
          id: 2,
          user_id: userId,
          address: 'mockTrader2Address',
          name: 'Mock Trader 2',
          max_lp_amount: 1.0,
          is_active: true,
          added_at: new Date().toISOString(),
        },
      ];
    }

    // For debugging
    console.log(`Fetching traders for userId: ${userId}, activeOnly: ${activeOnly}`);

    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `trader_list:${userId}:${activeOnly ? 'active' : 'all'}`;
      const cached = await redisCache.get<any[]>(cacheKey);
      if (cached !== null) {
        console.log(`[CACHED] Found ${cached.length} cached tracked traders for user ${userId}`);
        return cached;
      }

      console.log(`[CACHED] Cache miss for tracked traders for user ${userId}`);
    }

    // Fetch from database
    const supabase = getSupabaseClient();
    let query = supabase.from('tracked_traders').select('*').eq('user_id', userId);

    if (activeOnly) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query.order('added_at', { ascending: false });

    if (error) {
      console.error(`Error getting tracked traders for userId ${userId}:`, error);
      return [];
    }

    console.log(`[DB] Found ${data?.length || 0} tracked traders in database for user ${userId}`);

    // Cache the result if Redis is enabled
    if (USE_REDIS_CACHE && data) {
      const cacheKey = `trader_list:${userId}:${activeOnly ? 'active' : 'all'}`;
      await redisCache.set(cacheKey, data, 300); // 5 minutes TTL
      console.log(`[CACHED] Stored ${data.length} traders in cache for user ${userId}`);

      // Also cache the all/active variation that we didn't request
      if (activeOnly) {
        const allTradersCacheKey = `trader_list:${userId}:all`;
        const allTradersResult = await supabase
          .from('tracked_traders')
          .select('*')
          .eq('user_id', userId)
          .order('added_at', { ascending: false });

        if (allTradersResult.data && !allTradersResult.error) {
          await redisCache.set(allTradersCacheKey, allTradersResult.data, 300);
          console.log(
            `[CACHED] Also stored ${allTradersResult.data.length} all traders in cache for user ${userId}`
          );
        }
      } else if (data.some(trader => trader.is_active)) {
        const activeTradersCacheKey = `trader_list:${userId}:active`;
        const activeTraders = data.filter(trader => trader.is_active);
        await redisCache.set(activeTradersCacheKey, activeTraders, 300);
        console.log(
          `[CACHED] Also stored ${activeTraders.length} active traders in cache for user ${userId}`
        );
      }
    }

    return data || [];
  } catch (error) {
    console.error('Error in getTrackedTraders:', error);
    return [];
  }
}

/**
 * Add a new trader to track for a user
 * @param userId User's database ID
 * @param traderAddress Trader's Solana address
 * @param name Optional name for the trader
 * @param maxLpAmount Optional maximum LP amount
 * @returns Added trader data
 */
export async function addTrackedTrader(
  userId: number,
  traderAddress: string,
  name?: string,
  maxLpAmount?: number
) {
  // Skip if Supabase is not enabled
  if (CONFIG.USE_SUPABASE !== 'true') {
    console.log('Supabase is disabled, returning mock trader data');
    // Return mock trader data
    return {
      id: Math.floor(Math.random() * 1000) + 1,
      user_id: userId,
      address: traderAddress,
      name: name || `Trader ${traderAddress.slice(0, 4)}...${traderAddress.slice(-4)}`,
      max_lp_amount: maxLpAmount,
      is_active: true,
      added_at: new Date().toISOString(),
    };
  }

  // Always use direct DB access for writes
  const supabase = getSupabaseClient();

  // Check if user already has 3 traders
  const { data: existingUserTraders, error: traderCountError } = await supabase
    .from('tracked_traders')
    .select('id')
    .eq('user_id', userId);

  if (traderCountError) {
    console.error('Error checking existing trader count:', traderCountError);
  } else if (existingUserTraders && existingUserTraders.length >= 3) {
    throw new Error('You have reached the maximum limit of 3 tracked traders');
  }

  // Check if user is trying to add their own wallet
  const { data: userData, error: userError } = await supabase
    .from('users')
    .select('wallet_address')
    .eq('id', userId)
    .single();

  if (!userError && userData && userData.wallet_address === traderAddress) {
    throw new Error('You cannot add your own wallet address as a trader');
  }

  // First check if any user is already tracking this address
  const { data: existingTrackers, error: existingError } = await supabase
    .from('tracked_traders')
    .select('id')
    .eq('address', traderAddress)
    .limit(1);

  if (existingError) {
    console.error('Error checking existing trackers:', existingError);
  }

  // Check if this specific user is already tracking this address
  const { data: userTracking, error: userTrackingError } = await supabase
    .from('tracked_traders')
    .select('*')
    .eq('user_id', userId)
    .eq('address', traderAddress)
    .single();

  if (userTrackingError && userTrackingError.code !== 'PGRST116') {
    // PGRST116 = not found, which is expected
    console.error('Error checking if user is tracking address:', userTrackingError);
  }

  // If user is already tracking this address, update it
  if (userTracking) {
    const { data, error } = await supabase
      .from('tracked_traders')
      .update({
        name: name || userTracking.name,
        max_lp_amount: maxLpAmount !== undefined ? maxLpAmount : userTracking.max_lp_amount,
        is_active: true,
      })
      .eq('id', userTracking.id)
      .select()
      .single();

    if (error) {
      console.error('Error updating tracked trader:', error);
      throw new Error('Failed to update tracked trader');
    }

    // Log cache invalidation for debugging
    console.log(`Invalidated trader cache for userId ${userId}, traderId ${userTracking.id}`);
    // Invalidate individual trader cache
    await redisCache.invalidateCache('trader:', userTracking.id);

    return data;
  }

  // Create new tracked trader
  const displayName = name || `Trader ${traderAddress.slice(0, 4)}...${traderAddress.slice(-4)}`;

  // If no user is tracking this address yet, and Helius webhook is enabled, add to webhook
  // This logic is separate because webhook setup can fail but we still want to add the trader
  if (
    (!existingTrackers || existingTrackers.length === 0) &&
    CONFIG.USE_HELIUS_WEBHOOK === 'true'
  ) {
    try {
      // Try to add to Helius webhook
      const { addAddressToWebhook } = await import('../services/heliusService');
      await addAddressToWebhook(traderAddress);
    } catch (webhookError) {
      console.error('Error adding address to Helius webhook:', webhookError);
      // Continue with adding the trader to the database even if webhook setup fails
    }
  }

  const { data, error } = await supabase
    .from('tracked_traders')
    .insert({
      user_id: userId,
      address: traderAddress,
      name: displayName,
      max_lp_amount: maxLpAmount,
      is_active: true,
      added_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (error) {
    console.error('Error adding tracked trader:', error);
    throw new Error('Failed to add tracked trader');
  }

  // Invalidate cache if Redis is enabled
  if (USE_REDIS_CACHE) {
    // Invalidate user's trader list cache (all variations)
    const cacheKey1 = `trader_list:${userId}:true`;
    const cacheKey2 = `trader_list:${userId}:false`;
    const cacheKey3 = `trader_list:${userId}:all`;
    const cacheKey4 = `trader_list:${userId}:active`;
    await redisCache.delete(cacheKey1);
    await redisCache.delete(cacheKey2);
    await redisCache.delete(cacheKey3);
    await redisCache.delete(cacheKey4);
    console.log(
      `[CACHE] Invalidated trader list cache keys for user ${userId} after adding trader`
    );
  }

  return data;
}

/**
 * Remove a tracked trader for a user by address (not by ID)
 * @param userId User's database ID
 * @param traderAddress Trader's Solana address
 * @returns Success status
 */
export async function removeTrackedTraderByAddress(userId: number, traderAddress: string) {
  // Skip if Supabase is not enabled
  if (CONFIG.USE_SUPABASE !== 'true') {
    console.log('Supabase is disabled, returning mock success');
    return { success: true };
  }

  // Always use direct DB access for writes
  const supabase = getSupabaseClient();

  // Find the specific trader entry for this user
  const { data: trader, error: getError } = await supabase
    .from('tracked_traders')
    .select('id')
    .eq('user_id', userId)
    .eq('address', traderAddress)
    .single();

  if (getError) {
    console.error('Error finding tracked trader for removal:', getError);
    throw new Error('Failed to find tracked trader');
  }

  if (!trader) {
    return { success: false, message: 'Trader not found' };
  }

  // Now remove the trader using the ID
  const result = await removeTrackedTrader(trader.id);

  // Cache invalidation is handled in removeTrackedTrader
  return result;
}

/**
 * Remove a tracked trader for a user
 * @param traderId The trader ID to remove
 * @returns Success status
 */
export async function removeTrackedTrader(traderId: number) {
  // Skip if Supabase is not enabled
  if (CONFIG.USE_SUPABASE !== 'true') {
    console.log('Supabase is disabled, returning mock success');
    return { success: true };
  }

  const supabase = getSupabaseClient();

  // First get the trader to check if it's the last reference to this address
  const { data: trader, error: getError } = await supabase
    .from('tracked_traders')
    .select('address, user_id')
    .eq('id', traderId)
    .single();

  if (getError) {
    console.error(`Error getting tracked trader ID ${traderId} for removal:`, getError);
    throw new Error('Failed to find tracked trader');
  }

  console.log(
    `[DB] Found trader ID ${traderId} with address ${trader.address} for user ${trader.user_id}`
  );

  // Remove the trader
  const { error } = await supabase.from('tracked_traders').delete().eq('id', traderId);

  if (error) {
    console.error(`Error removing tracked trader ID ${traderId}:`, error);
    throw new Error('Failed to remove tracked trader');
  }

  console.log(`[DB] Successfully deleted trader ID ${traderId} from database`);

  // If we're using Redis cache, invalidate the caches
  if (USE_REDIS_CACHE && trader) {
    // Invalidate user's trader list cache for all variations
    const cacheKey1 = `trader_list:${trader.user_id}:true`;
    const cacheKey2 = `trader_list:${trader.user_id}:false`;
    const cacheKey3 = `trader_list:${trader.user_id}:all`;
    const cacheKey4 = `trader_list:${trader.user_id}:active`;

    await redisCache.delete(cacheKey1);
    await redisCache.delete(cacheKey2);
    await redisCache.delete(cacheKey3);
    await redisCache.delete(cacheKey4);

    console.log(`[CACHE] Invalidated trader list cache keys for user ${trader.user_id}`);

    // Also invalidate trader cache
    await redisCache.invalidateCache('trader:', traderId);
  }

  // Check if any other users are tracking this address
  const { data: usersTrackingThisAddress } = await supabase
    .from('tracked_traders')
    .select('id')
    .eq('address', trader.address);

  // If no other users are tracking this address, remove it from Helius webhook
  if (
    (!usersTrackingThisAddress || usersTrackingThisAddress.length === 0) &&
    CONFIG.USE_HELIUS_WEBHOOK === 'true'
  ) {
    try {
      const { removeAddressFromWebhook } = await import('../services/heliusService');
      await removeAddressFromWebhook(trader.address);
    } catch (webhookError) {
      console.error(`Error removing address ${trader.address} from Helius webhook:`, webhookError);
      // Continue even if webhook removal fails
    }
  }

  return { success: true };
}

/**
 * Get users who are tracking a specific trader address
 * @param traderAddress Trader's Solana address
 * @param activeOnly Only return users with active tracking (default: true)
 * @returns Array of users who are tracking this trader
 */
export async function getUsersByTrackedTrader(traderAddress: string, activeOnly: boolean = true) {
  const supabase = getSupabaseClient();

  // First, find all tracked_traders entries for this address
  let query = supabase
    .from('tracked_traders')
    .select('*, users!inner(*)')
    .eq('address', traderAddress);

  if (activeOnly) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query;

  if (error) {
    console.error('Error getting users tracking trader:', error);
    throw new Error('Failed to get users tracking trader');
  }

  // Extract the user data
  const users = data?.map((entry: any) => entry.users) || [];
  return users;
}

/**
 * Store a new position in the database
 * @param userId User's database ID
 * @param traderWalletAddress Trader's wallet address (optional for manual positions)
 * @param position Position data
 * @returns Created position data
 */
export async function storePosition(
  userId: number,
  position: {
    pool_address: string;
    position_address: string;
    token0_symbol: string;
    token1_symbol: string;
    token0_mint: string; // Token X mint address
    token1_mint: string; // Token Y mint address
    token0_decimals: number; // Token X decimal places
    token1_decimals: number; // Token Y decimal places
    token0_amount: string;
    token1_amount: string;
    token0_price_usd?: number;
    token1_price_usd?: number;
    total_value_usd?: number;
    total_value_usd_closed?: number;
    lower_bin_id: number;
    upper_bin_id: number;
    active_bin_id?: number;
    transaction_signature: string;
    lp_type?: 'manual' | 'copy';
    source_position_address?: string | null;
  }
) {
  const supabase = getSupabaseClient();

  // Set is_in_range if active_bin_id is provided
  const isInRange =
    position.active_bin_id !== undefined
      ? position.active_bin_id >= position.lower_bin_id &&
        position.active_bin_id <= position.upper_bin_id
      : true;

  const newPosition = {
    user_id: userId,
    pool_address: position.pool_address,
    position_address: position.position_address,
    token0_symbol: position.token0_symbol,
    token1_symbol: position.token1_symbol,
    token0_mint: position.token0_mint, // Added token mint addresses
    token1_mint: position.token1_mint,
    token0_decimals: position.token0_decimals, // Added token decimals
    token1_decimals: position.token1_decimals,
    token0_amount: position.token0_amount,
    token1_amount: position.token1_amount,
    token0_price_usd: position.token0_price_usd,
    token1_price_usd: position.token1_price_usd,
    total_value_usd: position.total_value_usd,
    total_value_usd_closed: position.total_value_usd_closed,
    lower_bin_id: position.lower_bin_id,
    upper_bin_id: position.upper_bin_id,
    active_bin_id: position.active_bin_id,
    is_in_range: isInRange,
    status: 'open',
    transaction_signature: position.transaction_signature,
    lp_type: position.lp_type || 'manual',
    source_position_address: position.source_position_address,
  };

  const { data, error } = await supabase.from('positions').insert(newPosition).select().single();

  if (error) {
    console.error('Error storing position:', error);
    throw new Error('Failed to store position in database');
  }

  // Track LP volume for referrals if this is a new position
  try {
    // Get user to check if they were referred
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('referred_by')
      .eq('id', userId)
      .single();

    if (!userError && userData && userData.referred_by) {
      const positionValueInUSD = position.total_value_usd || 0;

      if (positionValueInUSD > 0) {
        const { updateReferralVolume } = require('../services/referralService');
        await updateReferralVolume(userId, positionValueInUSD);
      }
    }
  } catch (refError) {
    // Log but don't fail the position creation
    console.error('Error updating referral volume:', refError);
  }

  // Invalidate cache if Redis is enabled
  if (USE_REDIS_CACHE) {
    // Invalidate user positions cache
    const cacheKeys = [
      `user_positions:${userId}:open`,
      `user_positions:${userId}:closed`,
      `user_positions:${userId}:error`,
      `user_positions:${userId}:all`,
    ];

    for (const key of cacheKeys) {
      await redisCache.delete(key);
    }

    // Also invalidate position cache by address
    const positionCacheKey = `position:${position.position_address}`;
    await redisCache.delete(positionCacheKey);
  }

  return data;
}

/**
 * Get all positions for a user
 * @param userId User's database ID
 * @param status Filter by status (default: open)
 * @returns Array of positions
 */
export async function getUserPositions(
  userId: number,
  status: 'open' | 'closed' | 'error' | 'all' = 'open'
) {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, returning mock positions');
      return []; // Return empty array for mock
    }

    console.log(`Fetching positions for userId: ${userId}, status: ${status}`);

    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `user_positions:${userId}:${status}`;
      const cached = await redisCache.get<any[]>(cacheKey);
      if (cached !== null) {
        console.log(
          `[CACHED] Found ${cached.length} cached positions for user ${userId}, status ${status}`
        );
        return cached;
      }
      console.log(`[CACHED] Cache miss for positions for user ${userId}, status ${status}`);
    }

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
      console.error(`Error getting user positions for userId ${userId}:`, error);
      throw new Error('Failed to get positions from database');
    }

    console.log(
      `[DB] Found ${data?.length || 0} positions in database for user ${userId}, status ${status}`
    );

    // Cache the results if Redis is enabled
    if (USE_REDIS_CACHE && data) {
      const cacheKey = `user_positions:${userId}:${status}`;
      await redisCache.set(cacheKey, data, 3600); // 1 hour TTL
      console.log(
        `[CACHED] Stored ${data.length} positions in cache for user ${userId}, status ${status}`
      );
    }

    return data || [];
  } catch (error) {
    console.error('Error in getUserPositions:', error);
    return [];
  }
}

/**
 * Get position by position address
 * @param positionAddress The position address to look up
 * @returns Position data or null if not found
 */
export async function getPositionByAddress(positionAddress: string) {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, returning null for position');
      return null;
    }

    console.log(`Fetching position by address: ${positionAddress}`);

    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `position:${positionAddress}`;
      const cached = await redisCache.get<any>(cacheKey);
      if (cached !== null) {
        console.log(`[CACHED] Found cached position for address ${positionAddress}`);
        return cached;
      }
      console.log(`[CACHED] Cache miss for position address ${positionAddress}`);
    }

    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from('positions')
      .select('*')
      .eq('position_address', positionAddress)
      .single();

    if (error && error.code !== 'PGRST116') {
      // PGRST116 is "no rows returned" error
      console.error(`Error getting position by address ${positionAddress}:`, error);
      throw new Error('Database error while looking up position');
    }

    console.log(
      `[DB] Position lookup result for ${positionAddress}: ${data ? 'found' : 'not found'}`
    );

    // Cache the result if Redis is enabled and position exists
    if (USE_REDIS_CACHE && data) {
      const cacheKey = `position:${positionAddress}`;
      await redisCache.set(cacheKey, data, 3600); // 1 hour TTL
      console.log(`[CACHED] Stored position in cache for address ${positionAddress}`);
    }

    return data || null;
  } catch (error) {
    console.error('Error in getPositionByAddress:', error);
    return null;
  }
}

/**
 * Update a position's status
 * @param positionId Position's database ID
 * @param status New status
 * @param additionalData Additional data to update
 * @returns Updated position data
 */
export async function updatePositionStatus(
  positionId: number,
  status: 'open' | 'closed' | 'error',
  additionalData: Partial<{
    closed_at: string;
    profit_usd: number;
    total_value_usd_closed: number;
    token0_price_usd: number;
    token1_price_usd: number;
    token0_amount: string;
    token1_amount: string;
    transaction_signature: string;
  }> = {}
) {
  const supabase = getSupabaseClient();

  // First get the position to get the user ID and position address for cache invalidation
  const { data: position, error: getError } = await supabase
    .from('positions')
    .select('user_id, position_address')
    .eq('id', positionId)
    .single();

  if (getError) {
    console.error('Error getting position for update:', getError);
    throw new Error('Failed to find position');
  }

  const updates = {
    status,
    ...additionalData,
    // Auto-add closed_at timestamp if status is changing to closed
    ...(status === 'closed' && !additionalData.closed_at
      ? { closed_at: new Date().toISOString() }
      : {}),
  };

  const { data, error } = await supabase
    .from('positions')
    .update(updates)
    .eq('id', positionId)
    .select()
    .single();

  if (error) {
    console.error('Error updating position status:', error);
    throw new Error('Failed to update position status');
  }

  // Invalidate cache if Redis is enabled
  if (USE_REDIS_CACHE && position) {
    // Invalidate user positions cache
    const cacheKeys = [
      `user_positions:${position.user_id}:open`,
      `user_positions:${position.user_id}:closed`,
      `user_positions:${position.user_id}:error`,
      `user_positions:${position.user_id}:all`,
    ];

    for (const key of cacheKeys) {
      await redisCache.delete(key);
    }

    // Also invalidate position cache by address
    const positionCacheKey = `position:${position.position_address}`;
    await redisCache.delete(positionCacheKey);
  }

  return data;
}

/**
 * Update a trader's information
 * @param traderId The ID of the trader to update
 * @param updates Fields to update
 * @returns Updated trader data
 */
export async function updateTrackedTrader(
  traderId: number,
  updates: Partial<{
    name: string;
    max_lp_amount: number;
    is_active: boolean;
  }>
) {
  // Skip if Supabase is not enabled
  if (CONFIG.USE_SUPABASE !== 'true') {
    console.log('Supabase is disabled, returning mock success');
    return { id: traderId, ...updates };
  }

  const supabase = getSupabaseClient();

  // First get the trader to get the user ID for cache invalidation
  const { data: trader, error: getError } = await supabase
    .from('tracked_traders')
    .select('user_id')
    .eq('id', traderId)
    .single();

  if (getError) {
    console.error(`Error getting trader ID ${traderId} for update:`, getError);
    throw new Error('Failed to find trader');
  }

  console.log(`[DB] Updating trader ID ${traderId} for user ${trader.user_id}`);

  // Update the trader
  const { data, error } = await supabase
    .from('tracked_traders')
    .update({
      ...updates,
    })
    .eq('id', traderId)
    .select()
    .single();

  if (error) {
    console.error(`Error updating trader ID ${traderId}:`, error);
    throw new Error('Failed to update trader');
  }

  console.log(`[DB] Successfully updated trader ID ${traderId}`);

  // Invalidate cache if Redis is enabled
  if (USE_REDIS_CACHE && trader) {
    // Invalidate user's trader list cache
    const cacheKey1 = `trader_list:${trader.user_id}:true`;
    const cacheKey2 = `trader_list:${trader.user_id}:false`;
    const cacheKey3 = `trader_list:${trader.user_id}:all`;
    const cacheKey4 = `trader_list:${trader.user_id}:active`;

    await redisCache.delete(cacheKey1);
    await redisCache.delete(cacheKey2);
    await redisCache.delete(cacheKey3);
    await redisCache.delete(cacheKey4);

    console.log(`[CACHE] Invalidated trader list cache keys for user ${trader.user_id}`);

    // Also invalidate trader cache
    await redisCache.invalidateCache('trader:', traderId);
  }

  return data;
}

/**
 * Get open positions by pair address and user telegram ID
 * @param pairAddress The Meteora pair address to look up
 * @param telegramId The user's telegram ID
 * @returns Array of open position data or empty array if none found
 */
export async function getOpenPositionsByPairAndTelegram(
  pairAddress: string,
  userId: string | number
): Promise<any[]> {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      console.log('Supabase is disabled, returning empty array for positions');
      return [];
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('positions')
      .select('*')
      .eq('pool_address', pairAddress)
      .eq('user_id', userId)
      .eq('status', 'open')
      .order('created_at', { ascending: false });

    if (error) {
      console.error(`Error getting positions for pair ${pairAddress} and user ${userId}:`, error);
      throw new Error('Database error while looking up positions');
    }

    console.log(
      `[DB] Found ${data?.length || 0} open positions for pair ${pairAddress} and user ${userId}`
    );
    return data || [];
  } catch (error) {
    console.error('Error in getOpenPositionsByPairAndTelegram:', error);
    return [];
  }
}

/**
 * Get the global user settings for a user by wallet address
 * @param walletAddress User's wallet address
 * @returns Global user settings or default settings if not found
 */
export async function getTradeSettingsByWalletAddress(walletAddress: string) {
  // Skip if Supabase is not enabled
  if (CONFIG.USE_SUPABASE !== 'true') {
    console.log('Supabase is disabled, using mock global user settings');
    // Return mock settings
    return {
      id: 1,
      user_id: 0,
      default_sol_amount: 0.1,
      max_slippage: 1.0,
      auto_compound: false,
      notify_on_trade: true,
      priority_fee: 0.0001,
      rebalance: false,
      degen_mode: false,
      is_fast_rpc: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  console.log(`Fetching trade settings for wallet address: ${walletAddress}`);

  const supabase = getSupabaseClient();

  try {
    // First, find the user by wallet address
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('id')
      .eq('wallet_address', walletAddress)
      .single();

    if (userError) {
      console.error('Error finding user by wallet address:', userError);
      throw new Error('User not found with the provided wallet address');
    }

    if (!userData) {
      console.log(`No user found with wallet address ${walletAddress}`);
      // Return default settings since no user was found
      return {
        id: 0,
        user_id: 0,
        default_sol_amount: 0.1,
        max_slippage: 1.0,
        auto_compound: false,
        notify_on_trade: true,
        priority_fee: 0.0001,
        rebalance: false,
        degen_mode: false,
        is_fast_rpc: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    }

    const userId = userData.id;
    console.log(`Found user with ID ${userId} for wallet address ${walletAddress}`);

    // Now fetch trade settings for this user
    return await getTradeSettings(userId);
  } catch (error) {
    console.error(`Error getting trade settings for wallet address ${walletAddress}:`, error);

    // Return default settings as a fallback
    return {
      id: 0,
      user_id: 0,
      default_sol_amount: 0.1,
      max_slippage: 1.0,
      auto_compound: false,
      notify_on_trade: true,
      priority_fee: 0.0001,
      rebalance: false,
      degen_mode: false,
      is_fast_rpc: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }
}

export default {
  getOrCreateUser,
  generateWallet,
  getUserWalletAddressById,
  getTradeSettings,
  updateTradeSettings,
  getTrackedTraders,
  addTrackedTrader,
  removeTrackedTraderByAddress,
  getUsersByTrackedTrader,
  storePosition,
  getUserPositions,
  getPositionByAddress,
  updatePositionStatus,
  updateTrackedTrader,
  getUserWalletByTelegramId,
  getOpenPositionsByPairAndTelegram,
  getTradeSettingsByWalletAddress,
};
