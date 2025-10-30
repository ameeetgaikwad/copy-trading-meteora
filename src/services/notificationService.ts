/**
 * Notification service for sending messages to users
 */
import { Telegraf } from 'telegraf';
import { getTradeSettings } from './userService';
import { shortenAddress } from '../utils/format';
import { getSupabaseClient } from '../db/supabaseClient';
import { CONFIG } from '../configs/config';

// Store the bot instance
let botInstance: Telegraf | null = null;

/**
 * Initialize the notification service with the bot instance
 * @param bot Telegram bot instance
 */
export function initNotificationService(bot: Telegraf): void {
  botInstance = bot;
  console.log('Notification service initialized');
}

/**
 * Get the bot instance
 * @returns Telegram bot instance or throws error if not initialized
 */
function getBot(): Telegraf {
  if (!botInstance) {
    throw new Error('Bot not initialized in notification service');
  }
  return botInstance;
}

/**
 * Get users who are tracking a specific trader address
 * @param traderAddress Trader's Solana address
 * @param activeOnly Only return users with active tracking (default: true)
 * @returns Array of users who are tracking this trader
 */
export async function getUsersByTrackedTrader(traderAddress: string, activeOnly: boolean = true) {
  // Skip if Supabase is not enabled
  if (CONFIG.USE_SUPABASE !== 'true') {
    console.log('Supabase is disabled, cannot retrieve users');
    return [];
  }

  const supabase = getSupabaseClient();

  // First, find all tracked_traders entries for this address
  let query = supabase
    .from('tracked_traders')
    .select('*, users!inner(*)')
    .eq('address', traderAddress);

  if (activeOnly) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query;

  if (error) {
    console.error('Error getting users tracking trader:', error);
    throw new Error('Failed to get users tracking trader');
  }

  // Extract the user data
  const users = data?.map((entry: any) => entry.users) || [];
  return users;
}

/**
 * Send a notification to all users tracking a trader
 * @param traderAddress Trader's Solana address
 * @param message Message to send
 * @returns Number of notifications sent
 */
export async function notifyUsersTrackingTrader(
  traderAddress: string,
  message: string
): Promise<number> {
  try {
    // Get the bot instance
    const bot = getBot();

    // Get all users tracking this trader
    const users = await getUsersByTrackedTrader(traderAddress);

    if (users.length === 0) {
      console.log(`No users tracking trader ${traderAddress}`);
      return 0;
    }

    // Send notification to each user
    let sentCount = 0;
    for (const user of users) {
      try {
        // Check if user wants notifications
        const settings = await getTradeSettings(user.id);

        if (settings.notify_on_trade) {
          await bot.telegram.sendMessage(user.telegram_id, message, { parse_mode: 'Markdown' });
          sentCount++;
        }
      } catch (innerError) {
        console.error(`Error sending notification to user ${user.id}:`, innerError);
        // Continue with other users even if one fails
      }
    }

    console.log(
      `Sent notifications to ${sentCount}/${users.length} users tracking ${shortenAddress(traderAddress)}`
    );
    return sentCount;
  } catch (error) {
    console.error('Error sending trader notifications:', error);
    return 0;
  }
}

/**
 * Send a transaction notification to users tracking a trader
 * @param traderAddress Trader's Solana address
 * @param signature Transaction signature
 * @param poolName Name of the pool
 * @param action Action performed (e.g., "Add LP", "Remove LP")
 * @returns Number of notifications sent
 */
export async function notifyTraderTransaction(
  traderAddress: string,
  signature: string,
  poolName: string,
  action: string
): Promise<number> {
  const message =
    `📢 *Trader Activity Detected*\n\n` +
    `Your tracked trader has made a new transaction:\n\n` +
    `👤 Trader: \`${shortenAddress(traderAddress)}\`\n` +
    `🏦 Pool: ${poolName}\n` +
    `🔄 Action: ${action}\n` +
    `🔗 [View Transaction](https://solscan.io/tx/${signature})`;

  return await notifyUsersTrackingTrader(traderAddress, message);
}

export default {
  initNotificationService,
  notifyUsersTrackingTrader,
  notifyTraderTransaction,
  getUsersByTrackedTrader,
};
