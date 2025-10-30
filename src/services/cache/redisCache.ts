/**
 * Redis Cache Service
 *
 * Provides caching layer for database operations to improve performance
 * and reduce database load.
 */

import { redisClient, redisHelpers } from '../../services/redis/redisClient';

// Cache key prefixes for different types of data
const CACHE_PREFIXES = {
  USER: 'user:',
  WALLET: 'wallet:',
  TRADER: 'trader:',
  POSITION: 'position:',
  TOKEN: 'token:',
  POOL: 'pool:',
  TRADER_LIST: 'trader_list:',
  POSITION_LIST: 'position_list:',
};

// Default TTL for cached items (in seconds)
const DEFAULT_TTL = {
  USER: 600, // 10 minutes
  WALLET: 3600, // 1 hour
  TRADER: 1800, // 30 minutes
  POSITION: 3600, // 1 hour
  TOKEN: 300, // 5 minutes
  POOL: 300, // 5 minutes
  TRADER_LIST: 3600, // 1 hour
  POSITION_LIST: 3600, // 1 hour
};

/**
 * Redis Cache Service for database operations
 */
export class RedisCache {
  private static instance: RedisCache;

  private constructor() {
    // Private constructor to enforce singleton pattern
  }

  /**
   * Get the singleton instance of RedisCache
   */
  public static getInstance(): RedisCache {
    if (!RedisCache.instance) {
      RedisCache.instance = new RedisCache();
    }
    return RedisCache.instance;
  }

  /**
   * Set a value in cache with the given key and TTL
   *
   * @param key Cache key
   * @param value Value to cache
   * @param ttl Time to live in seconds
   */
  public async set(key: string, value: any, ttl?: number): Promise<void> {
    try {
      console.log(`[REDIS CACHE] Setting cache for key: ${key}`);
      await redisHelpers.set(key, value, ttl);
    } catch (error) {
      console.error(`[REDIS CACHE] Error setting cache for key ${key}:`, error);
      // Swallow error to prevent disruption if cache fails
    }
  }

  /**
   * Get a value from cache by key
   *
   * @param key Cache key
   * @returns The cached value or null if not found
   */
  public async get<T>(key: string): Promise<T | null> {
    try {
      const value = await redisHelpers.get<T>(key);
      console.log(`[REDIS CACHE] ${value ? 'Hit' : 'Miss'} for key: ${key}`);
      return value;
    } catch (error) {
      console.error(`[REDIS CACHE] Error getting cache for key ${key}:`, error);
      return null;
    }
  }

  /**
   * Delete a value from cache by key
   *
   * @param key Cache key
   */
  public async delete(key: string): Promise<void> {
    try {
      console.log(`[REDIS CACHE] Deleting cache for key: ${key}`);
      await redisHelpers.delete(key);
    } catch (error) {
      console.error(`[REDIS CACHE] Error deleting cache for key ${key}:`, error);
    }
  }

  /**
   * Check if a key exists in cache
   *
   * @param key Cache key
   * @returns True if key exists, false otherwise
   */
  public async exists(key: string): Promise<boolean> {
    try {
      return await redisHelpers.exists(key);
    } catch (error) {
      console.error(`[REDIS CACHE] Error checking existence for key ${key}:`, error);
      return false;
    }
  }

  /**
   * Cache user data
   *
   * @param userId User ID
   * @param userData User data to cache
   * @param ttl Optional custom TTL
   */
  public async cacheUser(userId: number | string, userData: any, ttl?: number): Promise<void> {
    const key = `${CACHE_PREFIXES.USER}${userId}`;
    await this.set(key, userData, ttl || DEFAULT_TTL.USER);
  }

  /**
   * Get cached user data
   *
   * @param userId User ID
   * @returns Cached user data or null if not found
   */
  public async getUser<T>(userId: number | string): Promise<T | null> {
    const key = `${CACHE_PREFIXES.USER}${userId}`;
    return await this.get<T>(key);
  }

  /**
   * Cache wallet data
   *
   * @param walletAddress Wallet address
   * @param walletData Wallet data to cache
   * @param ttl Optional custom TTL
   */
  public async cacheWallet(walletAddress: string, walletData: any, ttl?: number): Promise<void> {
    const key = `${CACHE_PREFIXES.WALLET}${walletAddress}`;
    await this.set(key, walletData, ttl || DEFAULT_TTL.WALLET);
  }

  /**
   * Get cached wallet data
   *
   * @param walletAddress Wallet address
   * @returns Cached wallet data or null if not found
   */
  public async getWallet<T>(walletAddress: string): Promise<T | null> {
    const key = `${CACHE_PREFIXES.WALLET}${walletAddress}`;
    return await this.get<T>(key);
  }

  /**
   * Cache trader data
   *
   * @param traderId Trader ID
   * @param traderData Trader data to cache
   * @param ttl Optional custom TTL
   */
  public async cacheTrader(
    traderId: number | string,
    traderData: any,
    ttl?: number
  ): Promise<void> {
    const key = `${CACHE_PREFIXES.TRADER}${traderId}`;
    await this.set(key, traderData, ttl || DEFAULT_TTL.TRADER);
  }

  /**
   * Get cached trader data
   *
   * @param traderId Trader ID
   * @returns Cached trader data or null if not found
   */
  public async getTrader<T>(traderId: number | string): Promise<T | null> {
    const key = `${CACHE_PREFIXES.TRADER}${traderId}`;
    return await this.get<T>(key);
  }

  /**
   * Cache trader list for a user
   *
   * @param userId User ID
   * @param traderList List of traders to cache
   * @param ttl Optional custom TTL
   */
  public async cacheTraderList(
    userId: number | string,
    traderList: any[],
    ttl?: number
  ): Promise<void> {
    const key = `${CACHE_PREFIXES.TRADER_LIST}${userId}`;
    await this.set(key, traderList, ttl || DEFAULT_TTL.TRADER_LIST);
  }

  /**
   * Get cached trader list for a user
   *
   * @param userId User ID
   * @returns Cached trader list or null if not found
   */
  public async getTraderList<T>(userId: number | string): Promise<T[] | null> {
    const key = `${CACHE_PREFIXES.TRADER_LIST}${userId}`;
    return await this.get<T[]>(key);
  }

  /**
   * Cache position data
   *
   * @param positionId Position ID or address
   * @param positionData Position data to cache
   * @param ttl Optional custom TTL
   */
  public async cachePosition(positionId: string, positionData: any, ttl?: number): Promise<void> {
    const key = `${CACHE_PREFIXES.POSITION}${positionId}`;
    await this.set(key, positionData, ttl || DEFAULT_TTL.POSITION);
  }

  /**
   * Get cached position data
   *
   * @param positionId Position ID or address
   * @returns Cached position data or null if not found
   */
  public async getPosition<T>(positionId: string): Promise<T | null> {
    const key = `${CACHE_PREFIXES.POSITION}${positionId}`;
    return await this.get<T>(key);
  }

  /**
   * Cache position list for a user
   *
   * @param userId User ID
   * @param positionList List of positions to cache
   * @param ttl Optional custom TTL
   */
  public async cachePositionList(
    userId: number | string,
    positionList: any[],
    ttl?: number
  ): Promise<void> {
    const key = `${CACHE_PREFIXES.POSITION_LIST}${userId}`;
    await this.set(key, positionList, ttl || DEFAULT_TTL.POSITION_LIST);
  }

  /**
   * Get cached position list for a user
   *
   * @param userId User ID
   * @returns Cached position list or null if not found
   */
  public async getPositionList<T>(userId: number | string): Promise<T[] | null> {
    const key = `${CACHE_PREFIXES.POSITION_LIST}${userId}`;
    return await this.get<T[]>(key);
  }

  /**
   * Cache token data
   *
   * @param tokenAddress Token address
   * @param tokenData Token data to cache
   * @param ttl Optional custom TTL
   */
  public async cacheToken(tokenAddress: string, tokenData: any, ttl?: number): Promise<void> {
    const key = `${CACHE_PREFIXES.TOKEN}${tokenAddress}`;
    await this.set(key, tokenData, ttl || DEFAULT_TTL.TOKEN);
  }

  /**
   * Get cached token data
   *
   * @param tokenAddress Token address
   * @returns Cached token data or null if not found
   */
  public async getToken<T>(tokenAddress: string): Promise<T | null> {
    const key = `${CACHE_PREFIXES.TOKEN}${tokenAddress}`;
    return await this.get<T>(key);
  }

  /**
   * Cache pool data
   *
   * @param poolAddress Pool address
   * @param poolData Pool data to cache
   * @param ttl Optional custom TTL
   */
  public async cachePool(poolAddress: string, poolData: any, ttl?: number): Promise<void> {
    const key = `${CACHE_PREFIXES.POOL}${poolAddress}`;
    await this.set(key, poolData, ttl || DEFAULT_TTL.POOL);
  }

  /**
   * Get cached pool data
   *
   * @param poolAddress Pool address
   * @returns Cached pool data or null if not found
   */
  public async getPool<T>(poolAddress: string): Promise<T | null> {
    const key = `${CACHE_PREFIXES.POOL}${poolAddress}`;
    return await this.get<T>(key);
  }

  /**
   * Cache the result of a database query
   *
   * @param queryName Unique name for the query
   * @param params Query parameters (will be used to create a unique cache key)
   * @param data Query result data to cache
   * @param ttl Optional custom TTL in seconds
   */
  public async cacheQuery(
    queryName: string,
    params: Record<string, any>,
    data: any,
    ttl: number = 300
  ): Promise<void> {
    // Create a cache key based on the query name and parameters
    const paramString = JSON.stringify(params);
    const key = `query:${queryName}:${paramString}`;

    await this.set(key, data, ttl);
  }

  /**
   * Get cached query result
   *
   * @param queryName Unique name for the query
   * @param params Query parameters (must match those used when caching)
   * @returns Cached query result or null if not found
   */
  public async getQueryResult<T>(
    queryName: string,
    params: Record<string, any>
  ): Promise<T | null> {
    const paramString = JSON.stringify(params);
    const key = `query:${queryName}:${paramString}`;

    return await this.get<T>(key);
  }

  /**
   * Invalidate all cached data for a user
   *
   * @param userId User ID
   */
  public async invalidateUserCache(userId: number | string): Promise<void> {
    try {
      console.log(`[REDIS CACHE] Invalidating cache for user ${userId}`);

      const keys = [
        `${CACHE_PREFIXES.USER}${userId}`,
        `${CACHE_PREFIXES.TRADER_LIST}${userId}`,
        `${CACHE_PREFIXES.POSITION_LIST}${userId}`,
      ];

      for (const key of keys) {
        await this.delete(key);
      }
    } catch (error) {
      console.error(`[REDIS CACHE] Error invalidating cache for user ${userId}:`, error);
    }
  }

  /**
   * Invalidate specific cache by prefix and ID
   *
   * @param prefix Cache prefix (e.g., 'user:', 'trader:')
   * @param id ID or identifier for the cache entry
   */
  public async invalidateCache(prefix: string, id: string | number): Promise<void> {
    try {
      const key = `${prefix}${id}`;
      console.log(`[REDIS CACHE] Invalidating cache for key ${key}`);
      await this.delete(key);
    } catch (error) {
      console.error(`[REDIS CACHE] Error invalidating cache for ${prefix}${id}:`, error);
    }
  }

  /**
   * Clear all caches for a specific type
   *
   * @param cacheType Type of cache to clear (e.g., 'USER', 'POSITION')
   * @returns Number of keys deleted
   */
  public async clearCacheType(cacheType: keyof typeof CACHE_PREFIXES): Promise<number> {
    try {
      const prefix = CACHE_PREFIXES[cacheType];
      console.log(`[REDIS CACHE] Clearing all caches with prefix: ${prefix}`);

      const pattern = `${prefix}*`;
      const keys = await this.findKeysByPattern(pattern);

      if (keys.length === 0) {
        console.log(`[REDIS CACHE] No keys found with prefix: ${prefix}`);
        return 0;
      }

      console.log(`[REDIS CACHE] Deleting ${keys.length} keys with prefix: ${prefix}`);

      // Use pipeline for efficient bulk deletion
      const pipeline = redisClient.pipeline();
      keys.forEach(key => pipeline.del(key));

      const results = await pipeline.exec();

      // Count successful deletions
      const deletedCount =
        results?.reduce((count, [err, result]) => {
          if (!err && result === 1) {
            return count + 1;
          }
          return count;
        }, 0) || 0;

      console.log(`[REDIS CACHE] Successfully deleted ${deletedCount} keys`);
      return deletedCount;
    } catch (error) {
      console.error(`[REDIS CACHE] Error clearing cache type ${cacheType}:`, error);
      return 0;
    }
  }

  /**
   * Clear all caches in Redis
   *
   * @returns Number of keys deleted
   */
  public async clearAllCaches(): Promise<number> {
    try {
      console.log('[REDIS CACHE] Clearing all caches');

      // Get all keys
      const keys = await this.findKeysByPattern('*');

      if (keys.length === 0) {
        console.log('[REDIS CACHE] No keys found');
        return 0;
      }

      console.log(`[REDIS CACHE] Deleting ${keys.length} keys`);

      // Use pipeline for efficient bulk deletion
      const pipeline = redisClient.pipeline();
      keys.forEach(key => pipeline.del(key));

      const results = await pipeline.exec();

      // Count successful deletions
      const deletedCount =
        results?.reduce((count, [err, result]) => {
          if (!err && result === 1) {
            return count + 1;
          }
          return count;
        }, 0) || 0;

      console.log(`[REDIS CACHE] Successfully deleted ${deletedCount} keys`);
      return deletedCount;
    } catch (error) {
      console.error('[REDIS CACHE] Error clearing all caches:', error);
      return 0;
    }
  }

  /**
   * Find all keys in Redis that match a pattern
   *
   * @param pattern Pattern to match (e.g., "user:*", "position_list:*")
   * @returns Array of matching keys
   */
  private async findKeysByPattern(pattern: string): Promise<string[]> {
    const matchingKeys: string[] = [];
    let cursor = '0';

    do {
      // Execute SCAN command with current cursor and pattern
      const [newCursor, keys] = await redisClient.scan(cursor, 'MATCH', pattern, 'COUNT', 100);

      // Add found keys to the result array
      if (keys && keys.length > 0) {
        matchingKeys.push(...keys);
      }

      // Update cursor for next iteration
      cursor = newCursor;
    } while (cursor !== '0'); // Continue until cursor returns to 0

    return matchingKeys;
  }
}

export default RedisCache.getInstance();
