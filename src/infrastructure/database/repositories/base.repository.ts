/**
 * Base Repository
 * Abstract base class for all database repositories
 */

import { SupabaseClient } from '@supabase/supabase-js';
import { Database } from '../../../core/types/database.types';
import { getSupabaseClient } from '../supabase.client';

/**
 * Generic repository result type
 */
export interface RepositoryResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * Base repository with common CRUD operations
 */
export abstract class BaseRepository<
  TRow,
  TInsert,
  TUpdate,
  TTableName extends keyof Database['public']['Tables']
> {
  protected client: SupabaseClient<Database>;
  protected abstract tableName: TTableName;

  constructor() {
    this.client = getSupabaseClient();
  }

  /**
   * Find a record by ID
   */
  async findById(id: number): Promise<RepositoryResult<TRow>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*')
        .eq('id', id)
        .single();

      if (error) throw error;

      return {
        success: true,
        data: data as TRow,
      };
    } catch (error: any) {
      console.error(`Error finding ${String(this.tableName)} by ID:`, error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Find all records
   */
  async findAll(): Promise<RepositoryResult<TRow[]>> {
    try {
      const { data, error } = await this.client
        .from(this.tableName)
        .select('*');

      if (error) throw error;

      return {
        success: true,
        data: data as TRow[],
      };
    } catch (error: any) {
      console.error(`Error finding all ${String(this.tableName)}:`, error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Create a new record
   */
  async create(data: TInsert): Promise<RepositoryResult<TRow>> {
    try {
      const { data: result, error } = await this.client
        .from(this.tableName)
        .insert(data as any)
        .select()
        .single();

      if (error) throw error;

      return {
        success: true,
        data: result as TRow,
      };
    } catch (error: any) {
      console.error(`Error creating ${String(this.tableName)}:`, error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Update a record by ID
   */
  async update(id: number, data: TUpdate): Promise<RepositoryResult<TRow>> {
    try {
      const { data: result, error } = await this.client
        .from(this.tableName)
        .update(data as any)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      return {
        success: true,
        data: result as TRow,
      };
    } catch (error: any) {
      console.error(`Error updating ${String(this.tableName)}:`, error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Delete a record by ID
   */
  async delete(id: number): Promise<RepositoryResult<boolean>> {
    try {
      const { error } = await this.client
        .from(this.tableName)
        .delete()
        .eq('id', id);

      if (error) throw error;

      return {
        success: true,
        data: true,
      };
    } catch (error: any) {
      console.error(`Error deleting ${String(this.tableName)}:`, error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }

  /**
   * Count records
   */
  async count(): Promise<RepositoryResult<number>> {
    try {
      const { count, error } = await this.client
        .from(this.tableName)
        .select('*', { count: 'exact', head: true });

      if (error) throw error;

      return {
        success: true,
        data: count || 0,
      };
    } catch (error: any) {
      console.error(`Error counting ${String(this.tableName)}:`, error);
      return {
        success: false,
        error: error.message || 'Unknown error occurred',
      };
    }
  }
}

