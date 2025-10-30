/**
 * TypeScript definitions for Supabase database tables
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      users: {
        Row: {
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
        };
        Insert: {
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
        };
        Update: {
          id?: number;
          telegram_id?: number;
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
        };
      };
      tracked_traders: {
        Row: {
          id: number;
          user_id: number;
          address: string;
          name: string | null;
          max_lp_amount: number | null;
          is_active: boolean;
          added_at: string;
          last_processed_signature: string | null;
        };
        Insert: {
          id?: number;
          user_id: number;
          address: string;
          name?: string | null;
          max_lp_amount?: number | null;
          is_active?: boolean;
          added_at?: string;
          last_processed_signature?: string | null;
        };
        Update: {
          id?: number;
          user_id?: number;
          address?: string;
          name?: string | null;
          max_lp_amount?: number | null;
          is_active?: boolean;
          added_at?: string;
          last_processed_signature?: string | null;
        };
      };
      trade_settings: {
        Row: {
          id: number;
          user_id: number;
          default_sol_amount: number;
          max_slippage: number;
          auto_compound: boolean;
          notify_on_trade: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          user_id: number;
          default_sol_amount?: number;
          max_slippage?: number;
          auto_compound?: boolean;
          notify_on_trade?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: number;
          user_id?: number;
          default_sol_amount?: number;
          max_slippage?: number;
          auto_compound?: boolean;
          notify_on_trade?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      global_user_settings: {
        Row: {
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
        };
        Insert: {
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
        };
        Update: {
          id?: number;
          user_id?: number;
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
        };
      };
      positions: {
        Row: {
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
          total_value_usd_closed: number | null; // 🔧 New field added
          lower_bin_id: number;
          upper_bin_id: number;
          active_bin_id: number | null;
          is_in_range: boolean;
          created_at: string;
          closed_at: string | null;
          profit_usd: number | null;
          status: 'open' | 'closed' | 'error';
          transaction_signature: string;
          lp_type: string | null;
          source_position_address: string | null;
        };
        Insert: {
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
          total_value_usd_closed?: number | null; // 🔧 New field added
          lower_bin_id: number;
          upper_bin_id: number;
          active_bin_id?: number | null;
          is_in_range?: boolean;
          created_at?: string;
          closed_at?: string | null;
          profit_usd?: number | null;
          status?: 'open' | 'closed' | 'error';
          transaction_signature: string;
          lp_type?: string | null;
          source_position_address?: string | null;
        };
        Update: {
          id?: number;
          user_id?: number;
          trader_id?: number;
          pool_address?: string;
          position_address?: string;
          token0_symbol?: string;
          token1_symbol?: string;
          token0_mint?: string;
          token1_mint?: string;
          token0_decimals?: number;
          token1_decimals?: number;
          token0_amount?: string;
          token1_amount?: string;
          token0_price_usd?: number | null;
          token1_price_usd?: number | null;
          total_value_usd?: number | null;
          total_value_usd_closed?: number | null; // 🔧 New field added
          lower_bin_id?: number;
          upper_bin_id?: number;
          active_bin_id?: number | null;
          is_in_range?: boolean;
          created_at?: string;
          closed_at?: string | null;
          profit_usd?: number | null;
          status?: 'open' | 'closed' | 'error';
          transaction_signature?: string;
          lp_type?: string | null;
          source_position_address?: string | null;
        };
      };

      referrals: {
        Row: {
          id: number;
          referrer_id: number;
          referred_id: number;
          created_at: string;
          total_lp_volume: number;
        };
        Insert: {
          id?: number;
          referrer_id: number;
          referred_id: number;
          created_at?: string;
          total_lp_volume?: number;
        };
        Update: {
          id?: number;
          referrer_id?: number;
          referred_id?: number;
          created_at?: string;
          total_lp_volume?: number;
        };
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}
