/**
 * Database interface for managing user data via Supabase
 */
import { getSupabaseClient } from './supabaseClient';
import { addAddressToWebhook, removeAddressFromWebhook } from '../services/heliusService';
import { CONFIG } from '../configs/config';

// Define the User interface for TypeScript
export interface IUser {
  id?: number;
  telegram_id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  wallet_address?: string;
  deprecated_wallet_private_key?: string; // Deprecated - Keep for backward compatibility
  privy_wallet_id?: string;
  wallet_created_at?: Date;
  wallet_chain_type?: string;
  target_traders?: {
    address: string;
    name?: string;
    max_lp_amount?: number; // In SOL
    is_active: boolean;
    last_processed_signature?: string;
  }[];
  is_subscribed: boolean;
  subscription_end_date?: Date;
  created_at?: Date;
  updated_at?: Date;
  referral_code?: string;
  referred_by?: number;
}

/**
 * Create or update a user in the database
 * @param telegramUser User data from Telegram
 * @returns The created/updated user
 */
export async function createOrUpdateUser(telegramUser: {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}): Promise<IUser | null> {
  try {
    const supabase = getSupabaseClient();

    // Check if user exists
    const { data: existingUser } = await supabase
      .from('users')
      .select('*')
      .eq('telegram_id', telegramUser.id)
      .single();

    if (existingUser) {
      // Update existing user
      const { data, error } = await supabase
        .from('users')
        .update({
          username: telegramUser.username,
          first_name: telegramUser.first_name,
          last_name: telegramUser.last_name,
          updated_at: new Date(),
        })
        .eq('telegram_id', telegramUser.id)
        .select()
        .single();

      if (error) throw error;
      return data;
    } else {
      // Create new user
      const { data, error } = await supabase
        .from('users')
        .insert({
          telegram_id: telegramUser.id,
          username: telegramUser.username,
          first_name: telegramUser.first_name,
          last_name: telegramUser.last_name,
          is_subscribed: false,
          target_traders: [],
          created_at: new Date(),
          updated_at: new Date(),
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    }
  } catch (error) {
    console.error('Error creating/updating user:', error);
    return null;
  }
}

/**
 * Get a user by Telegram ID
 * @param telegramId The Telegram user ID
 * @returns The user or null if not found
 */
export async function getUserByTelegramId(telegramId: number): Promise<IUser | null> {
  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('telegram_id', telegramId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        // No rows returned
        return null;
      }
      throw error;
    }

    return data;
  } catch (error) {
    console.error('Error getting user:', error);
    return null;
  }
}

/**
 * Add a target trader to user's tracking list
 * @param telegramId User's Telegram ID
 * @param address The trader's Solana address
 * @param name Optional name for the trader
 * @param maxLpAmount Optional maximum LP amount in SOL
 * @returns Updated user or null on error
 */
export async function addTargetTrader(
  telegramId: number,
  address: string,
  name?: string,
  maxLpAmount?: number
): Promise<IUser | null> {
  try {
    const supabase = getSupabaseClient();

    // Get the current user
    const user = await getUserByTelegramId(telegramId);
    if (!user) {
      console.log(`User ${telegramId} not found`);
      return null;
    }

    // Initialize target_traders if it doesn't exist
    const targetTraders = user.target_traders || [];

    // Check if trader already exists in user's list
    const traderIndex = targetTraders.findIndex(t => t.address === address);

    if (traderIndex >= 0) {
      // Update existing trader
      targetTraders[traderIndex] = {
        ...targetTraders[traderIndex],
        name: name || targetTraders[traderIndex].name,
        max_lp_amount:
          maxLpAmount !== undefined ? maxLpAmount : targetTraders[traderIndex].max_lp_amount,
        is_active: true,
      };
    } else {
      // Add new trader
      targetTraders.push({
        address,
        name,
        max_lp_amount: maxLpAmount,
        is_active: true,
      });

      // Register the new trader address with Helius webhook
      if (CONFIG.USE_HELIUS_WEBHOOK === 'true') {
        try {
          await addAddressToWebhook(address);
        } catch (error) {
          console.error(`Failed to register trader address with Helius webhook: ${address}`, error);
          // Continue with adding the trader to the database even if webhook registration fails
        }
      }
    }

    // Update the user
    const { data, error } = await supabase
      .from('users')
      .update({ target_traders: targetTraders, updated_at: new Date() })
      .eq('telegram_id', telegramId)
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error adding target trader:', error);
    return null;
  }
}

/**
 * Remove a target trader from user's tracking list
 * @param telegramId User's Telegram ID
 * @param address The trader's Solana address
 * @returns Updated user or null on error
 */
export async function removeTargetTrader(
  telegramId: number,
  address: string
): Promise<IUser | null> {
  try {
    const supabase = getSupabaseClient();

    // Get the current user
    const user = await getUserByTelegramId(telegramId);
    if (!user || !user.target_traders) {
      return null;
    }

    // Filter out the trader to remove
    const updatedTraders = user.target_traders.filter(trader => trader.address !== address);

    // Check if the address was actually removed
    if (user.target_traders.length > updatedTraders.length) {
      // Check if any other users are still tracking this address
      const { data: usersTrackingThisAddress } = await supabase
        .from('users')
        .select('id')
        .neq('telegram_id', telegramId)
        .contains('target_traders', [{ address }]);

      // If no other users are tracking this address, remove it from Helius webhook
      if (
        (!usersTrackingThisAddress || usersTrackingThisAddress.length === 0) &&
        CONFIG.USE_HELIUS_WEBHOOK === 'true'
      ) {
        try {
          await removeAddressFromWebhook(address);
        } catch (error) {
          console.error(`Failed to remove trader address from Helius webhook: ${address}`, error);
          // Continue with removing the trader from the database even if webhook removal fails
        }
      }
    }

    // Update the user
    const { data, error } = await supabase
      .from('users')
      .update({ target_traders: updatedTraders, updated_at: new Date() })
      .eq('telegram_id', telegramId)
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error removing target trader:', error);
    return null;
  }
}

/**
 * Set user's Solana wallet credentials
 * @param telegramId User's Telegram ID
 * @param publicKey Wallet public key
 * @param privateKey Wallet private key (will be encrypted)
 * @returns Updated user or null on error
 */
export async function setWalletCredentials(
  telegramId: number,
  publicKey: string,
  privateKey: string
): Promise<IUser | null> {
  try {
    const supabase = getSupabaseClient();

    // In a real implementation, privateKey should be encrypted before storing
    const { data, error } = await supabase
      .from('users')
      .update({
        wallet_public_key: publicKey,
        wallet_private_key: privateKey,
        updated_at: new Date(),
      })
      .eq('telegram_id', telegramId)
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error setting wallet credentials:', error);
    return null;
  }
}

/**
 * Get all subscribed users with active target traders
 * @returns Array of users with subscription
 */
export async function getSubscribedUsers(): Promise<IUser[]> {
  try {
    const supabase = getSupabaseClient();
    const now = new Date().toISOString();

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('is_subscribed', true)
      .or(`subscription_end_date.gt.${now},subscription_end_date.is.null`);

    if (error) throw error;

    // Filter users to only include those with active traders
    return (data || []).filter(
      (user: IUser) => user.target_traders && user.target_traders.some(trader => trader.is_active)
    );
  } catch (error) {
    console.error('Error getting subscribed users:', error);
    return [];
  }
}

/**
 * Update a user's wallet with Privy wallet information
 * @param telegramId The Telegram ID of the user
 * @param walletData The wallet data from Privy
 * @returns True if successful, false otherwise
 */
export async function updateUserWithPrivyWallet(
  telegramId: number,
  walletData: {
    id: string;
    address: string;
    chain_type: string;
    created_at: number;
  }
): Promise<boolean> {
  try {
    const supabase = getSupabaseClient();

    const { error } = await supabase
      .from('users')
      .update({
        wallet_address: walletData.address,
        privy_wallet_id: walletData.id,
        wallet_chain_type: walletData.chain_type,
        wallet_created_at: new Date(walletData.created_at).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('telegram_id', telegramId);

    if (error) {
      console.error('Error updating user with Privy wallet:', error);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Error in updateUserWithPrivyWallet:', error);
    return false;
  }
}

/**
 * Get user by Privy wallet ID
 * @param privyWalletId The Privy wallet ID
 * @returns The user or null if not found
 */
export async function getUserByPrivyWalletId(privyWalletId: string): Promise<IUser | null> {
  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('privy_wallet_id', privyWalletId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        // No rows returned
        return null;
      }
      throw error;
    }

    return data;
  } catch (error) {
    console.error('Error getting user by Privy wallet ID:', error);
    return null;
  }
}

/**
 * Get Privy wallet details for a user
 * @param telegramId The Telegram ID of the user
 * @returns Wallet information or null if not found
 */
export async function getUserWalletInfo(telegramId: number): Promise<{
  walletAddress: string | null;
  privyWalletId: string | null;
  walletCreatedAt: Date | null;
  walletChainType: string | null;
} | null> {
  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from('users')
      .select('wallet_address, privy_wallet_id, wallet_created_at, wallet_chain_type')
      .eq('telegram_id', telegramId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        // No rows returned
        return null;
      }
      throw error;
    }

    return {
      walletAddress: data.wallet_address,
      privyWalletId: data.privy_wallet_id,
      walletCreatedAt: data.wallet_created_at ? new Date(data.wallet_created_at) : null,
      walletChainType: data.wallet_chain_type,
    };
  } catch (error) {
    console.error('Error getting user wallet info:', error);
    return null;
  }
}

export default {
  createOrUpdateUser,
  getUserByTelegramId,
  addTargetTrader,
  removeTargetTrader,
  setWalletCredentials,
  getSubscribedUsers,
  updateUserWithPrivyWallet,
  getUserByPrivyWalletId,
  getUserWalletInfo,
};
