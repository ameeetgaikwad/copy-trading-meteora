/**
 * Main User commands for the Telegram bot using modular architecture
 */
import { Context, Telegraf } from 'telegraf';
import { getOrCreateUser } from '../services/userService';
import { LoadingAnimation } from '../utils/loadingAnimation';
import { removeTrackedTrader, addTrackedTrader } from '../services/userService';
import { updateUserWithPrivyWallet, getUserWalletInfo, getUserByTelegramId } from '../db/userDb';

// Track the last command issued by each user to help with context
const lastCommand = new Map<number, string>();

// Import components from modular files
import { handleWalletCommand, registerWalletButtons } from './user/walletCommands';
import {
  showSettings,
  processSettingsInput,
  registerSettingsButtons,
} from './user/settingsCommands';
import {
  showTrackedTraders,
  handleTraderAddressSubmission,
  registerTraderButtons,
  TraderInputField,
  hasTraderStateInRedis,
  getTraderStateFromRedis,
  setTraderStateInRedis,
  clearTraderStateFromRedis,
  processTraderTextInput,
} from './user/traderCommands';
import { showUserPositions, registerPositionButtons } from './user/positionalCommands';
import {
  startManualLPCreation,
  handleTokenAddressSubmission,
  getLPCreationState,
  clearLPCreationState,
  registerLPButtons,
  isWaitingForCustomInput,
  processCustomInputIfWaiting,
} from './user/lpCommands';
import {
  showMainMenu,
  registerMainMenuButtons,
  sendRandomHappyMemeGif,
  sendRandomCryingMemeGif,
  formatNumber,
  generateMockTxHash,
} from './user/utilityCommands';
import { createWallet, updateWalletPolicyId } from '../services/privyService';

// Import the referral functions
import * as referralService from '../services/referralService';
import { handleReferralCommand, registerReferralButtons } from './user/referralCommands';
import { RedisStateManager } from '../services/redis/redisStateManager';
import { CONFIG } from '../configs/config';

/**
 * Retry a Telegram API operation with exponential backoff for rate limiting
 * @param operation Function to retry
 * @param maxRetries Maximum number of retries
 * @param initialDelay Initial delay in milliseconds
 */
export async function retryTelegramOperation(
  operation: () => Promise<any>,
  maxRetries = 5,
  initialDelay = 1000
): Promise<any> {
  let retries = 0;
  let delay = initialDelay;

  while (retries < maxRetries) {
    try {
      return await operation();
    } catch (error: any) {
      // Check if this is a rate limit error (429)
      if (error?.response?.error_code === 429) {
        const retryAfter = error?.response?.parameters?.retry_after || 1;

        // Wait for the suggested time or use exponential backoff
        const waitTime = Math.max(retryAfter * 1000, delay);
        await new Promise(resolve => setTimeout(resolve, waitTime));

        // Increase delay for next attempt
        delay *= 2;
        retries++;
      } else {
        // Not a rate limit error, just throw it
        throw error;
      }
    }
  }

  throw new Error(`Failed after ${maxRetries} retries`);
}

/**
 * Register user commands with the Telegram bot
 * @param bot The Telegraf bot instance
 */
export function registerUserCommands(bot: Telegraf): void {
  // Start command - requires referral code to proceed
  bot.start(async (ctx: Context) => {
    try {
      const telegramId = ctx.from?.id;
      if (!telegramId) return;

      // Check if user already exists and has completed onboarding
      const existingUser = await getUserByTelegramId(telegramId);

      // If user exists AND has a wallet, they've completed onboarding
      if (existingUser && existingUser.wallet_address) {
        // User has already completed the full onboarding process
        const loadingMessage = await ctx.reply('🕒 Loading your account...');
        await showMainMenu(ctx, loadingMessage);
        return;
      }

      // If user exists but has no wallet, they might be mid-onboarding
      // Or they might be a new user who needs to provide a referral code

      // Extract referral code from command, if provided (e.g. /start CODE123)
      const message = ctx.message;
      // @ts-ignore - message has text property
      const messageText = message?.text || '';
      const referralCodeMatch = messageText.match(/^\/start\s+([a-zA-Z0-9]{6})$/);

      if (referralCodeMatch) {
        // Referral code provided in start command
        const referralCode = referralCodeMatch[1];
        await handleReferralCode(ctx, referralCode);
      } else {
        // No referral code provided, ask for it
        const stateManager = RedisStateManager.getInstance();
        await stateManager.setOnboardingState(telegramId, { step: 'awaiting_referral_code' });

        await ctx.reply(
          '🔒 Welcome to Juicy Bot! To access the bot, please enter a valid referral code:',
          { parse_mode: 'Markdown' }
        );
      }
    } catch (error) {
      console.error('Error in start command:', error);
      await ctx.reply('🔴 Error setting up your account. Please try again later.');
    }
  });

  // Handle text messages for referral code input
  bot.on('text', async (ctx, next) => {
    const telegramId = ctx.from?.id;
    if (!telegramId) return next();

    const stateManager = RedisStateManager.getInstance();
    const userState = await stateManager.getOnboardingState(telegramId);

    // If user is in the referral code input step
    if (userState && userState.step === 'awaiting_referral_code') {
      // @ts-ignore - message has text property
      const referralCode = ctx.message.text.trim();
      await handleReferralCode(ctx, referralCode);
      return; // Don't proceed to next middleware for referral code input
    }

    // Continue with normal message handling if not in onboarding
    return next(); // Pass to next middleware for all other text messages
  });

  // Register basic commands
  bot.command('wallet', handleWalletCommand);
  bot.command('settings', showSettings);
  bot.command('traders', showTrackedTraders);
  bot.command('positions', showUserPositions);
  bot.command('open', startManualLPCreation);
  bot.command('referral', handleReferralCommand);

  // Cancel command - cancel any ongoing operation
  bot.command('cancel', async (ctx: Context) => {
    const userId = ctx.from?.id;
    if (!userId) return;

    // Check if user has any active state and clear it
    const hasTraderState = await hasTraderStateInRedis(userId);
    const hasLPState = getLPCreationState(userId) !== undefined;

    if (hasTraderState) {
      await clearTraderStateFromRedis(userId);
    }

    if (hasLPState) {
      clearLPCreationState(userId);
    }

    if (hasTraderState || hasLPState) {
      await ctx.reply('🟢 Operation cancelled');
    } else {
      await ctx.reply('No active operation to cancel');
    }
  });

  // Help command - shows available commands
  bot.command('help', async (ctx: Context) => {
    try {
      const helpText =
        `🧃 *Juicy: Help Commands*\n\n` +
        `/start - Create account and wallet\n` +
        `/wallet - View your wallet details\n` +
        `/traders - Manage traders to copy lp\n` +
        `/positions - View your current positions\n` +
        `/settings - Configure settings\n` +
        `/open - Manually create LP position\n` +
        `/help - Show this help message\n\n` +
        `*Support:*\n` +
        `For assistance, contact `; // Escape underscore with backslash in Markdown

      await retryTelegramOperation(async () => {
        await ctx.reply(helpText, { parse_mode: 'Markdown' });
      });
    } catch (error) {
      console.error('Error showing help:', error);
      // Try again with HTML formatting as a fallback
      try {
        const helpTextHtml =
          `🧃<b>Juicy: Help Commands </b>\n\n` +
          `<b>Basic Commands:</b>\n` +
          `/start - Create account and wallet\n` +
          `/wallet - View your wallet details\n` +
          `/traders - Manage traders to copy lp\n` +
          `/positions - View your current positions\n` +
          `/settings - Configure settings\n` +
          `/help - Show this help message\n\n` +
          `<b>Support:</b>\n` +
          `For assistance, contact `;

        await ctx.reply(helpTextHtml, { parse_mode: 'HTML' });
      } catch (htmlError) {
        // As a last resort, send without parse mode
        await ctx.reply('Error displaying help. Please try again later.');
      }
    }
  });

  // Handle user text input for commands
  bot.on('text', async ctx => {
    const userId = ctx.from?.id;
    if (!userId) return;

    // Check if this message was already handled by our custom buy/sell handler
    if ((ctx as any)._isHandledByCustomBuySell) {
      console.log(
        `[MAIN TEXT HANDLER] Message already processed by custom buy/sell handler, skipping`
      );
      return;
    }

    const text = ctx.message.text.trim();
    console.log(`[MAIN TEXT HANDLER] Received text from user ${userId}: "${text}"`);

    try {
      // Check if there's an active swap operation waiting for input
      // Dynamically import the state manager and related functions to avoid circular dependencies
      const stateManager = (
        await import('../services/redis/redisStateManager')
      ).RedisStateManager.getInstance();
      if (await stateManager.hasUserSwapState(userId)) {
        console.log(
          `[MAIN TEXT HANDLER] Detected active swap state for user ${userId}, processing input`
        );
        const { processSwapInput } = await import('./user/walletCommands');
        const processed = await processSwapInput(ctx, text);
        if (processed) {
          console.log(`[MAIN TEXT HANDLER] Text was processed by swap handler`);
          return;
        } else {
          console.log(`[MAIN TEXT HANDLER] Swap handler didn't process the text, continuing`);
        }
      }

      // Check if there's an active trader operation waiting for input
      if (await hasTraderStateInRedis(userId)) {
        // Mark the message as handled by trader handler to prevent double processing
        (ctx as any)._isHandledByTraderHandler = true;

        const traderState = await getTraderStateFromRedis(userId);
        if (traderState) {
          // Add more detailed logging for trader state
          const mode = traderState.isAddingTrader
            ? 'ADDING'
            : traderState.isEditingTrader
              ? 'EDITING'
              : 'UNKNOWN';
          const field = traderState.currentField || 'NONE';
          const traderId = traderState.traderId || 'NEW';
          console.log(
            `[MAIN TEXT HANDLER] Detected active trader state: Mode=${mode}, Field=${field}, TraderID=${traderId}`
          );

          // Explicitly delegate to the trader text input processor
          const processed = await processTraderTextInput(ctx);
          if (processed) {
            console.log(`[MAIN TEXT HANDLER] Text was processed by trader handler`);
            return;
          } else {
            console.log(`[MAIN TEXT HANDLER] Trader handler didn't process the text, continuing`);
          }
        }

        // If we get here, either there was no trader state or it wasn't processed correctly
        // Still mark it as handled but continue with other handlers
      }

      // Special case: Check if we're in the process of adding a trader address
      // This takes precedence over token address detection
      if (
        ctx.message.text.trim().length >= 32 &&
        ctx.message.text.trim().length <= 44 &&
        /^[1-9A-HJ-NP-Za-km-z]+$/.test(ctx.message.text.trim())
      ) {
        // Check if the last command was "traders" which suggests user is adding a trader
        if (lastCommand.get(userId) === 'traders') {
          console.log(`[MAIN TEXT HANDLER] Detected potential trader address from user ${userId}`);
          try {
            await handleTraderAddressSubmission(ctx, ctx.message.text.trim());
            return;
          } catch (error) {
            console.error('Error handling potential trader address:', error);
            // Continue to token address detection as fallback
          }
        }
      }

      // Check if text looks like a Solana token address (base58 string, typically 32-44 chars)
      if (text.length >= 32 && text.length <= 44 && /^[1-9A-HJ-NP-Za-km-z]+$/.test(text)) {
        console.log(`[TOKEN ADDRESS DETECTED] Processing token address from user ${userId}`);

        // Check if the token address handler is available
        if (typeof handleTokenAddressSubmission === 'function') {
          await handleTokenAddressSubmission(ctx, text);
          return;
        }
      }

      // DIRECT TRADER STATE HANDLING
      // Check trader state directly as a priority
      const traderState = await getTraderStateFromRedis(userId);
      if (traderState && traderState.currentField) {
        console.log(
          `[REDIS TRADER HANDLER] Processing for field: ${traderState.currentField}, text: "${text}"`
        );

        if (traderState.isAddingTrader) {
          // Handle address step
          if (traderState.currentField === TraderInputField.ADDRESS) {
            await handleTraderAddressSubmission(ctx, text);
            return;
          }
          // Handle name step
          else if (traderState.currentField === TraderInputField.NAME) {
            console.log(`[REDIS TRADER HANDLER] Processing NAME input`);

            // Validate name
            if (text.length < 1 || text.length > 30) {
              await ctx.reply('⚠️ Name must be between 1 and 30 characters. Please try again.');
              return;
            }

            // Store name and update state
            traderState.traderData.name = text;
            traderState.currentField = TraderInputField.MAX_LP;

            // Save the updated state
            await setTraderStateInRedis(userId, traderState);

            console.log(`[REDIS TRADER HANDLER] Name set to "${text}", moving to MAX_LP step`);

            // Prompt for max LP
            await ctx.reply(
              '🧙‍♂️ *Add Trader: Step 3 of 3*\n\n' +
                '💰 Finally, set the *maximum SOL amount* to use for each LP position copied from this trader.\n\n' +
                'This limits your exposure per position (e.g., 0.5, 1, 2.5).',
              { parse_mode: 'Markdown' }
            );

            return;
          }
          // Handle max LP step
          else if (traderState.currentField === TraderInputField.MAX_LP) {
            console.log(`[REDIS TRADER HANDLER] Processing MAX_LP input`);

            // Validate max LP amount
            const maxLp = parseFloat(text);
            if (isNaN(maxLp) || maxLp <= 0 || maxLp > 100) {
              await ctx.reply('⚠️ Please enter a valid amount between 0.01 and 100 SOL.');
              return;
            }

            // Store max LP
            traderState.traderData.maxLp = maxLp;

            // Show loading animation
            const loadingAnimation = new LoadingAnimation(ctx, 'Adding trader to your account...');
            await loadingAnimation.start();

            try {
              // Get user
              const user = await getOrCreateUser(ctx);

              console.log(`[REDIS TRADER HANDLER] Adding trader:`, traderState.traderData);

              // Add trader to database
              await addTrackedTrader(
                user.id,
                traderState.traderData.address,
                traderState.traderData.name,
                traderState.traderData.maxLp
              );

              // Success message
              await loadingAnimation.stop(
                `🟢 *Trader Added Successfully!*\n\n` +
                  `*Name:* ${traderState.traderData.name}\n` +
                  `*Address:* \`${traderState.traderData.address.slice(0, 8)}...${traderState.traderData.address.slice(-4)}\`\n` +
                  `*Max LP:* ${traderState.traderData.maxLp} SOL\n\n` +
                  `You'll now copy this trader's Meteora LP positions automatically.`
              );

              // Clear state
              await clearTraderStateFromRedis(userId);

              // Show updated list after a short delay
              setTimeout(() => showTrackedTraders(ctx), 1500);

              return;
            } catch (error) {
              console.error('[REDIS TRADER HANDLER] Error saving trader:', error);
              await loadingAnimation.stop('🔴 Error adding trader. Please try again later.');
              await clearTraderStateFromRedis(userId);
              return;
            }
          }
        }

        // The rest of the code can handle other trader state operations if needed
      }

      // Continue with the existing logic for other input types
      // Check for LP waiting states
      const lpState = await getLPCreationState(userId);
      if (lpState) {
        if (await isWaitingForCustomInput(userId)) {
          const processed = await processCustomInputIfWaiting(ctx, text);
          if (processed) return;
        }

        if (lpState.token === '') {
          await handleTokenAddressSubmission(ctx, text);
          return;
        }
      }

      const settingsProcessed = await processSettingsInput(ctx);
      if (settingsProcessed) return;

      // Check if this might be a Solana address in the context of trader addition
      const isSolanaAddress = text.length >= 32 && text.length <= 44 && !text.includes(' ');
      const isTraderContext = lastCommand.get(userId) === 'traders';

      if (isSolanaAddress && isTraderContext) {
        await handleTraderAddressSubmission(ctx, text);
        return;
      }

      if (isSolanaAddress) {
        try {
          await handleTokenAddressSubmission(ctx, text);
          return;
        } catch (validationError) {
          await ctx.reply(
            "🔴 Error processing this address. Please make sure it's a valid Solana token."
          );
          return;
        }
      }

      const tokenSymbol = text;
      const res = await fetch('https://tokens.jup.ag/tokens?tags=verified');
      const tokens = await res.json();

      const results = tokens.filter((token: any) =>
        token.symbol.toLowerCase().includes(tokenSymbol.toLowerCase())
      );
      if (results.length > 0) {
        await ctx.reply(`🟢 Token found via jup.ag\n\n`, {
          parse_mode: 'Markdown',
          link_preview_options: {
            is_disabled: true,
          },
        });
        await handleTokenAddressSubmission(ctx, results[0].address);
        return;
      }
    } catch (error) {
      console.error('[MAIN TEXT HANDLER] Error processing text input:', error);
      await ctx.reply('🔴 An error occurred. Please try again or use /cancel to abort.');
    }
  });

  // Register button handlers from all modules
  registerMainMenuButtons(bot);
  registerWalletButtons(bot);
  registerTraderButtons(bot);
  registerPositionButtons(bot);
  registerLPButtons(bot);
  registerSettingsButtons(bot);
  registerReferralButtons(bot);

  // Add a catch-all handler for unprocessed callback queries
  bot.on('callback_query', async ctx => {
    const callbackData = (ctx as any).callbackQuery?.data;
    if (callbackData) {
      console.log('Unhandled callback data:', callbackData);

      // Don't handle yes_delete and no_delete here - they're handled in traderCommands
      if (callbackData === 'yes_delete' || callbackData === 'no_delete') {
        return; // Skip handling these actions
      }

      // Check if it's a deletion confirmation that wasn't caught
      if (callbackData.startsWith('confirm_delete_trader_')) {
        const traderId = parseInt(callbackData.replace('confirm_delete_trader_', ''));
        console.log('Caught unhandled trader deletion for ID:', traderId);

        await ctx.answerCbQuery('Processing trader deletion...');

        try {
          // Delete the confirmation message
          await ctx.deleteMessage().catch(() => {});

          // Show direct message instead of loading animation
          const message = await ctx.reply('Deleting trader...');

          // Delete the trader
          await removeTrackedTrader(traderId);

          // Update message with success
          await ctx.telegram.editMessageText(
            ctx.chat?.id,
            message.message_id,
            undefined,
            '🟢 Trader deleted successfully!'
          );

          // Show updated list after a short delay
          setTimeout(() => showTrackedTraders(ctx), 1500);
        } catch (error) {
          console.error('Error in catch-all trader deletion:', error);
          await ctx.reply('🔴 Error deleting trader. Please try again later.');
        }
        return;
      }

      // Only answer for truly unhandled callbacks
      if (
        !callbackData.startsWith('edit_trader_') &&
        !callbackData.startsWith('toggle_trader_') &&
        !callbackData.startsWith('delete_trader_') &&
        !callbackData.startsWith('trader_edit_')
      ) {
        await ctx.answerCbQuery('This action is not implemented or was already processed.');
      }
    }
  });

  // Handle /traders command to open the traders list
  bot.command('traders', async (ctx: Context) => {
    try {
      console.log('[COMMAND] /traders command received');

      // Mark that the user just issued the traders command
      // This helps with address handling later
      const userId = ctx.from?.id;
      if (userId) {
        // Store in a variable to track last command
        lastCommand.set(userId, 'traders');

        // Clear after 2 minutes (assuming user is done interacting)
        setTimeout(() => {
          if (lastCommand.get(userId) === 'traders') {
            lastCommand.delete(userId);
          }
        }, 120000);
      }

      await showTrackedTraders(ctx);
    } catch (error) {
      console.error('Error processing /traders command:', error);
      await ctx.reply('🔴 Error showing traders. Please try again later.');
    }
  });
}

/**
 * Handle referral code validation and user creation
 * @param ctx Telegram context
 * @param referralCode The referral code to validate
 */
async function handleReferralCode(ctx: Context, referralCode: string): Promise<void> {
  try {
    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    // Validate the referral code
    const referrerId = await referralService.validateReferralCode(referralCode);

    if (!referrerId) {
      // Invalid referral code
      await ctx.reply('❌ Invalid or expired referral code. Please try again with a valid code.');
      return;
    }

    // Show loading message
    const loadingMessage = await ctx.reply('🕒 Creating your account...');

    // Create the user with Telegram data if they don't exist
    // or update them if they do
    const user = await getOrCreateUser(ctx);

    if (!user) {
      throw new Error('Failed to create user');
    }

    // Record the referral relationship
    await referralService.recordReferral(referrerId, user.id);

    // Generate a referral code for the new user
    await referralService.assignReferralCode(user.id);

    // Check if the user already has a Privy wallet
    const walletInfo = await getUserWalletInfo(user.telegram_id);

    // If the user doesn't have a wallet yet, create one
    if (!walletInfo || !walletInfo.walletAddress || !walletInfo.privyWalletId) {
      const policyId = CONFIG.POLICY_ID;
      const privyWallet = await createWallet('solana', policyId);

      if (!privyWallet || !privyWallet.id || !privyWallet.address) {
        throw new Error('Failed to create Privy wallet');
      }
      if (!privyWallet.policy_ids || privyWallet.policy_ids.length === 0) {
        await updateWalletPolicyId(privyWallet.id, policyId);
      }
      await updateUserWithPrivyWallet(user.telegram_id, {
        id: privyWallet.id,
        address: privyWallet.address,
        chain_type: privyWallet.chain_type || 'solana',
        created_at: privyWallet.created_at || Date.now(),
      });
    }

    // Clear onboarding state
    const stateManager = RedisStateManager.getInstance();
    await stateManager.deleteOnboardingState(telegramId);

    // Show welcome message and main menu
    await ctx.reply('🎉 Welcome to Juicy Bot! Your account has been created successfully.', {
      parse_mode: 'Markdown',
    });

    await showMainMenu(ctx, loadingMessage);
  } catch (error) {
    console.error('Error handling referral code:', error);
    await ctx.reply('🔴 Error setting up your account. Please try again later.');
  }
}

// Export utilities
export { sendRandomHappyMemeGif, sendRandomCryingMemeGif, formatNumber, generateMockTxHash };
