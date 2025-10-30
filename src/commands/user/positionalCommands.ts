import { Context, Markup } from 'telegraf';
import { formatPositionDetails } from '../../utils/format';
import { getOrCreateUser, getPositionByAddress } from '../../services/userService';
// PublicKey is needed indirectly when the queue tasks are processed
import { LoadingAnimation } from '../../utils/loadingAnimation';
import { TransactionQueue } from '../../services/redis/transactionQueueCompat';
import { getPositionData } from '../../utils/tasks/queueTasks';
import { fetchTokenPrices } from '../../utils/tokenUtils/tokenPrices';

// Store position data with short IDs to avoid Telegram callback data size limits
// This is now handled globally in queueTasks.ts
// const positionDataMapping = new Map<
//   string,
//   {
//     positionAddress: string;
//     pairAddress: string;
//     lpType: string;
//     lowerBinId?: number;
//     upperBinId?: number;
//     fullPosition?: any; // Store the full position object for displaying details
//   }
// >();

// Make sure we have access to the global position data mapping
declare global {
  var positionDataMapping: Map<string, any>;
}

/**
 * Show user's LP positions
 * @param ctx Telegram context
 */
export async function showUserPositions(ctx: Context): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      await ctx.reply('🔴 Error: Could not identify user.');
      return;
    }

    // Show loading animation
    const loadingMsg = await ctx.reply('⏳ Fetching your positions...');

    // Get transaction queue
    const txQueue = await TransactionQueue.getInstance();

    // Add position fetching to queue and return immediately
    await txQueue.addToQueue(userId, 'POSITION_FETCH', {
      chatId: ctx.chat?.id,
      userId,
      userWallet: (await getOrCreateUser(ctx))?.wallet_address,
      includeHistory: false,
      filterStatus: 'open',
    });

    await ctx.deleteMessage(loadingMsg.message_id);

    // Inform user if they're queued behind other operations
    const queueLength = await txQueue.getQueueLength(userId);
    if (queueLength > 1) {
      await ctx.reply(`⏳ Your request has been queued. Position: ${queueLength}`);
    }
  } catch (error) {
    console.error('Error in showUserPositions:', error);
    await ctx.reply('🔴 An error occurred while fetching your positions. Please try again later.');
  }
}

/**
 * Register position-related button handlers
 * @param bot Telegraf bot instance with action method
 */
export function registerPositionButtons(bot: any): void {
  // Handle position view action - show detailed position card
  bot.action(/view_position_(.+)/, async (ctx: Context) => {
    try {
      // Extract position ID from callback data
      const positionId = (ctx as any).match[1];
      const userId = ctx.from?.id;

      if (!userId) {
        await ctx.answerCbQuery('Error: User not found');
        return;
      }

      // Get position data from global mapping (shared across instances via Redis)
      const positionData = await getPositionData(userId, positionId);

      if (!positionData) {
        await ctx.answerCbQuery('Position data not found or expired. Please refresh positions.');
        return;
      }

      // Show loading indicator
      const loadingmessage = await ctx.reply('⏳ Loading position details...');
      // Get user wallet for this position from user service
      const user = await getOrCreateUser(ctx);
      if (!user || !user.wallet_address) {
        await ctx.telegram.editMessageText(
          ctx.chat.id,
          loadingmessage.message_id,
          undefined,
          'Error: Your wallet is not connected.',
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('View Position', `view_position_${positionId}`)],
            ]),
          }
        );
        return;
      }

      try {
        // Format detailed position info
        const position = positionData;
        const tokenPrices = await fetchTokenPrices([
          position.token0Mint,
          position.token1Mint,
        ]);
        const token0Price = tokenPrices[position.token0Mint] || 0;
        const token1Price = tokenPrices[position.token1Mint] || 0;
        const formattedDetails = await formatPositionDetails(position, {
          token0Price,
          token1Price,
        });

        // Extract text from formatted details
        const formattedText =
          typeof formattedDetails === 'string'
            ? formattedDetails
            : formattedDetails.text || 'Position details';

        // Determine if position is manual (only show rebalance button for manual positions)
        const positionDataDb = await getPositionByAddress(position.positionAddress);
        const isManualPosition = positionDataDb?.lp_type === 'manual';

        // Create keyboard buttons
        const buttons = [
          ...formattedDetails.buttons,
          [Markup.button.callback('Close & Swap to SOL', `remove_liquidity_${positionId}`)],
        ];

        // Add rebalance button for manual positions
        if (isManualPosition) {
          buttons.push([
            Markup.button.callback('🔄 Rebalance Position', `rebalance_pos_${positionId}`),
          ]);
        }

        // Add refresh button
        buttons.push([Markup.button.callback('🔄 Refresh', `refresh_pos_${position.positionId}`)]);

        await ctx.telegram.editMessageText(
          ctx.chat.id,
          loadingmessage.message_id,
          undefined,
          formattedText,
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard(buttons),
          }
        );
      } catch (error) {
        console.error('Error formatting position details:', error);
        await ctx.telegram.editMessageText(
          ctx.chat.id,
          loadingmessage.message_id,
          undefined,
          'Error displaying position details. Please try again.',
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('View Position', `view_position_${positionId}`)],
            ]),
          }
        );
      }
    } catch (error) {
      console.error('Error handling view_position action:', error);
      await ctx.answerCbQuery('Error viewing position');
    }
  });

  // Handle "back to positions list" action
  bot.action('back_to_positions_list', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Returning to positions list...');

      // Delete the current message
      await ctx.deleteMessage().catch(() => {});

      // Show positions again
      await showUserPositions(ctx);
    } catch (error) {
      console.error('Error returning to positions list:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle position refresh action
  bot.action(/refresh_pos_(.+)/, async (ctx: Context) => {
    try {
      // Extract position ID from callback data
      const positionId = (ctx as any).match[1];
      const userId = ctx.from?.id;

      if (!userId) {
        await ctx.answerCbQuery('Error: User not found');
        return;
      }

      // Acknowledge the user's request
      await ctx.answerCbQuery('Refreshing position data...');

      // Show loading indicator message
      const loadingAnimation = new LoadingAnimation(ctx, 'Refreshing position data...');
      await loadingAnimation.start();

      // Get position data from global mapping or Redis
      const positionData = await getPositionData(userId, positionId);

      if (!positionData) {
        await loadingAnimation.stop(
          'Position data not found. Please go back to position list and try again.'
        );
        return;
      }

      // Extract position details
      const position = positionData;
      const positionAddress = position.positionAddress || '';
      const poolAddress = position.pairAddress || '';

      // Get user wallet for this position
      const user = await getOrCreateUser(ctx);
      if (!user || !user.wallet_address) {
        await loadingAnimation.stop('Error: Your wallet is not connected.');
        return;
      }

      // Add the task to the queue for processing
      const txQueue = TransactionQueue.getInstance();
      await txQueue.addToQueue(userId, 'POSITION_REFRESH', {
        chatId: ctx.chat?.id,
        messageId: (ctx as any).update?.callback_query?.message?.message_id,
        userId: userId,
        positionId,
        positionAddress,
        poolAddress,
        userWallet: user.wallet_address,
        loadingAnimation,
      });

      // No need to stop the animation here, the task handler will handle it
    } catch (error) {
      console.error('Error handling refresh position action:', error);
      await ctx.answerCbQuery('Error refreshing position. Please try again later.');
    }
  });

  // Handle position removal action
  bot.action(/remove_liquidity_(.+)/, async (ctx: Context) => {
    try {
      const positionId = (ctx as any).match[1];
      const userId = ctx.from?.id;
      console.log('positionId', positionId);
      console.log('userId', userId);

      if (!userId) {
        await ctx.answerCbQuery('Could not identify user.');
        return;
      }

      await ctx.answerCbQuery('Preparing to remove liquidity...');

      // Get position data from our mapping
      const positionData = await getPositionData(userId, positionId);
      if (!positionData) {
        await ctx.reply(
          '🔴 Position information not found. Please try viewing your positions again.'
        );
        return;
      }
      const txQueue = await TransactionQueue.getInstance();
      await txQueue.addToQueue(userId, 'LP_REMOVE', {
        chatId: ctx.chat?.id,
        messageId: ctx.callbackQuery?.message?.message_id,
        positionId,
        positionAddress: positionData?.positionAddress,
        poolAddress: positionData?.pairAddress,
        userWallet: (await getOrCreateUser(ctx))?.wallet_address,
        tokenXSymbol: 'Unknown',
        tokenYSymbol: 'Unknown',
        autoConvertToSol: true,
      });

      // Inform user if they're queued behind other operations (using a different message since we already edited the message)
      const queueLength = await txQueue.getQueueLength(userId);
      if (queueLength > 1) {
        await ctx.reply(
          `⏳ Your position removal request has been queued. Position: ${queueLength}`
        );
      }
    } catch (error) {
      console.error('Error preparing liquidity removal:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Cancel liquidity removal
  bot.action('cancel_remove_liquidity', async (ctx: Context) => {
    await ctx.answerCbQuery('Operation cancelled');
    await ctx.deleteMessage();
    await ctx.reply('🟢 Liquidity removal cancelled.');
  });

  // Add a new action handler for the rebalance button
  bot.action(/rebalance_pos_(.+)/, async (ctx: Context) => {
    try {
      const positionId = (ctx as any).match[1];
      const userId = ctx.from?.id;

      if (!userId) {
        await ctx.answerCbQuery('Could not identify user.');
        return;
      }

      await ctx.answerCbQuery('Preparing to rebalance position...');

      // Get position data from our mapping
      const positionData = await getPositionData(userId, positionId);
      if (!positionData) {
        await ctx.reply(
          '🔴 Position information not found. Please try viewing your positions again.'
        );
        return;
      }

      // Get user data
      const user = await getOrCreateUser(ctx);
      if (!user || !user.wallet_address) {
        await ctx.reply('Error: Your wallet is not connected.');
        return;
      }

      // Check if position is already in range
      const isOutOfRange =
        positionData.activeId < positionData.lowerBinId ||
        positionData.activeId > positionData.upperBinId;

      if (!isOutOfRange) {
        // If position is already in range, inform the user
        await ctx.reply('✅ Position is already in range. No rebalancing needed.', {
          ...Markup.inlineKeyboard([
            [Markup.button.callback('View Position', `view_position_${positionId}`)],
          ]),
        });
        return;
      }

      // Create loading message
      const message = await ctx.reply(
        '⏳ *Preparing to rebalance your position...*\n\n' +
          `This will remove your liquidity from ${positionData.token0Symbol}-${positionData.token1Symbol}, ` +
          'swap tokens to SOL, and then add balanced liquidity back to the position.',
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([[Markup.button.callback('❌ Cancel', 'cancel_rebalance')]]),
        }
      );

      // Queue the rebalance task
      const txQueue = await TransactionQueue.getInstance();
      await txQueue.addToQueue(userId, 'LP_REBALANCE', {
        chatId: ctx.chat?.id,
        messageId: message.message_id,
        positionId,
        positionAddress: positionData.positionAddress,
        poolAddress: positionData.poolAddress,
        userWallet: user.wallet_address,
        tokenXSymbol: positionData.token0Symbol,
        tokenYSymbol: positionData.token1Symbol,
        tokenXMint: positionData.token0Mint,
        tokenYMint: positionData.token1Mint,
        tokenXDecimals: positionData.token0Decimals,
        tokenYDecimals: positionData.token1Decimals,
        lowerBinId: positionData.lowerBinId,
        upperBinId: positionData.upperBinId,
        activeBinId: positionData.activeId,
        userId: user.id,
      });

      // Inform user if they're queued behind other operations
      const queueLength = await txQueue.getQueueLength(userId);
      if (queueLength > 1) {
        await ctx.reply(
          `⏳ Your position rebalance request has been queued. Position: ${queueLength}`
        );
      }
    } catch (error) {
      console.error('Error preparing position rebalance:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Add a cancel rebalance action
  bot.action('cancel_rebalance', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Rebalance operation cancelled');
      await ctx.deleteMessage().catch(() => {});
    } catch (error) {
      console.error('Error cancelling rebalance:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });
}

/**
 * Get position data by ID
 * @param positionId The position ID
 * @returns Position data or undefined if not found
 */
export function getPositionDataById(positionId: string):
  | {
      positionAddress: string;
      pairAddress: string;
      lpType: string;
      lowerBinId?: number;
      upperBinId?: number;
    }
  | undefined {
  return global.positionDataMapping.get(positionId);
}
