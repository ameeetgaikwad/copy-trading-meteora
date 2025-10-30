/**
 * Tracked Trader Repository
 * Data access layer for trader tracking operations
 */

import { BaseRepository, RepositoryResult } from './base.repository';
import {
  TrackedTraderRecord,
  TrackedTraderInsert,
  TrackedTraderUpdate,
} from '../../../core/types/database.types';

/**
 * Trader repository for managing tracked traders
 */
export class TrackedTraderRepository extends BaseRepository<
  TrackedTraderRecord,
  TrackedTraderInsert,
  TrackedTraderUpdate,
  'tracked_traders'
> {
  protected tableName = 'tracked_traders' as const;

  /**
   * Find all traders tracked by a user
   */
  async findByUserId(userId: number): Promise<RepositoryResult<TrackedTraderRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('user_id', userId)
        .order('added_at', { ascending: false });

      if (error) throw error;

      return {
        success: true,
        data: data as TrackedTraderRecord[],
      };
    } catch (error: any) {
      console.error('Error finding traders by user ID:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find active traders for a user
   */
  async findActiveByUserId(userId: number): Promise<RepositoryResult<TrackedTraderRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('user_id', userId)
        .eq('is_active', true)
        .order('added_at', { ascending: false });

      if (error) throw error;

      return {
        success: true,
        data: data as TrackedTraderRecord[],
      };
    } catch (error: any) {
      console.error('Error finding active traders:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find trader by address for a specific user
   */
  async findByUserIdAndAddress(
    userId: number,
    address: string
  ): Promise<RepositoryResult<TrackedTraderRecord>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('user_id', userId)
        .eq('address', address)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return { success: true, data: undefined };
        }
        throw error;
      }

      return {
        success: true,
        data: data as TrackedTraderRecord,
      };
    } catch (error: any) {
      console.error('Error finding trader by address:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find all users tracking a specific address
   */
  async findUsersByTraderAddress(address: string): Promise<RepositoryResult<TrackedTraderRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('address', address)
        .eq('is_active', true);

      if (error) throw error;

      return {
        success: true,
        data: data as TrackedTraderRecord[],
      };
    } catch (error: any) {
      console.error('Error finding users by trader address:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Toggle trader active status
   */
  async toggleActive(traderId: number): Promise<RepositoryResult<TrackedTraderRecord>> {
    try {
      // First get current status
      const current = await this.findById(traderId);
      if (!current.success || !current.data) {
        return {
          success: false,
          error: 'Trader not found',
        };
      }

      // Toggle the status
      return this.update(traderId, {
        is_active: !current.data.is_active,
      });
    } catch (error: any) {
      console.error('Error toggling trader status:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Update trader's last processed signature
   */
  async updateLastProcessedSignature(
    traderId: number,
    signature: string
  ): Promise<RepositoryResult<TrackedTraderRecord>> {
    return this.update(traderId, {
      last_processed_signature: signature,
    });
  }

  /**
   * Get all unique trader addresses being tracked
   */
  async getAllTrackedAddresses(): Promise<RepositoryResult<string[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('address')
        .eq('is_active', true);

      if (error) throw error;

      // Get unique addresses
      const uniqueAddresses = [...new Set(data.map(t => t.address))];

      return {
        success: true,
        data: uniqueAddresses,
      };
    } catch (error: any) {
      console.error('Error getting tracked addresses:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }
}

// Export singleton instance
export const trackedTraderRepository = new TrackedTraderRepository();

