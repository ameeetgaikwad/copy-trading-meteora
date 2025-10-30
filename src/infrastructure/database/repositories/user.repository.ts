/**
 * User Repository
 * Data access layer for user-related operations
 */

import { BaseRepository, RepositoryResult } from './base.repository';
import {
  UserRecord,
  UserInsert,
  UserUpdate,
} from '../../../core/types/database.types';

/**
 * User repository for managing user data
 */
export class UserRepository extends BaseRepository<
  UserRecord,
  UserInsert,
  UserUpdate,
  'users'
> {
  protected tableName = 'users' as const;

  /**
   * Find user by Telegram ID
   */
  async findByTelegramId(telegramId: number): Promise<RepositoryResult<UserRecord>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('telegram_id', telegramId)
        .single();

      if (error) {
        // Not found is not an error in this case
        if (error.code === 'PGRST116') {
          return { success: true, data: undefined };
        }
        throw error;
      }

      return {
        success: true,
        data: data as UserRecord,
      };
    } catch (error: any) {
      console.error('Error finding user by Telegram ID:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find user by wallet address
   */
  async findByWalletAddress(walletAddress: string): Promise<RepositoryResult<UserRecord>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('wallet_address', walletAddress)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return { success: true, data: undefined };
        }
        throw error;
      }

      return {
        success: true,
        data: data as UserRecord,
      };
    } catch (error: any) {
      console.error('Error finding user by wallet address:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find user by referral code
   */
  async findByReferralCode(referralCode: string): Promise<RepositoryResult<UserRecord>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('referral_code', referralCode)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return { success: true, data: undefined };
        }
        throw error;
      }

      return {
        success: true,
        data: data as UserRecord,
      };
    } catch (error: any) {
      console.error('Error finding user by referral code:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Create or update user (upsert by telegram_id)
   */
  async upsertByTelegramId(userData: {
    telegram_id: number;
    username?: string;
    first_name?: string;
    last_name?: string;
  }): Promise<RepositoryResult<UserRecord>> {
    try {
      // Check if user exists
      const existingUser = await this.findByTelegramId(userData.telegram_id);

      if (existingUser.data) {
        // Update existing user
        return this.update(existingUser.data.id, {
          username: userData.username,
          first_name: userData.first_name,
          last_name: userData.last_name,
          updated_at: new Date().toISOString(),
        });
      } else {
        // Create new user
        return this.create({
          telegram_id: userData.telegram_id,
          username: userData.username,
          first_name: userData.first_name,
          last_name: userData.last_name,
          is_subscribed: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
    } catch (error: any) {
      console.error('Error upserting user:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Update user wallet
   */
  async updateWallet(
    userId: number,
    walletData: {
      wallet_address: string;
      privy_wallet_id?: string;
      wallet_chain_type?: string;
    }
  ): Promise<RepositoryResult<UserRecord>> {
    return this.update(userId, {
      ...walletData,
      wallet_created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  }

  /**
   * Find all subscribed users
   */
  async findSubscribedUsers(): Promise<RepositoryResult<UserRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('is_subscribed', true);

      if (error) throw error;

      return {
        success: true,
        data: data as UserRecord[],
      };
    } catch (error: any) {
      console.error('Error finding subscribed users:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }
}

// Export singleton instance
export const userRepository = new UserRepository();

