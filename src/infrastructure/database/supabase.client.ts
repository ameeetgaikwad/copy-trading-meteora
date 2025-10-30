/**
 * Supabase Database Client
 * Singleton client for managing Supabase database connections
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Database } from '../../core/types/database.types';
import { config } from '../../core/config';

/**
 * Supabase client singleton
 */
class SupabaseDatabaseClient {
  private static instance: SupabaseDatabaseClient;
  private client: SupabaseClient<Database> | null = null;

  private constructor() {}

  /**
   * Get singleton instance
   */
  public static getInstance(): SupabaseDatabaseClient {
    if (!SupabaseDatabaseClient.instance) {
      SupabaseDatabaseClient.instance = new SupabaseDatabaseClient();
    }
    return SupabaseDatabaseClient.instance;
  }

  /**
   * Initialize the Supabase client
   */
  public initialize(): SupabaseClient<Database> {
    if (this.client) {
      return this.client;
    }

    const { supabaseUrl, supabaseServiceKey } = config.database;

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error(
        'Missing Supabase credentials. Ensure SUPABASE_URL and SUPABASE_SERVICE_KEY are set in environment variables.'
      );
    }

    this.client = createClient<Database>(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: false,
      },
    });

    console.log('✅ Supabase client initialized successfully');
    return this.client;
  }

  /**
   * Get the Supabase client (initializes if not already)
   */
  public getClient(): SupabaseClient<Database> {
    if (!this.client) {
      return this.initialize();
    }
    return this.client;
  }

  /**
   * Check if client is initialized
   */
  public isInitialized(): boolean {
    return this.client !== null;
  }
}

// Export singleton instance methods
export const supabaseClient = SupabaseDatabaseClient.getInstance();
export const getSupabaseClient = () => supabaseClient.getClient();
export const initSupabase = () => supabaseClient.initialize();

