import { Context, Markup } from 'telegraf';
import { getOrCreateUser, getTradeSettings, updateTradeSettings } from '../../services/userService';
import { LoadingAnimation } from '../../utils/loadingAnimation';
import { retryTelegramOperation } from '../mainUserCommands';
import { showMainMenu } from './utilityCommands';

// User state for settings editing
interface SettingsEditState {
  isEditing: boolean;
  editField?: 'default_sol_amount' | 'max_slippage' | 'priority_fee';
}

// Store user states
const userSettingsStates = new Map<number, SettingsEditState>();

/**
 * Set user edit state
 * @param userId User's Telegram ID
 * @param state The state object
 */
function setSettingsEditState(userId: number, state: SettingsEditState): void {
  userSettingsStates.set(userId, state);
}

/**
 * Get user edit state
 * @param userId User's Telegram ID
 * @returns The user's edit state or undefined if not found
 */
function getSettingsEditState(userId: number): SettingsEditState | undefined {
  return userSettingsStates.get(userId);
}

/**
 * Clear user edit state
 * @param userId User's Telegram ID
 */
function clearSettingsEditState(userId: number): void {
  userSettingsStates.delete(userId);
}

/**
 * Show user settings
 * @param ctx Telegram context
 */
export async function showSettings(ctx: Context): Promise<void> {
  const loadingMessage = await ctx.reply('⏳ Loading your settings...');
  try {
    // Show loading animation

    // Get user data
    const user = await getOrCreateUser(ctx);

    // Get trade settings
    const settings = await getTradeSettings(user.id);

    const settingsMessage =
      `🔧 *Settings*              \n\n` +
      `• *💰 Default SOL Amount:* ${settings.default_sol_amount} SOL         \n` +
      `• *📉 Max Slippage:* ${settings.max_slippage}%\n` +
      `• *💸 Priority Fee:* ${settings.priority_fee} SOL\n`;
    await retryTelegramOperation(async () => {
      await ctx.telegram.editMessageText(
        ctx.chat.id,
        loadingMessage.message_id,
        undefined,
        settingsMessage,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('💰Set Default Amount', 'change_default_amount')],
            [
              Markup.button.callback('📉 Max Slippage', 'change_max_slippage'),
              Markup.button.callback('💸 Priority Fee', 'change_priority_fee'),
            ],
            [
              Markup.button.callback(
                `🔄 Auto Compound ${settings.auto_compound ? '🟢' : '🔴'}`,
                'toggle_auto_compound'
              ),
            ],
            [
              Markup.button.callback(
                `⚖️ Rebalance ${settings.rebalance ? '🟢' : '🔴'}`,
                'toggle_rebalance'
              ),
              Markup.button.callback(
                `🔥 Degen ${settings.degen_mode ? '🟢' : '🔴'}`,
                'toggle_degen_mode'
              ),
            ],
            [
              Markup.button.callback(
                `🚀 Fast RPC (Temporal) ${settings.is_fast_rpc ? '🟢' : '🔴'}`,
                'toggle_rpc_mode'
              ),
            ],
            [
              Markup.button.callback(
                `🔔 Notifications ${settings.notify_on_trade ? '🟢' : '🔴'}`,
                'toggle_notifications'
              ),
              Markup.button.callback('↩️ Back to Menu', 'main_menu'),
            ],
          ]),
        }
      );
    });
  } catch (error) {
    console.error('Error showing settings:', error);
    await retryTelegramOperation(async () => {
      await ctx.telegram.editMessageText(
        ctx.chat.id,
        loadingMessage.message_id,
        undefined,
        '🔴 Error loading settings. Please try again later.'
      );
    });
  }
}

/**
 * Register settings-related button handlers
 * @param bot Telegraf bot instance with action method
 */
export function registerSettingsButtons(bot: any): void {
  // Change default SOL amount handler
  bot.action('change_default_amount', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();

      // Delete the settings menu message for cleaner UI
      await retryTelegramOperation(async () => {
        await ctx.deleteMessage();
      });

      // Get current settings for display
      const user = await getOrCreateUser(ctx);
      const settings = await getTradeSettings(user.id);

      // Send input request in a new message
      await retryTelegramOperation(async () => {
        await ctx.reply(
          `💰 *Default Amount*\n\n` +
            `Current: ${settings.default_sol_amount} SOL\n\n` +
            `Enter a new default amount (e.g., 0.1, 0.5, 1.0):\n\n` +
            `_👉 Used for each copied position. Think of it as your base risk amount:_`,
          { parse_mode: 'Markdown' }
        );
      });

      // Set user state for this edit
      if (ctx.from) {
        setSettingsEditState(ctx.from.id, {
          isEditing: true,
          editField: 'default_sol_amount',
        });
      }
    } catch (error) {
      console.error('Error preparing default amount change:', error);
      await retryTelegramOperation(async () => {
        await ctx.reply('🔴 Error processing your request. Please try again later.');
      });
    }
  });

  // Change max slippage handler
  bot.action('change_max_slippage', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();

      // Delete the settings menu message for cleaner UI
      await retryTelegramOperation(async () => {
        await ctx.deleteMessage();
      });

      // Get current settings for display
      const user = await getOrCreateUser(ctx);
      const settings = await getTradeSettings(user.id);

      // Send input request in a new message
      await retryTelegramOperation(async () => {
        await ctx.reply(
          `📉 *Maximum Slippage*\n\n` +
            `Current: ${settings.max_slippage}%\n\n` +
            `Enter a new maximum slippage percentage (e.g., 0.5, 1.0, 2.0):\n\n` +
            `_👉 Controls how much price movement you're willing to tolerate during swaps:_`,
          { parse_mode: 'Markdown' }
        );
      });

      // Set user state for this edit
      if (ctx.from) {
        setSettingsEditState(ctx.from.id, {
          isEditing: true,
          editField: 'max_slippage',
        });
      }
    } catch (error) {
      console.error('Error preparing max slippage change:', error);
      await retryTelegramOperation(async () => {
        await ctx.reply('🔴 Error processing your request. Please try again later.');
      });
    }
  });

  // Change priority fee handler
  bot.action('change_priority_fee', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();

      // Delete the settings menu message for cleaner UI
      await retryTelegramOperation(async () => {
        await ctx.deleteMessage();
      });

      // Get current settings for display
      const user = await getOrCreateUser(ctx);
      const settings = await getTradeSettings(user.id);

      // Send input request in a new message
      await retryTelegramOperation(async () => {
        await ctx.reply(
          `💸 *Priority Fee*\n\n` +
            `Current: ${settings.priority_fee} SOL\n\n` +
            `Enter a new priority fee (e.g., 0.0001, 0.001, 0.01)\n\n` +
            `_👉 Higher values help speed up transaction confirmations on-chain._`,
          { parse_mode: 'Markdown' }
        );
      });

      // Set user state for this edit
      if (ctx.from) {
        setSettingsEditState(ctx.from.id, {
          isEditing: true,
          editField: 'priority_fee',
        });
      }
    } catch (error) {
      console.error('Error preparing priority fee change:', error);
      await retryTelegramOperation(async () => {
        await ctx.reply('🔴 Error processing your request. Please try again later.');
      });
    }
  });

  // Toggle Auto-Compound handler
  bot.action('toggle_auto_compound', async (ctx: Context) => {
    try {
      // Answer callback to remove loading indicator
      await ctx.answerCbQuery('Feature coming soon...');

      // // Get user data
      // const user = await getOrCreateUser(ctx);

      // // Get current settings
      // const settings = await getTradeSettings(user.id);

      // // Toggle the value
      // const newValue = !settings.auto_compound;

      // // Update the setting in database
      // await updateTradeSettings(user.id, {
      //   auto_compound: newValue,
      // });

      // // Show loading for UX improvement
      // const loadingAnimation = new LoadingAnimation(ctx, 'Updating settings...');
      // await loadingAnimation.start();

      // // Simulate a small delay for better UX
      // await new Promise(resolve => setTimeout(resolve, 500));

      // // Get updated settings
      // const updatedSettings = await getTradeSettings(user.id);

      // await loadingAnimation.stop(
      //   `🟢 Auto-Compound has been ${updatedSettings.auto_compound ? 'enabled' : 'disabled'}.`
      // );

      // // Refresh the settings view
      // await showSettings(ctx);
    } catch (error) {
      console.error('Error toggling auto-compound:', error);
      await ctx.reply('🔴 Error updating setting. Please try again later.');
    }
  });

  // Toggle Rebalance handler
  bot.action('toggle_rebalance', async (ctx: Context) => {
    try {
      // Answer callback to remove loading indicator
      await ctx.answerCbQuery('Feature coming soon...');

      // // Get user data
      // const user = await getOrCreateUser(ctx);

      // // Get current settings
      // const settings = await getTradeSettings(user.id);

      // // Toggle the value
      // const newValue = !settings.rebalance;

      // // Update the setting in database
      // await updateTradeSettings(user.id, {
      //   rebalance: newValue,
      // });

      // // Show loading for UX improvement
      // const loadingAnimation = new LoadingAnimation(ctx, 'Updating settings...');
      // await loadingAnimation.start();

      // // Simulate a small delay for better UX
      // await new Promise(resolve => setTimeout(resolve, 500));

      // // Get updated settings
      // const updatedSettings = await getTradeSettings(user.id);

      // await loadingAnimation.stop(
      //   `🟢 Rebalance has been ${updatedSettings.rebalance ? 'enabled' : 'disabled'}.`
      // );

      // // Refresh the settings view
      // await showSettings(ctx);
    } catch (error) {
      console.error('Error toggling rebalance:', error);
      await ctx.reply('🔴 Error updating setting. Please try again later.');
    }
  });

  // Toggle Degen Mode handler
  bot.action('toggle_rpc_mode', async (ctx: Context) => {
    try {
      // Answer callback to remove loading indicator
      await ctx.answerCbQuery('Updating setting...');

      // Get user data
      const user = await getOrCreateUser(ctx);

      // Get current settings
      const settings = await getTradeSettings(user.id);

      // Toggle the value
      const newValue = !settings.is_fast_rpc;

      // Update the setting in database
      await updateTradeSettings(user.id, {
        is_fast_rpc: newValue,
      });

      // Show loading for UX improvement
      const loadingAnimation = new LoadingAnimation(ctx, 'Updating settings...');
      await loadingAnimation.start();

      // Simulate a small delay for better UX
      await new Promise(resolve => setTimeout(resolve, 500));

      // Get updated settings
      const updatedSettings = await getTradeSettings(user.id);

      await loadingAnimation.stop(
        `${updatedSettings.is_fast_rpc ? '🔥 Fast RPC activated!' : 'Fast RPC disabled!'}`
      );

      // Refresh the settings view
      await showSettings(ctx);
    } catch (error) {
      console.error('Error toggling degen mode:', error);
      await ctx.reply('🔴 Error updating setting. Please try again later.');
    }
  });

  bot.action('toggle_degen_mode', async (ctx: Context) => {
    try {
      // Answer callback to remove loading indicator
      await ctx.answerCbQuery('Updating setting...');

      // Get user data
      const user = await getOrCreateUser(ctx);

      // Get current settings
      const settings = await getTradeSettings(user.id);

      // Toggle the value
      const newValue = !settings.degen_mode;

      // Update the setting in database
      await updateTradeSettings(user.id, {
        degen_mode: newValue,
      });

      // Show loading for UX improvement
      const loadingAnimation = new LoadingAnimation(ctx, 'Updating settings...');
      await loadingAnimation.start();

      // Simulate a small delay for better UX
      await new Promise(resolve => setTimeout(resolve, 500));

      // Get updated settings
      const updatedSettings = await getTradeSettings(user.id);

      await loadingAnimation.stop(
        `${updatedSettings.degen_mode ? '🔥 Degen Mode activated! Swaps will now execute without confirmation.' : '🟢 Degen Mode disabled. Swaps will now require confirmation.'}`
      );

      // Refresh the settings view
      await showSettings(ctx);
    } catch (error) {
      console.error('Error toggling degen mode:', error);
      await ctx.reply('🔴 Error updating setting. Please try again later.');
    }
  });

  // Toggle Notifications handler
  bot.action('toggle_notifications', async (ctx: Context) => {
    try {
      // Answer callback to remove loading indicator
      await ctx.answerCbQuery('Feature coming soon...');

      // // Get user data
      // const user = await getOrCreateUser(ctx);

      // // Get current settings
      // const settings = await getTradeSettings(user.id);

      // // Toggle the value
      // const newValue = !settings.notify_on_trade;

      // // Update the setting in database
      // await updateTradeSettings(user.id, {
      //   notify_on_trade: newValue,
      // });

      // // Show loading for UX improvement
      // const loadingAnimation = new LoadingAnimation(ctx, 'Updating settings...');
      // await loadingAnimation.start();

      // // Simulate a small delay for better UX
      // await new Promise(resolve => setTimeout(resolve, 500));

      // // Get updated settings
      // const updatedSettings = await getTradeSettings(user.id);

      // await loadingAnimation.stop(
      //   `🟢 Notifications have been ${updatedSettings.notify_on_trade ? 'enabled' : 'disabled'}.`
      // );

      // // Refresh the settings view
      // await showSettings(ctx);
    } catch (error) {
      console.error('Error toggling notifications:', error);
      await ctx.reply('🔴 Error updating setting. Please try again later.');
    }
  });

  // Main Menu button handler
  bot.action('main_menu', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Going to main menu...');

      // We assume that showMainMenu is available via import
      await showMainMenu(ctx);
    } catch (error) {
      console.error('Error returning to main menu:', error);
      await ctx.reply('🔴 Error returning to main menu. Please try again later.');
    }
  });
}

/**
 * Process text input for settings changes
 * @param ctx Telegram context
 * @returns True if the message was processed as a settings input
 */
export async function processSettingsInput(ctx: Context): Promise<boolean> {
  // Ensure this is a text message with a sender ID
  if (!ctx.message || !('text' in ctx.message) || !ctx.from?.id) {
    return false;
  }

  const userId = ctx.from.id;
  const text = ctx.message.text.trim();

  // Check if user is in settings edit mode
  const editState = getSettingsEditState(userId);
  if (!editState || !editState.isEditing || !editState.editField) {
    return false;
  }

  const field = editState.editField;

  try {
    // Parse the input value based on the field being edited
    let value: number;
    let isValid = true;
    let errorMessage = '';

    // Field-specific validation
    switch (field) {
      case 'default_sol_amount':
        value = parseFloat(text);
        if (isNaN(value) || value <= 0 || value > 100) {
          isValid = false;
          errorMessage = '⚠️ Please enter a valid SOL amount between 0.0001 and 100.';
        }
        break;

      case 'max_slippage':
        value = parseFloat(text);
        if (isNaN(value) || value <= 0 || value > 50) {
          isValid = false;
          errorMessage = '⚠️ Please enter a valid slippage percentage between 0.1 and 50.';
        }
        break;

      case 'priority_fee':
        value = parseFloat(text);
        if (isNaN(value) || value < 0 || value > 0.1) {
          isValid = false;
          errorMessage = '⚠️ Please enter a valid priority fee between 0 and 0.1 SOL.';
        }
        break;

      default:
        return false;
    }

    // If invalid input, show error and return true to indicate we processed it
    if (!isValid) {
      await ctx.reply(errorMessage);
      return true;
    }

    // Show loading while we update the setting
    const loadingAnimation = new LoadingAnimation(ctx, 'Updating setting...');
    await loadingAnimation.start();

    // Get user data
    const user = await getOrCreateUser(ctx);

    // Update the appropriate setting
    const updateData: any = {};
    updateData[field] = value;
    await updateTradeSettings(user.id, updateData);

    // Small delay for better UX
    await new Promise(resolve => setTimeout(resolve, 500));

    // Get the updated settings
    const settings = await getTradeSettings(user.id);

    // Format the success message based on field
    let successMessage = '🟢 Setting updated successfully.';
    switch (field) {
      case 'default_sol_amount':
        successMessage = `🟢 Default SOL amount updated to ${settings.default_sol_amount} SOL.`;
        break;

      case 'max_slippage':
        successMessage = `🟢 Maximum slippage updated to ${settings.max_slippage}%.`;
        break;

      case 'priority_fee':
        successMessage = `🟢 Priority fee updated to ${settings.priority_fee} SOL.`;
        break;
    }

    // Clear the edit state
    clearSettingsEditState(userId);

    // Show success message
    await loadingAnimation.stop(successMessage);

    // Refresh settings view
    await showSettings(ctx);

    return true;
  } catch (error) {
    console.error(`Error processing settings input for ${field}:`, error);
    await ctx.reply('🔴 Error updating setting. Please try again later.');

    // Clear the edit state
    clearSettingsEditState(userId);

    return true;
  }
}
