/**
 * Payload for position refresh task handler
 */
export interface PositionRefreshPayload {
  chatId: number;
  messageId: number;
  userId: number;
  positionId: string;
  positionAddress: string;
  poolAddress: string;
  userWallet: string;
  loadingAnimation?: any;
}

import { storePositionData } from '../tasks/queueTasks';

/**
 * Handler for the POSITION_REFRESH task
 */
export async function handlePositionRefreshTask(payload: PositionRefreshPayload) {
  const { chatId, messageId, userId, positionId, positionAddress, poolAddress, userWallet } =
    payload;

  try {
    console.log(`Refreshing position ${positionId} at address ${positionAddress}`);
    console.log(`Pool address: ${poolAddress}, User wallet: ${userWallet}`);

    // Import and call the actual implementation
    const { fetchSinglePosition } = require('../../solana/meteora');
    const refreshedPosition = await fetchSinglePosition(positionAddress, poolAddress);

    if (!refreshedPosition) {
      console.error(`Failed to refresh position ${positionId}`);
      return { success: false, error: 'Failed to refresh position data' };
    }

    console.log(`Successfully refreshed position data for ${positionId}`);

    // Make sure the global position mapping exists
    if (typeof global.positionDataMapping === 'undefined') {
      global.positionDataMapping = new Map<string, any>();
    }

    // Store the refreshed position data with userId for proper scoping
    await storePositionData(userId, positionId, refreshedPosition);

    // Get the bot instance to send confirmation message
    const { getBot } = require('../../bot');
    const bot = getBot();

    // Format message to show position was refreshed
    const tokenPair =
      refreshedPosition.token0Symbol && refreshedPosition.token1Symbol
        ? `${refreshedPosition.token0Symbol}-${refreshedPosition.token1Symbol}`
        : 'Position';

    const valueText = refreshedPosition.totalValueUsd
      ? `Value: $${(refreshedPosition.totalValueUsd / 1_000_000).toFixed(2)}M`
      : '';

    try {
      // Update the original message if available
      if (messageId) {
        await bot.telegram.editMessageText(
          chatId,
          messageId,
          undefined,
          `✅ ${tokenPair} position refreshed!\n${valueText}`,
          {
            parse_mode: 'Markdown',
            reply_markup: {
              inline_keyboard: [
                [{ text: 'View Details', callback_data: `view_position_${positionId}` }],
                [{ text: 'Back to Positions', callback_data: 'list_positions' }],
              ],
            },
          }
        );
      } else {
        // Send a new message if no message ID available
        await bot.telegram.sendMessage(
          chatId,
          `✅ ${tokenPair} position refreshed!\n${valueText}`,
          {
            parse_mode: 'Markdown',
            reply_markup: {
              inline_keyboard: [
                [{ text: 'View Details', callback_data: `view_position_${positionId}` }],
                [{ text: 'Back to Positions', callback_data: 'list_positions' }],
              ],
            },
          }
        );
      }
    } catch (msgError) {
      console.error('Error sending refresh confirmation message:', msgError);
    }

    return { success: true, position: refreshedPosition };
  } catch (error) {
    console.error(`Error refreshing position ${positionId}:`, error);

    // Try to send an error message
    try {
      const { getBot } = require('../../bot');
      const bot = getBot();

      await bot.telegram.sendMessage(
        chatId,
        `❌ Error refreshing position. Please try again later.`,
        {
          reply_markup: {
            inline_keyboard: [[{ text: 'Back to Positions', callback_data: 'list_positions' }]],
          },
        }
      );
    } catch (msgError) {
      console.error('Error sending error message:', msgError);
    }

    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// Make sure we have access to the global position data mapping
declare global {
  var positionDataMapping: Map<string, any>;
}
