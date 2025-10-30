/**
 * Settings Repository
 * Data access layer for user settings operations
 */

import { BaseRepository, RepositoryResult } from './base.repository';
import {
  GlobalUserSettingsRecord,
  GlobalUserSettingsInsert,
  GlobalUserSettingsUpdate,
} from '../../../core/types/database.types';

/**
 * Settings repository for managing user settings
 */
export class SettingsRepository extends BaseRepository<
  GlobalUserSettingsRecord,
  GlobalUserSettingsInsert,
  GlobalUserSettingsUpdate,
  'global_user_settings'
> {
  protected tableName = 'global_user_settings' as const;

  /**
   * Find settings by user ID
   */
  async findByUserId(userId: number): Promise<RepositoryResult<GlobalUserSettingsRecord>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('user_id', userId)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return { success: true, data: undefined };
        }
        throw error;
      }

      return {
        success: true,
        data: data as GlobalUserSettingsRecord,
      };
    } catch (error: any) {
      console.error('Error finding settings by user ID:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Create default settings for a user
   */
  async createDefaultSettings(userId: number): Promise<RepositoryResult<GlobalUserSettingsRecord>> {
    return this.create({
      user_id: userId,
      default_sol_amount: 0.1, // 0.1 SOL default
      max_slippage: 5, // 5% default
      auto_compound: false,
      notify_on_trade: true,
      priority_fee: 0.001, // 0.001 SOL default
      rebalance: false,
      degen_mode: false,
      is_fast_rpc: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  }

  /**
   * Get or create settings for a user
   */
  async getOrCreateSettings(userId: number): Promise<RepositoryResult<GlobalUserSettingsRecord>> {
    const existing = await this.findByUserId(userId);
    
    if (existing.data) {
      return existing;
    }

    return this.createDefaultSettings(userId);
  }

  /**
   * Update specific setting field
   */
  async updateSetting<K extends keyof GlobalUserSettingsUpdate>(
    userId: number,
    field: K,
    value: GlobalUserSettingsUpdate[K]
  ): Promise<RepositoryResult<GlobalUserSettingsRecord>> {
    try {
      // Get settings first to get the ID
      const settings = await this.findByUserId(userId);
      
      if (!settings.success || !settings.data) {
        // Create if doesn't exist
        const newSettings = await this.createDefaultSettings(userId);
        if (!newSettings.success || !newSettings.data) {
          return newSettings;
        }
        
        // Now update with the new value
        return this.update(newSettings.data.id, {
          [field]: value,
          updated_at: new Date().toISOString(),
        });
      }

      return this.update(settings.data.id, {
        [field]: value,
        updated_at: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error('Error updating setting:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }
}

// Export singleton instance
export const settingsRepository = new SettingsRepository();

