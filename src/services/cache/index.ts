/**
 * Redis Cache Service Index
 *
 * Re-exports all Redis cache utilities for easier imports
 */

export { default as redisCache } from './redisCache';
export * from './dbCache';
export * from './redisPatternCache';
export * from './cachedUserDb';

// Singleton instance
import redisCache from './redisCache';
export default redisCache;
