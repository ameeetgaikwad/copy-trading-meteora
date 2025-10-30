import { Connection } from '@solana/web3.js';
import { Telegraf } from 'telegraf';
import { TransactionQueue } from '../services/redis/transactionQueueCompat';

/**
 * Process an incoming Telegram webhook update
 * @param update Telegram update object
 * @param bot Telegraf bot instance
 */
export async function processWebhook(update: any, bot: Telegraf): Promise<void> {
  try {
    // Process the update with the bot
    await bot.handleUpdate(update);
  } catch (error) {
    console.error('Error processing Telegram webhook:', error);
  }
}

/**
 * Handle Helius webhook for Meteora transactions
 * Uses a queue system to process transactions without blocking
 *
 * @param signatures Array of transaction signatures
 * @param connection Solana connection
 * @param bot Telegram bot instance for notifications
 */
export async function handleWebhook(signatures: string[], connection: Connection): Promise<void> {
  try {
    // Get transaction queue
    const txQueue = await TransactionQueue.getInstance();

    // For each transaction signature
    for (const signature of signatures) {
      // Add to a special queue for webhook processing
      // This ensures we don't overload our system with too many transactions at once
      await txQueue.addToQueue(0, 'TRANSACTION_PROCESS', {
        signature,
        connection,
      });
    }
  } catch (error) {
    console.error('Error handling webhook:', error);
  }
}

export default { processWebhook, handleWebhook };
