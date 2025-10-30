/**
 * Referral Repository
 * Data access layer for referral system operations
 */

import { BaseRepository, RepositoryResult } from './base.repository';
import {
  ReferralRecord,
  ReferralInsert,
  ReferralUpdate,
} from '../../../core/types/database.types';

/**
 * Referral repository for managing referral data
 */
export class ReferralRepository extends BaseRepository<
  ReferralRecord,
  ReferralInsert,
  ReferralUpdate,
  'referrals'
> {
  protected tableName = 'referrals' as const;

  /**
   * Find all referrals made by a user (as referrer)
   */
  async findByReferrerId(referrerId: number): Promise<RepositoryResult<ReferralRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('referrer_id', referrerId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      return {
        success: true,
        data: data as ReferralRecord[],
      };
    } catch (error: any) {
      console.error('Error finding referrals by referrer ID:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find referral for a referred user
   */
  async findByReferredId(referredId: number): Promise<RepositoryResult<ReferralRecord>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('referred_id', referredId)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return { success: true, data: undefined };
        }
        throw error;
      }

      return {
        success: true,
        data: data as ReferralRecord,
      };
    } catch (error: any) {
      console.error('Error finding referral by referred ID:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Update LP volume for a referral
   */
  async updateLpVolume(
    referralId: number,
    volumeToAdd: number
  ): Promise<RepositoryResult<ReferralRecord>> {
    try {
      // Get current volume
      const current = await this.findById(referralId);
      if (!current.success || !current.data) {
        return {
          success: false,
          error: 'Referral not found',
        };
      }

      const newVolume = current.data.total_lp_volume + volumeToAdd;

      return this.update(referralId, {
        total_lp_volume: newVolume,
      });
    } catch (error: any) {
      console.error('Error updating LP volume:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Get referral statistics for a referrer
   */
  async getReferrerStats(referrerId: number): Promise<RepositoryResult<{
    totalReferrals: number;
    totalLpVolume: number;
  }>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('referrer_id', referrerId);

      if (error) throw error;

      const stats = {
        totalReferrals: data.length,
        totalLpVolume: data.reduce((sum, r) => sum + r.total_lp_volume, 0),
      };

      return {
        success: true,
        data: stats,
      };
    } catch (error: any) {
      console.error('Error getting referrer stats:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }
}

// Export singleton instance
export const referralRepository = new ReferralRepository();

