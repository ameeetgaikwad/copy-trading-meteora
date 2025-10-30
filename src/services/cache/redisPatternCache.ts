/**
 * Redis Pattern Cache Utilities
 *
 * Provides utilities for working with Redis SCAN command
 * to find and invalidate cache keys by pattern.
 */

import { redisClient } from '../../services/redis/redisClient';

/**
 * Find all keys in Redis that match a pattern
 *
 * @param pattern Pattern to match (e.g., "user:*", "position_list:*")
 * @returns Array of matching keys
 */
export async function findKeysByPattern(pattern: string): Promise<string[]> {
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

/**
 * Delete all keys that match a pattern
 *
 * @param pattern Pattern to match for deletion
 * @returns Number of keys deleted
 */
export async function deleteKeysByPattern(pattern: string): Promise<number> {
  const keys = await findKeysByPattern(pattern);

  if (keys.length === 0) {
    console.log(`[REDIS PATTERN] No keys matched pattern: ${pattern}`);
    return 0;
  }

  console.log(`[REDIS PATTERN] Deleting ${keys.length} keys matching pattern: ${pattern}`);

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

  console.log(`[REDIS PATTERN] Successfully deleted ${deletedCount} keys`);
  return deletedCount;
}

/**
 * Invalidate all cache entries for a specific user across all types
 *
 * @param userId User ID to invalidate caches for
 * @returns Number of keys invalidated
 */
export async function invalidateAllUserCaches(userId: number | string): Promise<number> {
  // Define patterns for user-related caches
  const patterns = [
    `user:telegram_id:${userId}`,
    `user_wallet_info:${userId}`,
    `trader_list:${userId}`,
    `position_list:${userId}`,
    `swap_state:${userId}`,
    `lp_state:${userId}`,
    `trader_state:${userId}`,
  ];

  console.log(`[REDIS PATTERN] Invalidating all caches for user ${userId}`);

  let totalDeleted = 0;

  // Delete each pattern
  for (const pattern of patterns) {
    const deleted = await deleteKeysByPattern(pattern);
    totalDeleted += deleted;
  }

  return totalDeleted;
}

/**
 * Invalidate cache entries for a specific trader
 *
 * @param traderId Trader ID to invalidate
 * @returns Number of keys invalidated
 */
export async function invalidateTraderCaches(traderId: number | string): Promise<number> {
  return await deleteKeysByPattern(`trader:${traderId}*`);
}

/**
 * Invalidate cache entries for a specific token
 *
 * @param tokenAddress Token address to invalidate
 * @returns Number of keys invalidated
 */
export async function invalidateTokenCaches(tokenAddress: string): Promise<number> {
  return await deleteKeysByPattern(`token:${tokenAddress}*`);
}

/**
 * Invalidate cache entries for a specific pool
 *
 * @param poolAddress Pool address to invalidate
 * @returns Number of keys invalidated
 */
export async function invalidatePoolCaches(poolAddress: string): Promise<number> {
  return await deleteKeysByPattern(`pool:${poolAddress}*`);
}

export default {
  findKeysByPattern,
  deleteKeysByPattern,
  invalidateAllUserCaches,
  invalidateTraderCaches,
  invalidateTokenCaches,
  invalidatePoolCaches,
};
