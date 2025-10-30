import Redis from 'ioredis';
import { CONFIG } from '../../configs/config';

// Create Redis client
let redisClient: Redis;

// Attempt to connect to Redis
try {
  redisClient = new Redis(CONFIG.REDIS_URL, {
    tls: {},
    maxRetriesPerRequest: null,
  });
  console.log('RedisClient: Client created with URL');
} catch (error) {
  console.error('RedisClient: Error creating Redis client with URL:', error);
  throw new Error('Failed to connect to Redis. Please check your REDIS_URL environment variable.');
}

// Handle Redis connection events
redisClient.on('connect', () => {
  console.log('RedisClient: Connected to Redis server');
});

redisClient.on('error', err => {
  console.error('RedisClient: Connection error:', err);
});

// Helper functions for common Redis operations
export const redisHelpers = {
  /**
   * Set a value in Redis with optional expiry
   */
  async set(key: string, value: any, expirySeconds?: number): Promise<void> {
    const serializedValue = typeof value === 'object' ? JSON.stringify(value) : String(value);

    if (expirySeconds) {
      await redisClient.set(key, serializedValue, 'EX', expirySeconds);
    } else {
      await redisClient.set(key, serializedValue);
    }
  },

  /**
   * Get a value from Redis and deserialize if it's JSON
   */
  async get<T>(key: string, isJson = true): Promise<T | null> {
    const value = await redisClient.get(key);

    if (!value) return null;

    if (isJson) {
      try {
        return JSON.parse(value) as T;
      } catch (e) {
        console.error(`Error parsing Redis value for key ${key}:`, e);
        return null;
      }
    }

    return value as unknown as T;
  },

  /**
   * Delete a key from Redis
   */
  async delete(key: string): Promise<void> {
    await redisClient.del(key);
  },

  /**
   * Check if a key exists in Redis
   */
  async exists(key: string): Promise<boolean> {
    const result = await redisClient.exists(key);
    return result === 1;
  },
};

export { redisClient };

export default redisClient;
