/**
 * Database Type Definitions
 * TypeScript definitions for all database models and operations
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/**
 * User status types
 */
export type UserStatus = 'active' | 'inactive' | 'banned';
export type SubscriptionTier = 'free' | 'basic' | 'premium' | 'enterprise';
export type PositionStatus = 'open' | 'closed' | 'error';
export type LPType = 'meteora' | 'orca' | 'raydium';

/**
 * Main database schema
 */
export interface Database {
  public: {
    Tables: {
      users: {
        Row: UserRecord;
        Insert: UserInsert;
        Update: UserUpdate;
      };
      tracked_traders: {
        Row: TrackedTraderRecord;
        Insert: TrackedTraderInsert;
        Update: TrackedTraderUpdate;
      };
      trade_settings: {
        Row: TradeSettingsRecord;
        Insert: TradeSettingsInsert;
        Update: TradeSettingsUpdate;
      };
      global_user_settings: {
        Row: GlobalUserSettingsRecord;
        Insert: GlobalUserSettingsInsert;
        Update: GlobalUserSettingsUpdate;
      };
      positions: {
        Row: PositionRecord;
        Insert: PositionInsert;
        Update: PositionUpdate;
      };
      referrals: {
        Row: ReferralRecord;
        Insert: ReferralInsert;
        Update: ReferralUpdate;
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

/**
 * User table types
 */
export interface UserRecord {
  id: number;
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  wallet_address: string | null;
  privy_wallet_id: string | null;
  wallet_created_at: string | null;
  wallet_chain_type: string | null;
  is_subscribed: boolean;
  subscription_tier: string | null;
  subscription_end_date: string | null;
  created_at: string;
  updated_at: string;
  referral_code: string | null;
  referred_by: number | null;
}

export interface UserInsert {
  id?: number;
  telegram_id: number;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  wallet_address?: string | null;
  privy_wallet_id?: string | null;
  wallet_created_at?: string | null;
  wallet_chain_type?: string | null;
  is_subscribed?: boolean;
  subscription_tier?: string | null;
  subscription_end_date?: string | null;
  created_at?: string;
  updated_at?: string;
  referral_code?: string | null;
  referred_by?: number | null;
}

export interface UserUpdate extends Partial<UserInsert> {}

/**
 * Tracked traders table types
 */
export interface TrackedTraderRecord {
  id: number;
  user_id: number;
  address: string;
  name: string | null;
  max_lp_amount: number | null;
  is_active: boolean;
  added_at: string;
  last_processed_signature: string | null;
}

export interface TrackedTraderInsert {
  id?: number;
  user_id: number;
  address: string;
  name?: string | null;
  max_lp_amount?: number | null;
  is_active?: boolean;
  added_at?: string;
  last_processed_signature?: string | null;
}

export interface TrackedTraderUpdate extends Partial<TrackedTraderInsert> {}

/**
 * Trade settings table types
 */
export interface TradeSettingsRecord {
  id: number;
  user_id: number;
  default_sol_amount: number;
  max_slippage: number;
  auto_compound: boolean;
  notify_on_trade: boolean;
  created_at: string;
  updated_at: string;
}

export interface TradeSettingsInsert {
  id?: number;
  user_id: number;
  default_sol_amount?: number;
  max_slippage?: number;
  auto_compound?: boolean;
  notify_on_trade?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface TradeSettingsUpdate extends Partial<TradeSettingsInsert> {}

/**
 * Global user settings table types
 */
export interface GlobalUserSettingsRecord {
  id: number;
  user_id: number;
  default_sol_amount: number;
  max_slippage: number;
  auto_compound: boolean;
  notify_on_trade: boolean;
  priority_fee: number;
  rebalance: boolean;
  degen_mode: boolean;
  is_fast_rpc: boolean;
  created_at: string;
  updated_at: string;
}

export interface GlobalUserSettingsInsert {
  id?: number;
  user_id: number;
  default_sol_amount?: number;
  max_slippage?: number;
  auto_compound?: boolean;
  notify_on_trade?: boolean;
  priority_fee?: number;
  rebalance?: boolean;
  degen_mode?: boolean;
  is_fast_rpc?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface GlobalUserSettingsUpdate extends Partial<GlobalUserSettingsInsert> {}

/**
 * Positions table types
 */
export interface PositionRecord {
  id: number;
  user_id: number;
  trader_id: number;
  pool_address: string;
  position_address: string;
  token0_symbol: string;
  token1_symbol: string;
  token0_mint: string;
  token1_mint: string;
  token0_decimals: number;
  token1_decimals: number;
  token0_amount: string;
  token1_amount: string;
  token0_price_usd: number | null;
  token1_price_usd: number | null;
  total_value_usd: number | null;
  total_value_usd_closed: number | null;
  lower_bin_id: number;
  upper_bin_id: number;
  active_bin_id: number | null;
  is_in_range: boolean;
  created_at: string;
  closed_at: string | null;
  profit_usd: number | null;
  status: PositionStatus;
  transaction_signature: string;
  lp_type: string | null;
  source_position_address: string | null;
}

export interface PositionInsert {
  id?: number;
  user_id: number;
  trader_id: number;
  pool_address: string;
  position_address: string;
  token0_symbol: string;
  token1_symbol: string;
  token0_mint: string;
  token1_mint: string;
  token0_decimals: number;
  token1_decimals: number;
  token0_amount: string;
  token1_amount: string;
  token0_price_usd?: number | null;
  token1_price_usd?: number | null;
  total_value_usd?: number | null;
  total_value_usd_closed?: number | null;
  lower_bin_id: number;
  upper_bin_id: number;
  active_bin_id?: number | null;
  is_in_range?: boolean;
  created_at?: string;
  closed_at?: string | null;
  profit_usd?: number | null;
  status?: PositionStatus;
  transaction_signature: string;
  lp_type?: string | null;
  source_position_address?: string | null;
}

export interface PositionUpdate extends Partial<PositionInsert> {}

/**
 * Referrals table types
 */
export interface ReferralRecord {
  id: number;
  referrer_id: number;
  referred_id: number;
  created_at: string;
  total_lp_volume: number;
}

export interface ReferralInsert {
  id?: number;
  referrer_id: number;
  referred_id: number;
  created_at?: string;
  total_lp_volume?: number;
}

export interface ReferralUpdate extends Partial<ReferralInsert> {}

