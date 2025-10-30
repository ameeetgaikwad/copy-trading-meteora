/**
 * Referral management service
 */
import { nanoid } from 'nanoid';
import { getSupabaseClient } from '../db/supabaseClient';
import redisCache from './cache/redisCache';

// Flag to use Redis cache for referral operations
const USE_REDIS_CACHE = false; // Disabled caching for database data

/**
 * Generate a unique referral code
 * @returns A unique referral code string
 */
export function generateReferralCode(): string {
  // Generate a short, readable referral code (6 characters)
  return nanoid(6);
}

/**
 * Assign a referral code to a user
 * @param userId The user's ID
 * @returns The generated referral code
 */
export async function assignReferralCode(userId: number): Promise<string | null> {
  try {
    const supabase = getSupabaseClient();
    const referralCode = generateReferralCode();

    const { data, error } = await supabase
      .from('users')
      .update({ referral_code: referralCode })
      .eq('id', userId)
      .select('referral_code')
      .single();

    if (error) throw error;

    // Invalidate user cache if Redis is enabled
    if (USE_REDIS_CACHE) {
      // Try to get the user's telegram_id for cache invalidation
      const { data: userData, error: userError } = await supabase
        .from('users')
        .select('telegram_id')
        .eq('id', userId)
        .single();

      if (!userError && userData && userData.telegram_id) {
        const cacheKey = `user:${userData.telegram_id}`;
        await redisCache.delete(cacheKey);
      }
    }

    return data.referral_code;
  } catch (error) {
    console.error('Error assigning referral code:', error);
    return null;
  }
}

/**
 * Validate a referral code
 * @param referralCode The referral code to validate
 * @returns The user ID of the referrer if valid, null otherwise
 */
export async function validateReferralCode(referralCode: string): Promise<number | null> {
  try {
    const supabase = getSupabaseClient();

    // Get the referrer user
    const { data: referrer, error: referrerError } = await supabase
      .from('users')
      .select('id')
      .eq('referral_code', referralCode)
      .single();

    if (referrerError) return null;

    // Count how many times this code has been used
    const { count, error: countError } = await supabase
      .from('users')
      .select('id', { count: 'exact' })
      .eq('referred_by', referrer.id);

    if (countError) throw countError;

    // Check if the code has been used 5 or more times
    if (count >= 5) {
      return null; // Code has reached maximum usage
    }

    return referrer.id;
  } catch (error) {
    console.error('Error validating referral code:', error);
    return null;
  }
}

/**
 * Record a new referral
 * @param referrerId The ID of the user who referred
 * @param referredId The ID of the user who was referred
 * @returns Boolean indicating success or failure
 */
export async function recordReferral(referrerId: number, referredId: number): Promise<boolean> {
  try {
    const supabase = getSupabaseClient();

    // Update the referred user with the referrer's ID
    const { error: userError } = await supabase
      .from('users')
      .update({ referred_by: referrerId })
      .eq('id', referredId);

    if (userError) throw userError;

    // Create a new record in the referrals table
    const { error: referralError } = await supabase.from('referrals').insert({
      referrer_id: referrerId,
      referred_id: referredId,
      total_lp_volume: 0,
    });

    if (referralError) throw referralError;

    // Invalidate cache if Redis is enabled
    if (USE_REDIS_CACHE) {
      // Invalidate referrals list cache
      const cacheKey = `referrals:${referrerId}`;
      await redisCache.delete(cacheKey);
    }

    return true;
  } catch (error) {
    console.error('Error recording referral:', error);
    return false;
  }
}

/**
 * Update the total LP volume for a referred user
 * @param referredId The ID of the referred user
 * @param additionalVolume The additional LP volume to add
 * @returns Boolean indicating success or failure
 */
export async function updateReferralVolume(
  referredId: number,
  additionalVolume: number
): Promise<boolean> {
  try {
    const supabase = getSupabaseClient();

    // Get the referral record
    const { data: referral, error: getError } = await supabase
      .from('referrals')
      .select('id, total_lp_volume, referrer_id')
      .eq('referred_id', referredId)
      .single();

    if (getError) throw getError;

    // Update the total LP volume
    const newVolume = (referral.total_lp_volume || 0) + additionalVolume;
    const { error: updateError } = await supabase
      .from('referrals')
      .update({ total_lp_volume: newVolume })
      .eq('id', referral.id);

    if (updateError) throw updateError;

    // Invalidate cache if Redis is enabled
    if (USE_REDIS_CACHE) {
      // Invalidate referrals list cache for the referrer
      const cacheKey = `referrals:${referral.referrer_id}`;
      await redisCache.delete(cacheKey);
    }

    return true;
  } catch (error) {
    console.error('Error updating referral volume:', error);
    return false;
  }
}

/**
 * Get referrals made by a user
 * @param userId The ID of the user
 * @returns Array of referral data or null if error
 */
export async function getUserReferrals(userId: number): Promise<any[] | null> {
  try {
    // Try to get from cache first if Redis cache is enabled
    if (USE_REDIS_CACHE) {
      const cacheKey = `referrals:${userId}`;
      const cached = await redisCache.get<any[]>(cacheKey);
      if (cached !== null) {
        console.log(`[CACHED] Found cached referrals for user ${userId}`);
        return cached;
      }
      console.log(`[CACHED] Cache miss for referrals for user ${userId}`);
    }

    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from('referrals')
      .select(
        `
        id,
        created_at,
        total_lp_volume,
        referred_id,
        referred:referred_id(telegram_id, username, first_name, last_name)
      `
      )
      .eq('referrer_id', userId);

    if (error) throw error;

    // Cache the result if Redis is enabled
    if (USE_REDIS_CACHE && data) {
      const cacheKey = `referrals:${userId}`;
      await redisCache.set(cacheKey, data, 3600); // 1 hour TTL
      console.log(`[CACHED] Stored ${data.length} referrals in cache for user ${userId}`);
    }

    return data;
  } catch (error) {
    console.error('Error getting user referrals:', error);
    return null;
  }
}

/**
 * Generate a database migration script for existing users
 * This will create referral codes for all existing users
 * @returns Boolean indicating success or failure
 */
export async function migrateExistingUsers(): Promise<boolean> {
  try {
    const supabase = getSupabaseClient();

    // Get all users who don't have a referral code yet
    const { data: users, error: fetchError } = await supabase
      .from('users')
      .select('id')
      .is('referral_code', null);

    if (fetchError) throw fetchError;

    // Generate and assign referral codes for each user
    for (const user of users) {
      const referralCode = generateReferralCode();
      const { error: updateError } = await supabase
        .from('users')
        .update({ referral_code: referralCode })
        .eq('id', user.id);

      if (updateError) throw updateError;
    }

    return true;
  } catch (error) {
    console.error('Error migrating existing users:', error);
    return false;
  }
}

export default {
  generateReferralCode,
  assignReferralCode,
  validateReferralCode,
  recordReferral,
  updateReferralVolume,
  getUserReferrals,
  migrateExistingUsers,
};
