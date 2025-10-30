/**
 * Position Repository
 * Data access layer for liquidity position operations
 */

import { BaseRepository, RepositoryResult } from './base.repository';
import {
  PositionRecord,
  PositionInsert,
  PositionUpdate,
  PositionStatus,
} from '../../../core/types/database.types';

/**
 * Position repository for managing LP positions
 */
export class PositionRepository extends BaseRepository<
  PositionRecord,
  PositionInsert,
  PositionUpdate,
  'positions'
> {
  protected tableName = 'positions' as const;

  /**
   * Find all positions for a user
   */
  async findByUserId(userId: number): Promise<RepositoryResult<PositionRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      return {
        success: true,
        data: data as PositionRecord[],
      };
    } catch (error: any) {
      console.error('Error finding positions by user ID:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find open positions for a user
   */
  async findOpenPositionsByUserId(userId: number): Promise<RepositoryResult<PositionRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'open')
        .order('created_at', { ascending: false });

      if (error) throw error;

      return {
        success: true,
        data: data as PositionRecord[],
      };
    } catch (error: any) {
      console.error('Error finding open positions:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find position by address
   */
  async findByPositionAddress(positionAddress: string): Promise<RepositoryResult<PositionRecord>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('position_address', positionAddress)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return { success: true, data: undefined };
        }
        throw error;
      }

      return {
        success: true,
        data: data as PositionRecord,
      };
    } catch (error: any) {
      console.error('Error finding position by address:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find positions by pool address
   */
  async findByPoolAddress(poolAddress: string): Promise<RepositoryResult<PositionRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('pool_address', poolAddress)
        .order('created_at', { ascending: false });

      if (error) throw error;

      return {
        success: true,
        data: data as PositionRecord[],
      };
    } catch (error: any) {
      console.error('Error finding positions by pool address:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find positions by trader
   */
  async findByTraderId(traderId: number): Promise<RepositoryResult<PositionRecord[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('trader_id', traderId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      return {
        success: true,
        data: data as PositionRecord[],
      };
    } catch (error: any) {
      console.error('Error finding positions by trader ID:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Update position status
   */
  async updateStatus(
    positionId: number,
    status: PositionStatus,
    additionalData?: {
      closed_at?: string;
      profit_usd?: number;
      total_value_usd_closed?: number;
    }
  ): Promise<RepositoryResult<PositionRecord>> {
    return this.update(positionId, {
      status,
      ...additionalData,
    });
  }

  /**
   * Close a position
   */
  async closePosition(
    positionId: number,
    closeData: {
      total_value_usd_closed: number;
      profit_usd?: number;
    }
  ): Promise<RepositoryResult<PositionRecord>> {
    return this.update(positionId, {
      status: 'closed',
      closed_at: new Date().toISOString(),
      ...closeData,
    });
  }

  /**
   * Get positions statistics for a user
   */
  async getUserPositionStats(userId: number): Promise<RepositoryResult<{
    totalPositions: number;
    openPositions: number;
    closedPositions: number;
    totalValueUSD: number;
    totalProfitUSD: number;
  }>> {
    try {
      const { data: positions, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('user_id', userId);

      if (error) throw error;

      const stats = {
        totalPositions: positions.length,
        openPositions: positions.filter(p => p.status === 'open').length,
        closedPositions: positions.filter(p => p.status === 'closed').length,
        totalValueUSD: positions
          .filter(p => p.status === 'open')
          .reduce((sum, p) => sum + (p.total_value_usd || 0), 0),
        totalProfitUSD: positions
          .filter(p => p.status === 'closed')
          .reduce((sum, p) => sum + (p.profit_usd || 0), 0),
      };

      return {
        success: true,
        data: stats,
      };
    } catch (error: any) {
      console.error('Error getting user position stats:', error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }
}

// Export singleton instance
export const positionRepository = new PositionRepository();

