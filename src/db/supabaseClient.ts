/**
 * Supabase client configuration for database access
 */
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Database } from './database.types';
import { CONFIG } from '../configs/config';

// Initialize Supabase client
let supabase: SupabaseClient<Database> | null = null;

/**
 * Initialize the Supabase client with environment variables
 * @returns Initialized Supabase client
 */
export function initSupabase(): SupabaseClient<Database> {
  if (supabase) return supabase;

  const supabaseUrl = CONFIG.SUPABASE_URL;
  const supabaseKey = CONFIG.SUPABASE_SERVICE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase credentials. Please check your .env file');
  }

  // Create client with URL and key as separate parameters, not embedded in URL
  supabase = createClient<Database>(supabaseUrl, supabaseKey);
  console.log('Supabase client initialized');

  return supabase;
}

/**
 * Get the initialized Supabase client
 * @returns Supabase client
 */
export function getSupabaseClient(): SupabaseClient<Database> {
  if (!supabase) {
    return initSupabase();
  }
  return supabase;
}

export default { initSupabase, getSupabaseClient };
