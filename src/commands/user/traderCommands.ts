import { Context, Markup } from 'telegraf';
import {
  getOrCreateUser,
  getTrackedTraders,
  addTrackedTrader,
  updateTrackedTrader,
  removeTrackedTrader,
  getUserWalletByTelegramId,
} from '../../services/userService';
import { LoadingAnimation } from '../../utils/loadingAnimation';
import { Telegraf } from 'telegraf';
import { RedisStateManager } from '../../services/redis/redisStateManager';
import { shortenAddressWithLink } from '../../utils/format';

// Store user states for trader operations
interface TraderState {
  isAddingTrader: boolean;
  isEditingTrader?: boolean;
  currentField?: TraderInputField;
  traderId?: number;
  editField?: string;
  traderData: {
    address: string;
    name: string;
    maxLp: number;
    isActive?: boolean;
  };
}

// Store suggested traders in memory to avoid long callback data
const traderSuggestions = new Map();

// Initialize Redis state manager
const stateManager = RedisStateManager.getInstance();
// Store user states for trader management (legacy, will be migrated to Redis)
const traderStates = new Map<number, TraderState>();

// Trader input fields
export enum TraderInputField {
  ADDRESS = 'address',
  NAME = 'name',
  MAX_LP = 'maxLp',
}

// Global handler for trader text inputs

// This processes trader related text
export async function processTraderTextInput(ctx: Context): Promise<boolean> {
  try {
    const userId = ctx.from?.id;
    if (!userId) return false;

    // Skip if not a text message
    if (!ctx.message || !('text' in ctx.message)) return false;

    const text = ctx.message.text.trim();
    console.log(`[REDIS TRADER INPUT] Processing text: "${text}" for user ${userId}`);

    // Handle cancel command
    if (text === '/cancel') {
      if (await hasTraderStateInRedis(userId)) {
        await clearTraderStateFromRedis(userId);
        await ctx.reply('🟢 Trader operation cancelled.');
        return true;
      }
      return false;
    }

    // Check if we have an active trader state
    if (!(await hasTraderStateInRedis(userId))) {
      console.log(`[REDIS TRADER INPUT] No active trader state for user ${userId}`);
      return false;
    }

    const state = await getTraderStateFromRedis(userId);
    if (!state) {
      console.log(`[REDIS TRADER INPUT] Failed to get trader state from Redis for user ${userId}`);
      return false;
    }

    console.log(
      `[REDIS TRADER INPUT] Found state for user ${userId}, processing input for field: ${state.currentField}, trader mode: ${state.isAddingTrader ? 'ADDING' : 'EDITING'}`
    );

    // Handle trader addition
    if (state.isAddingTrader) {
      console.log(`[REDIS TRADER INPUT] Processing input for trader addition`);

      // Handle address step
      if (state.currentField === TraderInputField.ADDRESS) {
        console.log(`[REDIS TRADER INPUT] Processing trader ADDRESS: "${text}"`);

        // Basic validation for Solana address
        if (text.length < 32 || text.length > 44 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(text)) {
          await ctx.reply(
            "⚠️ That doesn't look like a valid Solana address. Please enter a valid address or type /cancel to abort."
          );
          return true;
        }

        // Update state with the address
        state.traderData.address = text;
        state.currentField = TraderInputField.NAME;

        // Save updated state
        await setTraderStateInRedis(userId, state);

        console.log(`[REDIS TRADER INPUT] Trader address set to ${text}, moving to NAME step`);

        // Prompt for name
        await ctx.reply(
          '🧙‍♂️ *Add Trader: Step 2 of 3*\n\n' +
            '✏️ Now, please give this trader a *name* to help you identify them.\n\n' +
            'This name is only visible to you and helps you recognize this trader in your list.',
          { parse_mode: 'Markdown' }
        );

        return true;
      }

      // Handle name step
      if (state.currentField === TraderInputField.NAME) {
        console.log(`[REDIS TRADER INPUT] Processing trader NAME: "${text}"`);

        // Validate name
        if (text.length < 1 || text.length > 30) {
          await ctx.reply('⚠️ Name must be between 1 and 30 characters. Please try again.');
          return true;
        }

        // Store the name
        state.traderData.name = text;
        state.currentField = TraderInputField.MAX_LP;

        // Save the updated state
        await setTraderStateInRedis(userId, state);

        console.log(`[REDIS TRADER INPUT] Name set to "${text}", moving to MAX_LP step`);

        // Prompt for max LP
        await ctx.reply(
          '🧙‍♂️ *Add Trader: Step 3 of 3*\n\n' +
            '💰 Finally, set the *maximum SOL amount* to use for each LP position copied from this trader.\n\n' +
            'This limits your exposure per position (e.g., 0.5, 1, 2.5).',
          { parse_mode: 'Markdown' }
        );

        return true;
      }
      // Handle max LP step
      else if (state.currentField === TraderInputField.MAX_LP) {
        console.log(`[REDIS TRADER INPUT] Processing trader MAX_LP: "${text}"`);

        // Validate max LP amount
        const maxLp = parseFloat(text);
        if (isNaN(maxLp) || maxLp <= 0 || maxLp > 100) {
          await ctx.reply('⚠️ Please enter a valid amount between 0.01 and 100 SOL.');
          return true;
        }

        // Store max LP
        state.traderData.maxLp = maxLp;

        // Show loading animation
        const loadingAnimation = new LoadingAnimation(ctx, 'Adding trader to your account...');
        await loadingAnimation.start();

        try {
          // Get user
          const user = await getOrCreateUser(ctx);

          console.log(`[REDIS TRADER INPUT] Adding trader:`, state.traderData);
          console.log(
            user.id,
            state.traderData.address,
            state.traderData.name,
            state.traderData.maxLp
          );
          // Add trader to database
          await addTrackedTrader(
            user.id,
            state.traderData.address,
            state.traderData.name,
            state.traderData.maxLp
          );

          // Success message
          await loadingAnimation.stop(
            `🟢 *Trader Added Successfully!*\n\n` +
              `*Name:* ${state.traderData.name}\n` +
              `*Address:* \`${state.traderData.address.slice(0, 8)}...${state.traderData.address.slice(-4)}\`\n` +
              `*Max LP:* ${state.traderData.maxLp} SOL\n\n` +
              `You'll now copy this trader's Meteora LP positions automatically.`
          );

          // Clear state
          await clearTraderStateFromRedis(userId);

          // Show updated list after a short delay
          setTimeout(() => showTrackedTraders(ctx), 1500);
        } catch (error) {
          console.error('[REDIS TRADER INPUT] Error saving trader:', error);

          // Check for specific error messages
          const errorMessage = error instanceof Error ? error.message : String(error);

          if (errorMessage.includes('maximum limit of 3 tracked traders')) {
            await loadingAnimation.stop(
              '⚠️ You have reached the maximum limit of 3 tracked traders. Please remove a trader before adding a new one.'
            );
          } else if (errorMessage.includes('cannot add your own wallet address')) {
            await loadingAnimation.stop(
              '⚠️ You cannot add your own wallet address as a trader. Please try a different address.'
            );
          } else {
            await loadingAnimation.stop('🔴 Error adding trader. Please try again later.');
          }

          await clearTraderStateFromRedis(userId);
        }

        return true;
      }
    }

    // Handle trader editing
    if (state.isEditingTrader && state.editField && state.traderId) {
      console.log(
        `[REDIS TRADER INPUT] Processing edit for trader ID ${state.traderId}, field: ${state.editField}`
      );

      // Handle name editing
      if (state.editField === 'name' && state.currentField === TraderInputField.NAME) {
        console.log(`[REDIS TRADER INPUT] Processing NAME edit: "${text}"`);

        // Validate name
        if (text.length < 1 || text.length > 30) {
          await ctx.reply('⚠️ Name must be between 1 and 30 characters. Please try again.');
          return true;
        }

        // Show loading animation
        const loadingAnimation = new LoadingAnimation(ctx, 'Updating trader name...');
        await loadingAnimation.start();

        try {
          console.log(`[REDIS TRADER INPUT] Updating trader ${state.traderId} name to "${text}"`);

          // Update the trader in database
          await updateTrackedTrader(state.traderId, { name: text });

          // Success message
          await loadingAnimation.stop(`🟢 Trader name updated to "${text}"`);

          // Clear state from Redis
          await clearTraderStateFromRedis(userId);

          // Show updated list after a short delay
          setTimeout(() => showTrackedTraders(ctx), 1500);
        } catch (error) {
          console.error('[REDIS TRADER INPUT] Error updating trader name:', error);
          await loadingAnimation.stop('🔴 Error updating trader. Please try again later.');
          await clearTraderStateFromRedis(userId);
        }

        return true;
      }

      // Handle max LP editing
      else if (state.editField === 'maxLp' && state.currentField === TraderInputField.MAX_LP) {
        console.log(`[REDIS TRADER INPUT] Processing MAX_LP edit: "${text}"`);

        // Validate max LP amount
        const maxLp = parseFloat(text);
        if (isNaN(maxLp) || maxLp <= 0 || maxLp > 100) {
          await ctx.reply('⚠️ Please enter a valid amount between 0.01 and 100 SOL.');
          return true;
        }

        // Show loading animation
        const loadingAnimation = new LoadingAnimation(ctx, 'Updating max LP amount...');
        await loadingAnimation.start();

        try {
          console.log(`[REDIS TRADER INPUT] Updating trader ${state.traderId} max LP to ${maxLp}`);

          // Update the trader in database
          await updateTrackedTrader(state.traderId, { max_lp_amount: maxLp });

          // Success message
          await loadingAnimation.stop(`🟢 Max LP amount updated to ${maxLp} SOL`);

          // Clear state from Redis
          await clearTraderStateFromRedis(userId);

          // Show updated list after a short delay
          setTimeout(() => showTrackedTraders(ctx), 1500);
        } catch (error) {
          console.error('[REDIS TRADER INPUT] Error updating max LP amount:', error);
          await loadingAnimation.stop('🔴 Error updating trader. Please try again later.');
          await clearTraderStateFromRedis(userId);
        }

        return true;
      }
    }

    return false;
  } catch (error) {
    console.error('[REDIS TRADER INPUT] Error processing trader input:', error);
    return false;
  }
}

/**
 * Register global text handler with the bot
 * @param bot Telegraf bot instance
 */
export function registerGlobalTraderHandler(bot: Telegraf): void {
  // Register the global text handler first, before any other handlers
  bot.on('text', async (ctx: Context, next) => {
    try {
      // If already marked as handled by trader handler in main commands, skip processing
      if ((ctx as any)._isHandledByTraderHandler) {
        console.log(`[GLOBAL TRADER HANDLER] Already handled in main command handler, skipping`);
        return next();
      }

      const userId = ctx.from?.id;
      if (!userId) return next();

      // Check for active trader state
      if (await hasTraderStateInRedis(userId)) {
        console.log(`[GLOBAL TRADER HANDLER] Detected active trader state for user ${userId}`);
        const processed = await processTraderTextInput(ctx);

        // Mark as handled to prevent double processing
        if (processed) {
          console.log(`[GLOBAL TRADER HANDLER] Successfully processed message, stopping chain`);
          (ctx as any)._isHandledByTraderHandler = true;
          return; // Stop middleware chain if processed
        } else {
          console.log(`[GLOBAL TRADER HANDLER] Failed to process message, continuing chain`);
        }
      }

      // If no active trader state or not processed, continue to next handler
      return next();
    } catch (error) {
      console.error('[GLOBAL TRADER HANDLER] Error in global handler:', error);
      return next();
    }
  });

  console.log('Registered global trader text handler');
}

/**
 * Show tracked traders list with edit options
 * @param ctx Telegram context
 */
export async function showTrackedTraders(ctx: Context): Promise<void> {
  try {
    const loadingMsg = await ctx.reply('⏳ Loading your tracked traders...');
    // Get user data
    const user = await getOrCreateUser(ctx);

    // Get tracked traders
    const traders = await getTrackedTraders(user.id);

    let tradersMessage = '';

    if (traders.length === 0) {
      tradersMessage +=
        'You are not tracking any traders yet.\nAdd a trader to start copy trading!';
    } else {
      tradersMessage = `👥 *Tracked Traders*\n`;
      tradersMessage += `*Currently Watching:* ${traders.length} of 3\n*Active:* ${
        traders.filter((t: any) => t.is_active).length
      } of 3\n `;

      tradersMessage += `\n`;
      traders.forEach((trader: any, index: number) => {
        const displayName = trader.name?.toUpperCase() || `USER ${index + 1}`;
        const status = trader.is_active ? '🟢 Active' : '🔴 Paused';
        const shortAddr = shortenAddressWithLink(trader.address);
        const maxLp = trader.max_lp_amount ? `${trader.max_lp_amount} SOL` : 'Not set';

        tradersMessage += `${index + 1}️⃣ *${displayName}*\n`;
        tradersMessage += `  ↳ Status:  ${status}\n`;
        tradersMessage += `  ↳ Address: ${shortAddr}\n`;
        tradersMessage += `  ↳ Max LP:  ${maxLp}\n\n`;
      });

      tradersMessage += `➕ You can add up to 3 traders \n\n`;
      tradersMessage += `🟢 / 🔴 = Toggle, ✏️ = Edit, 🗑 = Delete\n\n`;
    }

    const keyboard: any[] = [];

    traders.forEach((trader: any) => {
      const statusBtn = Markup.button.callback(
        trader.is_active ? '🟢' : '🔴',
        `toggle_trader_status_${trader.id}`
      );
      const faketext = Markup.button.callback(`${(trader.name || '').toUpperCase()}`, `noop`);
      const editBtn = Markup.button.callback('✏️', `edit_trader_${trader.id}`);
      const deleteBtn = Markup.button.callback('🗑', `delete_trader_${trader.id}`);

      keyboard.push([faketext, statusBtn, editBtn, deleteBtn]);
    });

    // Only show 'Add New Trader' button if user has fewer than 3 traders
    if (traders.length < 3) {
      keyboard.push([Markup.button.callback('➕ Add New Trader', 'add_new_trader')]);
    } else {
      keyboard.push([Markup.button.callback('⚠️ Maximum Traders Reached (3)', 'noop')]);
    }

    keyboard.push([
      Markup.button.callback('🔄 Refresh List', 'refresh_traders'),
      Markup.button.callback('↩️ Back to Menu', 'main_menu'),
    ]);

    await ctx.telegram.editMessageText(
      ctx.chat!.id,
      loadingMsg.message_id,
      undefined,
      tradersMessage,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard(keyboard),
        link_preview_options: { is_disabled: true },
      }
    );
  } catch (error) {
    console.error('Error showing tracked traders:', error);
    await ctx.reply('🔴 Error loading tracked traders. Please try again later.');
  }
}

/**
 * Start step-by-step trader addition
 * @param ctx Telegram context
 */
export async function startStepByStepTraderAddition(ctx: Context): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      await ctx.reply('🔴 Error identifying user. Please try again later.');
      return;
    }

    // Get user data
    const user = await getOrCreateUser(ctx);

    // Check if user already has 3 traders
    const traders = await getTrackedTraders(user.id);
    if (traders.length >= 3) {
      await ctx.reply(
        '⚠️ You have reached the maximum limit of 3 tracked traders. Please remove a trader before adding a new one.'
      );
      return;
    }

    // Clear any existing state first
    await clearTraderStateFromRedis(userId);

    // Initialize user state for adding trader
    const newState = {
      isAddingTrader: true,
      currentField: TraderInputField.ADDRESS,
      traderData: {
        address: '',
        name: '',
        maxLp: 0,
      },
    };

    // Set the new state in Redis
    await setTraderStateInRedis(userId, newState);

    console.log(`[REDIS] Initialized trader state for ${userId}, waiting for address input`);
    console.log(`[REDIS] New trader state:`, newState);

    // Clear intro message with step 1
    await ctx.reply(
      '🧙‍♂️ *Add Trader: Step 1 of 3*\n\n' +
        '📋 Please enter the *Solana address* of the trader you want to copy.\n\n' +
        'This is the wallet address that makes LP positions you want to copy.\n\n' +
        'You can type /cancel at any time to abort.',
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error starting step-by-step trader addition:', error);
    await ctx.reply('🔴 Error preparing trader addition form. Please try again later.');
  }
}

/**
 * Handle trader address submission
 * @param ctx Telegram context
 * @param text The submitted text (trader address)
 */
export async function handleTraderAddressSubmission(ctx: Context, text: string): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      return;
    }

    console.log(`[TRADER ADDRESS] Processing potential trader address: ${text}`);

    // Basic validation for Solana address (should be base58, ~32-44 chars)
    if (text.length < 32 || text.length > 44 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(text)) {
      await ctx.reply(
        "⚠️ That doesn't look like a valid Solana address. Please enter a valid address or type /cancel to abort."
      );
      return;
    }

    // Check if the user is trying to add their own wallet address
    const userWallet = await getUserWalletByTelegramId(userId);
    if (userWallet && userWallet === text) {
      await ctx.reply(
        '⚠️ You cannot add your own wallet address as a trader. Please enter a different address or type /cancel to abort.'
      );
      return;
    }

    // Get user and check trader count limit
    const user = await getOrCreateUser(ctx);
    const traders = await getTrackedTraders(user.id);
    if (traders.length >= 3) {
      await ctx.reply(
        '⚠️ You have reached the maximum limit of 3 tracked traders. Please remove a trader before adding a new one.'
      );
      return;
    }

    // Create state if it doesn't exist
    let state = await getTraderStateFromRedis(userId);
    if (!state || !state.isAddingTrader) {
      // This might be a direct address submission without going through the formal add flow
      // Initialize a new trader addition state
      state = {
        isAddingTrader: true,
        currentField: TraderInputField.ADDRESS,
        traderData: {
          address: '',
          name: '',
          maxLp: 0,
        },
      };

      console.log(
        `[TRADER ADDRESS] Initializing new trader addition state for direct address submission`
      );
    }

    // Update the state with the address
    state.traderData.address = text;
    state.currentField = TraderInputField.NAME;

    // Save the updated state to Redis
    await setTraderStateInRedis(userId, state);

    console.log(`[TRADER ADDRESS] Address stored: ${text}, moved to NAME step`);

    // Step 2: Prompt for name
    await ctx.reply(
      '🧙‍♂️ *Add Trader: Step 2 of 3*\n\n' +
        '✏️ Now, please give this trader a *name* to help you identify them.\n\n' +
        'This name is only visible to you and helps you recognize this trader in your list.',
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('[TRADER ADDRESS] Error handling trader address submission:', error);
    await ctx.reply('🔴 An error occurred. Please try again or use /cancel to abort.');
  }
}

/**
 * Register trader-related button handlers
 * @param bot Telegraf bot instance
 */
export function registerTraderButtons(bot: any): void {
  // Direct text message handler for trader-related operations
  bot.on('message', async (ctx: Context) => {
    // Skip if not a text message
    if (!ctx.message || !('text' in ctx.message)) return;

    // Skip if already marked as handled by main handler or global trader handler
    if ((ctx as any)._isHandledByTraderHandler) {
      console.log(`[DIRECT TRADER HANDLER] Message already handled by another handler, skipping`);
      return;
    }

    const userId = ctx.from?.id;
    if (!userId) return;

    // Get the text message content
    const text = ctx.message.text.trim();
    console.log(`[DIRECT TRADER HANDLER] Processing text: "${text}" for user ${userId}`);

    // Try to process with our processTraderTextInput function
    const processed = await processTraderTextInput(ctx);
    if (processed) {
      console.log(`[DIRECT TRADER HANDLER] Successfully processed message`);
      (ctx as any)._isHandledByTraderHandler = true;
      return;
    }

    // If we get here, there was no active trader state or it wasn't processed
    // Let other handlers take over
    console.log(
      `[DIRECT TRADER HANDLER] Not handled by trader processor, letting other handlers continue`
    );
  });

  // Add new trader button
  bot.action('add_new_trader', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage().catch(() => {});
      await startStepByStepTraderAddition(ctx);
    } catch (error) {
      console.error('Error starting trader addition:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  bot.action('noop', async (ctx: Context) => {
    await ctx.answerCbQuery(''); // silently ignore
  });

  // Edit trader values
  bot.action('edit_trader_values', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage().catch(() => {});
      await startStepByStepTraderAddition(ctx);
    } catch (error) {
      console.error('Error starting trader edit flow:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Cancel add trader
  bot.action('cancel_add_trader', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Operation cancelled');
      await ctx.deleteMessage().catch(() => {});
      await ctx.reply('🟢 Trader addition cancelled.');

      // Clear user state if exists
      if (ctx.from?.id) {
        await clearTraderStateFromRedis(ctx.from.id);
      }
    } catch (error) {
      console.error('Error cancelling add trader:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Save suggested trader
  bot.action(/save_trader_(\d+)/, async (ctx: Context) => {
    try {
      const suggestionId = parseInt((ctx as any).match[1]);

      await ctx.answerCbQuery('Saving trader...');

      const suggestion = traderSuggestions.get(suggestionId);
      if (!suggestion) {
        await ctx.reply('🔴 Suggestion not found. Please try again.');
        return;
      }

      // Show loading animation
      const loadingAnimation = new LoadingAnimation(ctx, 'Adding trader to your account...');
      await loadingAnimation.start();

      try {
        // Get user
        const user = await getOrCreateUser(ctx);

        // Add trader to database
        await addTrackedTrader(
          user.id,
          suggestion.address,
          suggestion.name,
          suggestion.max_lp_amount
        );

        // Success message
        await loadingAnimation.stop(
          `🟢 *Trader Added Successfully!*\n\n` +
            `*Name:* ${suggestion.name}\n` +
            `*Address:* \`${suggestion.address.slice(0, 8)}...\`\n` +
            `*Max LP:* ${suggestion.maxLp} SOL\n\n` +
            `You'll now copy this trader's Meteora LP positions automatically.`
        );

        // Clear the suggestion
        traderSuggestions.delete(suggestionId);

        // Show updated list after a short delay
        setTimeout(() => showTrackedTraders(ctx), 1500);
      } catch (error) {
        console.error('Error saving trader:', error);
        await loadingAnimation.stop('🔴 Error adding trader. Please try again later.');
      }
    } catch (error) {
      console.error('Error saving suggested trader:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Refresh traders list
  bot.action('refresh_traders', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Refreshing list...');
      await ctx.deleteMessage().catch(() => {});
      await showTrackedTraders(ctx);
    } catch (error) {
      console.error('Error refreshing traders:', error);
      await ctx.answerCbQuery('Error refreshing list');
    }
  });

  // Show trader edit selection UI
  bot.action('edit_existing_trader', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage().catch(() => {});

      // Show loading animation
      const loadingAnimation = new LoadingAnimation(ctx, 'Loading traders for editing...');
      await loadingAnimation.start();

      // Get user data
      const user = await getOrCreateUser(ctx);

      // Get tracked traders
      const traders = await getTrackedTraders(user.id);

      if (traders.length === 0) {
        await loadingAnimation.stop("You don't have any traders to edit. Add a trader first!");
        return;
      }

      await loadingAnimation.stop('Select a trader to edit:');

      // Create an inline keyboard with one button per trader
      const buttons = traders.map((trader: any) => [
        Markup.button.callback(
          `${trader.name || 'Unnamed Trader'} (${trader.address.slice(0, 4)}...${trader.address.slice(-4)})`,
          `edit_trader_${trader.id}`
        ),
      ]);

      // Add a cancel button
      buttons.push([Markup.button.callback('↩️ Back', 'trader_edit_cancel')]);

      await ctx.reply('Select a trader to edit:', Markup.inlineKeyboard(buttons));
    } catch (error) {
      console.error('Error preparing trader edit:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle trader edit selection
  bot.action(/edit_trader_(\d+)/, async (ctx: Context) => {
    try {
      const traderId = parseInt((ctx as any).match[1]);
      console.log(`[REDIS] Loading trader ${traderId} details for editing`);

      await ctx.answerCbQuery('Loading trader details...');

      // Get user data
      const user = await getOrCreateUser(ctx);

      // Get all traders to find the selected one
      const traders = await getTrackedTraders(user.id);
      const trader = traders.find((t: any) => t.id === traderId);

      if (!trader) {
        await ctx.reply('🔴 Trader not found. Please try again.');
        return;
      }

      // Store in user state for editing using Redis
      if (ctx.from?.id) {
        const traderState = {
          isAddingTrader: false,
          isEditingTrader: true,
          traderId: traderId,
          traderData: {
            address: trader.address,
            name: trader.name || '',
            maxLp: trader.max_lp_amount || 0,
            isActive: trader.is_active,
          },
        };

        // Save to Redis
        console.log(
          `[REDIS] Setting trader state for edit menu:`,
          JSON.stringify(traderState, null, 2)
        );
        await setTraderStateInRedis(ctx.from.id, traderState);
      }

      // Show edit options
      await ctx.editMessageText(
        `*Editing Trader*: ${trader.name || 'Unnamed Trader'}\n\n` +
          `Address: \`${trader.address.slice(0, 8)}...${trader.address.slice(-4)}\`\n` +
          `Current Max LP: ${trader.max_lp_amount || 'Not set'} SOL\n` +
          `Status: ${trader.is_active ? '🟢 Active' : '🔴 Inactive'}\n\n` +
          `Select what you want to edit:`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('✏️Edit Name', `edit_trader_name_${traderId}`)],
            [Markup.button.callback('💰Change Max LP', `edit_trader_maxlp_${traderId}`)],
            [Markup.button.callback('↩️Back', 'trader_edit_cancel')],
          ]),
        }
      );
    } catch (error) {
      console.error('[REDIS] Error loading trader edit options:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Edit trader name
  bot.action(/edit_trader_name_(\d+)/, async (ctx: Context) => {
    try {
      const traderId = parseInt((ctx as any).match[1]);
      console.log(`[REDIS] Preparing name edit for trader ID ${traderId}`);

      await ctx.answerCbQuery();

      // Get user data and update state
      if (ctx.from?.id) {
        const userId = ctx.from.id;

        // Get tracked traders to find this one
        const user = await getOrCreateUser(ctx);
        const traders = await getTrackedTraders(user.id);
        const trader = traders.find((t: any) => t.id === traderId);

        if (!trader) {
          await ctx.reply('🔴 Trader not found. Please try again.');
          return;
        }

        // Create new state with trader data
        const newState = {
          isAddingTrader: false,
          isEditingTrader: true,
          traderId: traderId,
          editField: 'name',
          currentField: TraderInputField.NAME,
          traderData: {
            address: trader.address,
            name: trader.name || '',
            maxLp: trader.max_lp_amount || 0,
            isActive: trader.is_active,
          },
        };

        // Save to Redis
        console.log(`[REDIS] Setting trader edit state:`, JSON.stringify(newState, null, 2));
        await setTraderStateInRedis(userId, newState);

        // Prompt for the new name
        await ctx.deleteMessage().catch(() => {
          console.log(`[REDIS] Could not delete original message, continuing`);
        });

        await ctx.reply(
          `✏️ *Edit Trader Name*\n\n` +
            `Current name: *${trader.name || 'Unnamed Trader'}*\n\n` +
            `Please enter a new name for this trader (1-30 characters).\n\n` +
            `Or type /cancel to abort.`,
          { parse_mode: 'Markdown' }
        );

        console.log(`[REDIS] Prompted user for new trader name input`);
      }
    } catch (error) {
      console.error('[REDIS] Error preparing name edit:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Edit trader max LP
  bot.action(/edit_trader_maxlp_(\d+)/, async (ctx: Context) => {
    try {
      const traderId = parseInt((ctx as any).match[1]);
      console.log(`[REDIS] Preparing max LP edit for trader ID ${traderId}`);

      await ctx.answerCbQuery();

      // Get user data and update state
      if (ctx.from?.id) {
        const userId = ctx.from.id;

        // Get tracked traders to find this one
        const user = await getOrCreateUser(ctx);
        const traders = await getTrackedTraders(user.id);
        const trader = traders.find((t: any) => t.id === traderId);

        if (!trader) {
          await ctx.reply('🔴 Trader not found. Please try again.');
          return;
        }

        // Create new state with trader data
        const newState = {
          isAddingTrader: false,
          isEditingTrader: true,
          traderId: traderId,
          editField: 'maxLp',
          currentField: TraderInputField.MAX_LP,
          traderData: {
            address: trader.address,
            name: trader.name || '',
            maxLp: trader.max_lp_amount || 0,
            isActive: trader.is_active,
          },
        };

        // Save to Redis
        console.log(`[REDIS] Setting trader max LP edit state:`, JSON.stringify(newState, null, 2));
        await setTraderStateInRedis(userId, newState);

        // Prompt for the new max LP amount
        await ctx.deleteMessage().catch(() => {
          console.log(`[REDIS] Could not delete original message, continuing`);
        });

        await ctx.reply(
          `💰 *Edit Max LP Amount*\n\n` +
            `Current max LP: *${trader.max_lp_amount || 0} SOL*\n\n` +
            `Please enter the maximum SOL amount for LP positions copied from this trader (0.01-100).\n\n` +
            `This limits how much SOL will be used for each position.\n\n` +
            `Or type /cancel to abort.`,
          { parse_mode: 'Markdown' }
        );

        console.log(`[REDIS] Prompted user for new max LP amount input`);
      }
    } catch (error) {
      console.error('[REDIS] Error preparing max LP edit:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Toggle trader active status
  bot.action(/toggle_trader_status_(\d+)/, async (ctx: Context) => {
    try {
      const traderId = parseInt((ctx as any).match[1]);

      await ctx.answerCbQuery('Updating trader status...');

      // Show loading animation
      const loadingAnimation = new LoadingAnimation(ctx, 'Updating trader status...');
      await loadingAnimation.start();

      // Get all traders to find current status
      const user = await getOrCreateUser(ctx);
      const traders = await getTrackedTraders(user.id);
      const trader = traders.find((t: any) => t.id === traderId);

      if (!trader) {
        await loadingAnimation.stop('🔴 Trader not found. Please try again.');
        return;
      }

      // Toggle status
      const newStatus = !trader.is_active;

      // Update the trader
      await updateTrackedTrader(traderId, { is_active: newStatus });

      await loadingAnimation.stop(
        `🟢 Trader status updated to ${newStatus ? 'Active' : 'Inactive'}.`
      );

      // Show updated list after a short delay
      setTimeout(() => showTrackedTraders(ctx), 1500);
    } catch (error) {
      console.error('Error toggling trader status:', error);
      await ctx.reply('🔴 Error updating trader status. Please try again later.');
    }
  });

  // Delete trader confirmation
  bot.action(/^delete_trader_(\d+)$/, async (ctx: Context) => {
    try {
      const traderId = parseInt((ctx as any).match[1]);
      console.log('[REDIS] Delete trader requested for ID:', traderId);

      // Acknowledge the button press
      await ctx.answerCbQuery();

      // Get trader info for display
      const user = await getOrCreateUser(ctx);
      const traders = await getTrackedTraders(user.id);
      const trader = traders.find((t: any) => t.id === traderId);

      if (!trader) {
        await ctx.reply('🔴 Trader not found. Please try again.');
        return;
      }

      // Delete the original message
      try {
        await ctx.deleteMessage();
      } catch (e) {
        console.log('Failed to delete original message, continuing');
      }

      // Show a simple confirmation message with Yes/No buttons
      await ctx.reply(
        `⚠️ *Delete Trader Confirmation*\n\n` +
          `Are you sure you want to delete *${trader.name || 'Unnamed Trader'}*?\n\n` +
          `This action cannot be undone.`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback('🟢 Yes', `confirm_delete_${traderId}`),
              Markup.button.callback('🔴 No', 'cancel_delete'),
            ],
          ]),
        }
      );

      // Store trader ID for deletion in Redis
      if (ctx.from?.id) {
        const newState = {
          isAddingTrader: false,
          isEditingTrader: false,
          traderId: traderId,
          editField: 'delete',
          traderData: {
            address: '',
            name: '',
            maxLp: 0,
          },
        };
        await setTraderStateInRedis(ctx.from.id, newState);
      }
    } catch (error) {
      console.error('[REDIS] Error in delete trader action:', error);
      await ctx.reply('🔴 Error processing your request. Please use /traders to try again.');
    }
  });

  // Confirm deletion
  bot.action(/^confirm_delete_(\d+)$/, async (ctx: Context) => {
    try {
      const traderId = parseInt((ctx as any).match[1]);
      console.log('[REDIS] Confirming deletion for trader ID:', traderId);

      // Acknowledge the button press
      await ctx.answerCbQuery('Deleting trader...');

      // Delete the confirmation message
      try {
        await ctx.deleteMessage();
      } catch (e) {
        console.log('Failed to delete confirmation message, continuing');
      }

      // Show loading message
      const msg = await ctx.reply('Deleting trader...');

      try {
        // Delete the trader
        await removeTrackedTrader(traderId);

        // Update with success message
        await ctx.telegram.editMessageText(
          ctx.chat?.id,
          msg.message_id,
          undefined,
          '🟢 Trader deleted successfully!'
        );

        // Show updated list after a short delay
        setTimeout(() => showTrackedTraders(ctx), 1500);

        // Clear trader state
        if (ctx.from?.id) {
          await clearTraderStateFromRedis(ctx.from.id);
        }
      } catch (error) {
        console.error('[REDIS] Error deleting trader:', error);
        await ctx.reply('🔴 Error deleting trader. Please try again later.');
      }
    } catch (error) {
      console.error('[REDIS] Error in confirm deletion:', error);
      await ctx.reply('🔴 Error processing your request. Please try again later.');
    }
  });

  // Cancel deletion
  bot.action('cancel_delete', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Deletion cancelled');

      // Delete the confirmation message
      try {
        await ctx.deleteMessage();
      } catch (e) {
        console.log('[REDIS] Failed to delete confirmation message, continuing');
      }

      // Clear trader state from Redis
      if (ctx.from?.id) {
        console.log(`[REDIS] Clearing trader deletion state for user ${ctx.from.id}`);
        await clearTraderStateFromRedis(ctx.from.id);
      }

      // Show trader list again
      await showTrackedTraders(ctx);
    } catch (error) {
      console.error('[REDIS] Error cancelling deletion:', error);
      await ctx.reply('🔴 Error processing your request. Please try again later.');
    }
  });

  // Cancel edit/deletion
  bot.action('trader_edit_cancel', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Cancelled');

      // Attempt to delete message
      await ctx.deleteMessage().catch(() => {
        console.log('[REDIS] Failed to delete edit menu, continuing');
      });

      // Clear user state from Redis
      if (ctx.from?.id) {
        console.log(`[REDIS] Clearing trader edit state for user ${ctx.from.id}`);
        await clearTraderStateFromRedis(ctx.from.id);
      }

      // Show trader list again
      await showTrackedTraders(ctx);
    } catch (error) {
      console.error('[REDIS] Error cancelling trader edit:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });
}

/**
 * Get the trader state for a user
 * @param userId Telegram user ID
 * @returns Trader state for the user or undefined if not found
 */
export function getTraderState(userId: number): TraderState | undefined {
  return traderStates.get(userId);
}

/**
 * Set the trader state for a user
 * @param userId Telegram user ID
 * @param state New trader state
 */
export function setTraderState(userId: number, state: TraderState): void {
  traderStates.set(userId, state);
}

/**
 * Clear the trader state for a user
 * @param userId Telegram user ID
 */
export function clearTraderState(userId: number): void {
  traderStates.delete(userId);
}

/**
 * Get the trader state for a user from Redis
 * @param userId Telegram user ID
 * @returns Promise resolving to trader state or null if not found
 */
export async function getTraderStateFromRedis(userId: number): Promise<TraderState | null> {
  return await stateManager.getUserTraderState<TraderState>(userId);
}

/**
 * Set the trader state for a user in Redis
 * @param userId Telegram user ID
 * @param state New trader state
 */
export async function setTraderStateInRedis(userId: number, state: TraderState): Promise<void> {
  await stateManager.setUserTraderState(userId, state);
}

/**
 * Clear the trader state for a user from Redis
 * @param userId Telegram user ID
 */
export async function clearTraderStateFromRedis(userId: number): Promise<void> {
  await stateManager.clearUserTraderState(userId);
}

/**
 * Check if a user has an active trader state in Redis
 * @param userId Telegram user ID
 * @returns Promise resolving to boolean
 */
export async function hasTraderStateInRedis(userId: number): Promise<boolean> {
  return await stateManager.hasUserTraderState(userId);
}

/**
 * Helper function to safely get trader state data with error handling
 * @param ctx Telegram context
 * @param requiredProps Array of required properties in string format
 * @returns Object containing userId and state if successful, null otherwise
 */
export async function getTraderStateData(
  ctx: Context,
  requiredProps: string[] = []
): Promise<{ userId: number; state: TraderState } | null> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      console.log('[REDIS] No user ID found in context');
      return null;
    }

    // Check if trader state exists
    if (!(await hasTraderStateInRedis(userId))) {
      console.log(`[REDIS] No trader state found for user ${userId}`);
      return null;
    }

    // Get trader state from Redis
    const state = await getTraderStateFromRedis(userId);
    if (!state) {
      console.log(`[REDIS] Trader state is null for user ${userId}`);
      return null;
    }

    // Validate required props
    for (const prop of requiredProps) {
      if (!state.hasOwnProperty(prop)) {
        console.log(`[REDIS] Missing required property ${prop} in trader state`);
        return null;
      }
    }

    return { userId, state };
  } catch (error) {
    console.error('[REDIS] Error getting trader state data:', error);
    return null;
  }
}
