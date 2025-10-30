/**
 * Database Cache Utility
 *
 * Provides utility functions to wrap database operations with Redis caching
 */

import redisCache from './redisCache';

/**
 * Wrap a database function with caching
 *
 * @param cacheKey Key used for caching
 * @param ttl Time to live in seconds
 * @param dbFunction The database function to wrap
 * @param invalidateOnFailure Whether to invalidate cache on function failure
 * @returns The wrapped function with caching
 */
export function withCache<T, Args extends any[]>(
  cacheKey: string,
  ttl: number,
  dbFunction: (...args: Args) => Promise<T>,
  invalidateOnFailure: boolean = false
): (...args: Args) => Promise<T> {
  return async (...args: Args): Promise<T> => {
    try {
      // Try to get from cache first
      const cached = await redisCache.get<T>(cacheKey);
      if (cached !== null) {
        console.log(`[DB CACHE] Cache hit for key: ${cacheKey}`);
        return cached;
      }

      // If not in cache, call the database function
      console.log(`[DB CACHE] Cache miss for key: ${cacheKey}, calling DB function`);
      const result = await dbFunction(...args);

      // Cache the result
      await redisCache.set(cacheKey, result, ttl);

      return result;
    } catch (error) {
      console.error(`[DB CACHE] Error in cached function for key ${cacheKey}:`, error);

      // Optionally invalidate cache on error
      if (invalidateOnFailure) {
        await redisCache.delete(cacheKey);
      }

      // Re-throw the error
      throw error;
    }
  };
}

/**
 * Wrap a database function with caching, where the cache key depends on function arguments
 *
 * @param keyGenerator Function that generates cache key from arguments
 * @param ttl Time to live in seconds
 * @param dbFunction The database function to wrap
 * @param invalidateOnFailure Whether to invalidate cache on function failure
 * @returns The wrapped function with caching
 */
export function withDynamicCache<T, Args extends any[]>(
  keyGenerator: (...args: Args) => string,
  ttl: number,
  dbFunction: (...args: Args) => Promise<T>,
  invalidateOnFailure: boolean = false
): (...args: Args) => Promise<T> {
  return async (...args: Args): Promise<T> => {
    // Generate cache key based on function arguments
    const cacheKey = keyGenerator(...args);

    try {
      // Try to get from cache first
      const cached = await redisCache.get<T>(cacheKey);
      if (cached !== null) {
        console.log(`[DB CACHE] Cache hit for key: ${cacheKey}`);
        return cached;
      }

      // If not in cache, call the database function
      console.log(`[DB CACHE] Cache miss for key: ${cacheKey}, calling DB function`);
      const result = await dbFunction(...args);

      // Cache the result
      await redisCache.set(cacheKey, result, ttl);

      return result;
    } catch (error) {
      console.error(`[DB CACHE] Error in cached function for key ${cacheKey}:`, error);

      // Optionally invalidate cache on error
      if (invalidateOnFailure) {
        await redisCache.delete(cacheKey);
      }

      // Re-throw the error
      throw error;
    }
  };
}

/**
 * Execute a database function and cache its result, but only if the cache doesn't exist
 *
 * @param cacheKey Key used for caching
 * @param ttl Time to live in seconds
 * @param dbFunction The database function to execute
 * @returns The result from cache or the database function
 */
export async function getCachedOrExecute<T>(
  cacheKey: string,
  ttl: number,
  dbFunction: () => Promise<T>
): Promise<T> {
  try {
    // Try to get from cache first
    const cached = await redisCache.get<T>(cacheKey);
    if (cached !== null) {
      console.log(`[DB CACHE] Cache hit for key: ${cacheKey}`);
      return cached;
    }

    // If not in cache, call the database function
    console.log(`[DB CACHE] Cache miss for key: ${cacheKey}, executing DB function`);
    const result = await dbFunction();

    // Cache the result
    await redisCache.set(cacheKey, result, ttl);

    return result;
  } catch (error) {
    console.error(`[DB CACHE] Error getting cached or executing for key ${cacheKey}:`, error);

    // Re-throw the error
    throw error;
  }
}

/**
 * Invalidate cache entries that match a pattern
 *
 * @param pattern Pattern to match cache keys
 */
export async function invalidateCachePattern(pattern: string): Promise<void> {
  try {
    console.log(`[DB CACHE] Invalidating cache entries matching pattern: ${pattern}`);

    // For now, this is a placeholder since Redis SCAN with pattern matching
    // would require additional implementation

    // In a full implementation, you would:
    // 1. Use Redis SCAN to find all keys matching the pattern
    // 2. Delete each matching key

    console.log(`[DB CACHE] Cache pattern invalidation not fully implemented for: ${pattern}`);
  } catch (error) {
    console.error(`[DB CACHE] Error invalidating cache pattern ${pattern}:`, error);
  }
}

/**
 * Create a function that will first try to get data from cache,
 * and if not found, will fetch from DB and cache the result
 *
 * @param cachePrefix Prefix for the cache key
 * @param idExtractor Function to extract ID from arguments
 * @param ttl Time to live in seconds
 * @param fetchFunction Function to fetch data from DB
 * @returns A function that implements the cache-first strategy
 */
export function createCachedFetcher<T, Args extends any[]>(
  cachePrefix: string,
  idExtractor: (...args: Args) => string | number,
  ttl: number,
  fetchFunction: (...args: Args) => Promise<T>
): (...args: Args) => Promise<T> {
  return async (...args: Args): Promise<T> => {
    const id = idExtractor(...args);
    const cacheKey = `${cachePrefix}${id}`;

    try {
      // Try to get from cache first
      const cached = await redisCache.get<T>(cacheKey);
      if (cached !== null) {
        console.log(`[DB CACHE] Cache hit for key: ${cacheKey}`);
        return cached;
      }

      // If not in cache, fetch from DB
      console.log(`[DB CACHE] Cache miss for key: ${cacheKey}, fetching from DB`);
      const result = await fetchFunction(...args);

      // Only cache non-null results
      if (result !== null && result !== undefined) {
        await redisCache.set(cacheKey, result, ttl);
      }

      return result;
    } catch (error) {
      console.error(`[DB CACHE] Error in cached fetcher for key ${cacheKey}:`, error);
      throw error;
    }
  };
}
