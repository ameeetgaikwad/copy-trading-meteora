import { Context, Markup } from 'telegraf';
import { getOrCreateUser, getPrivyWalletId, getTradeSettings } from '../../services/userService';
import { getUserWalletInfo } from '../../db/userDb';
import { LoadingAnimation } from '../../utils/loadingAnimation';
import { formatSolAmount, shortenAddressWithLink } from '../../utils/format';
import { PublicKey } from '@solana/web3.js';
import { getHeliusConnection } from '../../solana/connection';
import { exportPrivateKey } from '../../services/privyService';
import {
  fetchSolanaBalanceKit,
  fetchTokenBalanceKit,
  fetchTokenBalanceSolTracker,
  fetchTokenJup,
} from '../../utils/tokenUtils/tokenDetails';
import { RedisStateManager } from '../../services/redis/redisStateManager';
import { TransactionQueue } from '../../services/redis/transactionQueueCompat';

// Initialize state manager
const stateManager = RedisStateManager.getInstance();

// User conversation state for buy/sell operations
interface TokenSwapState {
  token: string;
  tokenName?: string;
  tokenSymbol?: string;
  tokenDecimals?: number;
  tokenBalance?: number;
  waitingForCustomBuyAmount?: boolean;
  waitingForCustomSellAmount?: boolean;
  tokenIdMap?: Map<string, { mint: string; symbol: string }>;
  swapDetails?: {
    inputToken: string;
    outputToken: string;
    inputAmount: number;
    expectedOutputAmount: string;
    slippageBps: number;
  };
}

export async function handleWalletCommand(ctx: Context): Promise<void> {
  const loadingMessage = await ctx.reply('⏳ Loading wallet details...');

  try {
    const user = await getOrCreateUser(ctx);
    const walletInfo = await getUserWalletInfo(user.telegram_id);

    if (!walletInfo?.walletAddress) {
      await ctx.telegram.editMessageText(
        ctx.chat.id, // Chat ID
        loadingMessage.message_id, // Message ID to edit
        undefined, // Inline message ID (unused here)
        "🔴 You don't have a wallet set up yet. Please use /start to create one.", // New message text
        { parse_mode: 'Markdown' } // Optional options like parse mode
      );
      return;
    }

    const connection = getHeliusConnection();
    const solBalance = await connection.getBalance(new PublicKey(walletInfo.walletAddress));
    let tokenBalances = null;

    try {
      tokenBalances = await fetchTokenBalanceSolTracker(walletInfo.walletAddress);
    } catch (error) {
      console.error('Error fetching token balances:', error);
    }

    // 🧾 Build formatted balance string
    const solscanUrl = `https://solscan.io/account/${walletInfo.walletAddress}`;
    let balanceText = `📍\`${walletInfo.walletAddress}\`[🅴](${solscanUrl})\n`;
    balanceText += `  ↳ *SOL Balance:* \`${formatSolAmount(solBalance)} SOL\`\n\n`;

    const tokens = tokenBalances?.tokens || [];
    const topTokens = tokens
      .filter((t: any) => t.token.symbol !== 'SOL')
      .sort((a: any, b: any) => (b.value || 0) - (a.value || 0))
      .slice(0, 5);

    if (topTokens.length > 0) {
      balanceText += '  *↳ Token Balances:*\n';
      balanceText += '```\n';
      topTokens.forEach((token: any) => {
        const symbol = token.token.symbol?.toUpperCase() || 'UNKNOWN';
        const balance = token.balance?.toFixed(4) || '0.0000';
        const value = token.value ? `≈ $${token.value.toFixed(2)}` : '';
        balanceText += `• ${symbol.padEnd(10)} ${balance.padEnd(10)} ${value}\n`;
      });
      balanceText += '```\n';
    } else {
      balanceText += `\n  ↳ No tokens found in wallet\n\n`;
    }

    if (tokenBalances?.total) {
      balanceText += `  💰 *Total Wallet Value:* $${tokenBalances.total.toFixed(2)}\n`;
    }

    // 💼 Wallet header
    const isPrivy = Boolean(walletInfo.privyWalletId);
    const walletTitle = isPrivy
      ? '💼 Your Solana Wallet (via Privy)\n\n'
      : '💼 Your Solana Wallet\n\n';

    const walletMessage = walletTitle + balanceText;

    // Inline buttons
    const keyboard = [];

    keyboard.push([Markup.button.callback('💰 Sell Tokens', 'sell_tokens')]);
    keyboard.push([
      Markup.button.url(
        '🔍 View on Solscan',
        `https://solscan.io/account/${walletInfo.walletAddress}`
      ),
      Markup.button.callback('🔑 Reveal Private Key', 'reveal_private_key'),
    ]);
    keyboard.push([Markup.button.callback('↩️ Back to Menu', 'main_menu')]);

    await ctx.telegram.editMessageText(
      ctx.chat.id,
      loadingMessage.message_id,
      undefined,
      walletMessage,
      {
        parse_mode: 'Markdown',
        link_preview_options: { is_disabled: true },
        ...Markup.inlineKeyboard(keyboard),
      }
    );
  } catch (error) {
    console.error('Error in wallet command:', error);
    await ctx.telegram.editMessageText(
      ctx.chat.id,
      loadingMessage.message_id,
      undefined,
      "🔴 You don't have a wallet set up yet. Please use /start to create one.",
      { parse_mode: 'Markdown' }
    );
  }
}

/**
 * Register wallet-related button handlers
 * @param bot Telegraf bot instance with action method
 */
export function registerWalletButtons(bot: any): void {
  // Copy wallet address button
  bot.action('copy_wallet_address', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Address copied to clipboard');

      const user = await getOrCreateUser(ctx);
      const walletInfo = await getUserWalletInfo(user.telegram_id);

      if (!walletInfo || !walletInfo.walletAddress) {
        await ctx.reply('🔴 Wallet address not found. Please use /start to create a wallet.');
        return;
      }

      await ctx.reply(
        `📋 *Your Wallet Address*\n\n` +
          `\`${walletInfo.walletAddress}\`\n\n` +
          `_Long press the address above to copy it_`,
        { parse_mode: 'Markdown' }
      );
    } catch (error) {
      console.error('Error copying wallet address:', error);
      await ctx.answerCbQuery('Error copying address');
    }
  });

  // View wallet balance button
  bot.action('view_wallet_balance', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Refreshing balance...');
      await handleWalletCommand(ctx);
    } catch (error) {
      console.error('Error refreshing wallet balance:', error);
      await ctx.answerCbQuery('Error refreshing balance');
    }
  });

  // Reveal private key button
  bot.action('reveal_private_key', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();

      // Show warning message first
      await ctx.reply(
        `⚠️ *SECURITY WARNING*\n\n` +
          `You are about to reveal your private key. This should ONLY be done in a secure, private environment.\n\n` +
          `*Never share your private key with anyone!*\n\n` +
          `Are you sure you want to proceed?`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('🟢 Yes, Show My Key', 'confirm_show_key')],
            [Markup.button.callback('🔴 Cancel', 'cancel_show_key')],
          ]),
        }
      );
    } catch (error) {
      console.error('Error revealing private key:', error);
      await ctx.reply('🔴 An error occurred while retrieving your private key.');
    }
  });

  // Confirm show private key
  bot.action('confirm_show_key', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage();

      const loadingAnimation = new LoadingAnimation(ctx, 'Decrypting your private key...');
      await loadingAnimation.start();

      try {
        const user = await getOrCreateUser(ctx);
        const privyWalletId = await getPrivyWalletId(user.id);

        if (!privyWalletId) {
          await loadingAnimation.stop(
            '🔴 Could not retrieve your private key. Please contact support.'
          );
          return;
        }
        const decryptedPrivateKey = await exportPrivateKey(privyWalletId);

        // Stop the loading animation
        await loadingAnimation.stop();

        // Send the message directly instead of through the loading animation
        const keyMessage = await ctx.reply(
          `🔑 *Your Private Key (auto-deletes in 20s)*\n\n` +
            `\`${decryptedPrivateKey}\`\n\n` +
            `⚠️ *SAVE THIS SECURELY!* Never share it with anyone.\n\n` +
            `_This message will self-destruct in 20 seconds_`,
          { parse_mode: 'Markdown' }
        );

        // Schedule message deletion for security
        setTimeout(async () => {
          try {
            if (ctx.chat && keyMessage) {
              await ctx.telegram.deleteMessage(ctx.chat.id, keyMessage.message_id);
              await ctx.reply('🔒 Private key message has been deleted for security.');
            }
          } catch (deleteError) {
            console.error('Error deleting private key message:', deleteError);
          }
        }, 20000); // 60 seconds
      } catch (error) {
        console.error('Error revealing private key:', error);
        await loadingAnimation.stop('🔴 Error retrieving private key. Please try again later.');
      }
    } catch (error) {
      console.error('Error in confirm show key:', error);
      await ctx.reply('🔴 Error processing your request. Please try again later.');
    }
  });

  // Cancel show private key
  bot.action('cancel_show_key', async (ctx: Context) => {
    await ctx.answerCbQuery('Operation cancelled');
    await ctx.deleteMessage();
    await ctx.reply('🟢 Private key reveal cancelled.');
  });

  // Handle "Sell Tokens" button
  bot.action('sell_tokens', async (ctx: Context) => {
    const loadingMessage = await ctx.reply('⏳ Loading tokens to sell...');
    try {
      await ctx.answerCbQuery('Loading tokens to sell...');
      // Get user info
      const user = await getOrCreateUser(ctx);
      if (!user || !user.wallet_address) {
        await ctx.telegram.editMessageText(
          ctx.chat.id,
          loadingMessage.message_id,
          undefined,
          '🔴 Error: Could not find your wallet.',
          { parse_mode: 'Markdown' }
        );
      }

      // Fetch token balances from SolanaTracker
      const tokenBalances = await fetchTokenBalanceSolTracker(user.wallet_address);

      if (!tokenBalances || !tokenBalances.tokens || tokenBalances.tokens.length === 0) {
        await ctx.telegram.editMessageText(
          ctx.chat.id,
          loadingMessage.message_id,
          undefined,
          '🔴 No tokens found in your wallet.',
          { parse_mode: 'Markdown' }
        );
        return;
      }

      // Get top tokens by value (excluding SOL)
      const topTokens = [...tokenBalances.tokens]
        .filter((token: any) => token.token.symbol !== 'SOL') // Filter out SOL
        .sort((a: any, b: any) => (b.value || 0) - (a.value || 0))
        .slice(0, 5); // Take top 5 by value

      if (topTokens.length === 0) {
        await ctx.telegram.editMessageText(
          ctx.chat.id,
          loadingMessage.message_id,
          undefined,
          '🔴 No tokens available to sell.',
          { parse_mode: 'Markdown' }
        );
        return;
      }

      // Create buttons for the top tokens
      const keyboard: any[] = [];

      // Store a mapping of short IDs to token data
      const tokenIdMap = new Map<string, { mint: string; symbol: string }>();

      // Add a button for each token
      topTokens.forEach((token: any, index: number) => {
        const tokenSymbol = token.token.symbol || 'Unknown';
        const tokenBalance = token.balance || 0;
        const tokenValue = token.value ? `$${token.value.toFixed(2)}` : '';
        const tokenMint = token.token.mint;

        // Skip tokens with zero balance
        if (tokenBalance <= 0) return;

        // Create a short ID for the token (index-based)
        const shortId = `t${index}`;

        // Store the mapping
        tokenIdMap.set(shortId, {
          mint: tokenMint,
          symbol: tokenSymbol,
        });

        // Add button with shortened callback data
        keyboard.push([
          Markup.button.callback(
            `${tokenSymbol} (${tokenBalance.toFixed(3)}) ${tokenValue}`,
            `sell_token_${shortId}`
          ),
        ]);
      });

      // Convert Map to a plain object for Redis storage
      // Redis can't store Maps directly
      const tokenIdMapObject = Object.fromEntries(tokenIdMap.entries());

      // Store the token ID map in Redis
      const userId = user.telegram_id;

      // Check if we already have a state
      let state: TokenSwapState;
      const existingState = await stateManager.getUserSwapState<TokenSwapState>(userId);

      if (existingState) {
        state = existingState;
        state.tokenIdMap = tokenIdMapObject as any;
      } else {
        state = {
          token: '',
          tokenIdMap: tokenIdMapObject as any,
        };
      }

      // Save to Redis
      await stateManager.setUserSwapState(userId, state);

      // Add back button
      keyboard.push([Markup.button.callback('↩️ Back to Wallet', 'view_wallet_balance')]);

      await ctx.telegram.editMessageText(
        ctx.chat.id,
        loadingMessage.message_id,
        undefined,
        '💰 Select a token to sell::',
        { parse_mode: 'Markdown', ...Markup.inlineKeyboard(keyboard) }
      );
    } catch (error) {
      console.error('Error loading tokens to sell:', error);
      await ctx.telegram.editMessageText(
        ctx.chat.id,
        loadingMessage.message_id,
        undefined,
        '🔴 Error fetching your tokens. Please try again later.',
        { parse_mode: 'Markdown' }
      );
    }
  });

  // Handle token-specific sell actions
  bot.action(/sell_token_(.+)/, async (ctx: Context) => {
    try {
      const shortId = (ctx as any).match[1];

      // Get user data
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.answerCbQuery('Session expired');
        return;
      }

      // Get user state from Redis
      let state: TokenSwapState;
      const existingState = await stateManager.getUserSwapState<TokenSwapState>(userId);

      if (!existingState || !existingState.tokenIdMap) {
        await ctx.answerCbQuery('Session expired or token data not found');
        return;
      }

      state = existingState;

      // Convert tokenIdMap from plain object back to Map if needed
      // Redis stores objects, not Map instances
      if (state.tokenIdMap && !(state.tokenIdMap instanceof Map)) {
        const mapData = state.tokenIdMap as Record<string, { mint: string; symbol: string }>;
        state.tokenIdMap = new Map(Object.entries(mapData));
      }

      // Get token data from the mapping
      if (!state.tokenIdMap || !state.tokenIdMap.has(shortId)) {
        await ctx.answerCbQuery('Token not found');
        return;
      }

      const tokenData = state.tokenIdMap.get(shortId)!;
      const tokenMint = tokenData.mint;
      const tokenSymbol = tokenData.symbol;

      const loadingMessage = await ctx.reply(`Fetching ${tokenSymbol} details...`);
      // Get user info
      const user = await getOrCreateUser(ctx);
      if (!user || !user.wallet_address) {
        await ctx.telegram.editMessageText(
          ctx.chat.id,
          loadingMessage.message_id,
          undefined,
          '🔴 Error: Could not find your wallet.',
          { parse_mode: 'Markdown' }
        );
        return;
      }

      const tradeSettings = await getTradeSettings(user.id);
      const defaultAmount = tradeSettings?.default_sol_amount || 1;

      // Get wallet address from user info
      const walletAddress = user.wallet_address;

      // Fetch token balances to get token balance
      const tokenBalances = await fetchTokenBalanceSolTracker(walletAddress);
      let userTokenBalance = '0';
      let tokenDecimals = 9; // Default decimals
      let tokenName = tokenSymbol;

      // Find the token in the user's balances
      if (tokenBalances && tokenBalances.tokens) {
        const tokenData = tokenBalances.tokens.find((t: any) => t.token.mint === tokenMint);

        if (tokenData) {
          userTokenBalance = tokenData.balance?.toString() || '0';
          tokenDecimals = tokenData.token.decimals || 9;
          tokenName = tokenData.token.name || tokenSymbol;
        }
      }

      const tokenDetails = await fetchTokenJup(tokenMint);
      // Update token info in state
      state.token = tokenMint;
      state.tokenSymbol = tokenSymbol;
      state.tokenName = tokenName;
      state.tokenDecimals = tokenDecimals;
      state.tokenBalance = parseFloat(userTokenBalance);

      // Save the updated state to Redis
      await stateManager.setUserSwapState(userId, state);

      await ctx.telegram.editMessageText(
        ctx.chat.id,
        loadingMessage.message_id,
        undefined,
        `🪙 *Token Info*\n\n` +
          `🔷 *Name:* ${state.tokenName}\n` +
          `💎 *Symbol:* ${state.tokenSymbol}\n` +
          `📬 *Address:* ${shortenAddressWithLink(tokenMint)}\n` +
          `🔢 *Decimals:* ${state.tokenDecimals}\n` +
          `🧊 *Frozen:* ${tokenDetails?.freeze_authority === null ? '🟢' : '🔴'}\n` +
          `🔒 *Mintable:* ${tokenDetails?.mint_authority === null ? '🟢' : '🔴'}\n` +
          `🪐 *Jup verified:* ${tokenDetails?.tags?.includes('verified') ? '🟢' : '🔴'}\n` +
          `📊 *24h Volume:* $${Math.floor(tokenDetails?.daily_volume || 0)} USD\n\n` +
          `💼 *Your Balance:* ${userTokenBalance} ${state.tokenSymbol}\n\n` +
          `🌐 [DEXSCREENER](https://dexscreener.com/solana/${tokenMint}) • [GMGN](https://gmgn.ai/sol/token/${tokenMint}) • [BIRDEYE](https://birdeye.so/token/${tokenMint})\n\n` +
          `⚙️ *Select an action to proceed:*`,
        {
          parse_mode: 'Markdown',
          link_preview_options: {
            is_disabled: true,
          },
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback(`Buy ${defaultAmount} SOL`, `buy_wallet_${defaultAmount}_${shortId}`),
              Markup.button.callback(`Buy 5 SOL`, `buy_wallet_5_${shortId}`),
              Markup.button.callback(`Buy X SOL`, `buy_wallet_x_${shortId}`),
            ],
            // Sell options row
            [
              Markup.button.callback(`Sell 50%`, `sell_wallet_50_${shortId}`),
              Markup.button.callback(`Sell 100%`, `sell_wallet_100_${shortId}`),
              Markup.button.callback(`Sell X`, `sell_wallet_x_${shortId}`),
            ],
            // External links row
            [
              Markup.button.url('🪐 Jupiter', `https://jup.ag/swap/SOL-${tokenSymbol}`),
              Markup.button.url(
                '📊 Birdeye',
                `https://birdeye.so/token/${tokenSymbol}?chain=solana`
              ),
            ],
            [Markup.button.callback('↩️ Back to Tokens', 'sell_tokens')],
          ]),
        }
      );
    } catch (error) {
      console.error('Error preparing token details:', error);
      await ctx.reply('🔴 Error loading token details. Please try again later.');
    }
  });

  bot.action(/^buy_wallet_(\d+(\.\d+)?)_(.+)$/, async (ctx: Context) => {
    try {
      const match = (ctx as any).match as RegExpExecArray;
      const solAmount = parseFloat(match[1]);
      const shortId = match[2];
  
      await ctx.answerCbQuery('Preparing swap...');
  
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }
  
      const state = await stateManager.getUserSwapState<TokenSwapState>(userId);
      if (!state) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }
  
      if (state.tokenIdMap && !(state.tokenIdMap instanceof Map)) {
        const mapData = state.tokenIdMap as Record<string, { mint: string; symbol: string }>;
        state.tokenIdMap = new Map(Object.entries(mapData));
      }
  
      if (!state.tokenIdMap || !state.tokenIdMap.has(shortId)) {
        await ctx.answerCbQuery('Token not found');
        return;
      }
  
      const tokenData = state.tokenIdMap.get(shortId)!;
      state.token = tokenData.mint;
      state.tokenSymbol = tokenData.symbol;
      await stateManager.setUserSwapState(userId, state);
  
      await handleTokenBuy(ctx, solAmount);
    } catch (error) {
      console.error('Error handling buy token:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });
  

  // Handle buy token with custom amount
  bot.action(/buy_wallet_x_(.+)/, async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Enter custom amount...');

      // Get user data
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }

      // Retrieve state from Redis
      const state = await stateManager.getUserSwapState<TokenSwapState>(userId);
      if (!state) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }

      // Ensure token data is available
      if (!state.token || !state.tokenSymbol) {
        await ctx.reply('🔴 Token data not found. Please try again.');
        return;
      }

      console.log(
        `Setting waitingForCustomBuyAmount for user ${userId} with token ${state.tokenSymbol}`
      );

      // Set waiting flag and reset any other waiting flags
      state.waitingForCustomBuyAmount = true;
      state.waitingForCustomSellAmount = false;

      // Save updated state to Redis
      await stateManager.setUserSwapState(userId, state);

      // Prompt for custom amount
      await ctx.reply(
        `💰 *Buy ${state.tokenSymbol}*\n\n` +
          'Please enter the amount of SOL you want to swap:\n\n' +
          'For example: 0.5, 2, 10\n\n' +
          'Or use /cancel to abort.',
        { parse_mode: 'Markdown' }
      );
    } catch (error) {
      console.error('Error handling custom buy:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle sell token (50%)
  bot.action(/sell_wallet_50_(.+)/, async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Preparing sell...');

      // Get user data
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }

      // Retrieve state from Redis
      const state = await stateManager.getUserSwapState<TokenSwapState>(userId);
      if (!state) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }
      // Process the sell
      handleTokenSell(ctx, 50);
    } catch (error) {
      console.error('Error handling sell 50%:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle sell token (100%)
  bot.action(/sell_wallet_100_(.+)/, async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Preparing sell...');

      // Get user data
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }

      // Retrieve state from Redis
      const state = await stateManager.getUserSwapState<TokenSwapState>(userId);
      if (!state) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }
      // Process the sell
      handleTokenSell(ctx, 100);
    } catch (error) {
      console.error('Error handling sell 100%:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle sell token with custom amount
  bot.action(/sell_wallet_x_(.+)/, async (ctx: Context) => {
    try {
      await ctx.answerCbQuery('Enter custom amount...');

      // Get user data
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }

      // Retrieve state from Redis
      const state = await stateManager.getUserSwapState<TokenSwapState>(userId);
      if (!state) {
        await ctx.reply('🔴 Session expired. Please try again.');
        return;
      }

      // Ensure token data is available
      if (!state.token || !state.tokenSymbol) {
        await ctx.reply('🔴 Token data not found. Please try again.');
        return;
      }

      console.log(
        `Setting waitingForCustomSellAmount for user ${userId} with token ${state.tokenSymbol}`
      );

      // Set waiting flag and reset any other waiting flags
      state.waitingForCustomSellAmount = true;
      state.waitingForCustomBuyAmount = false;

      // Save updated state to Redis
      await stateManager.setUserSwapState(userId, state);

      // Prompt for custom amount
      await ctx.reply(
        `💰 *Sell ${state.tokenSymbol}*\n\n` +
          'Please enter the percentage of your tokens to sell (1-100):\n\n' +
          'For example: 25, 75, 100\n\n' +
          'Or use /cancel to abort.',
        { parse_mode: 'Markdown' }
      );
    } catch (error) {
      console.error('Error handling custom sell:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle cancel swap button
  bot.action('cancel_swap', async (ctx: Context) => {
    try {
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.answerCbQuery('Session expired');
        return;
      }

      await ctx.answerCbQuery('Swap cancelled');
      await ctx.deleteMessage().catch(() => {});

      await ctx.reply('🟢 Swap cancelled. Is there anything else you would like to do?');
    } catch (error) {
      console.error('Error canceling swap:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle /cancel command for swap operations
  bot.command('cancel', async (ctx: Context) => {
    try {
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.reply('🔴 Error: Could not identify user.');
        return;
      }

      // Check if user has an active swap state
      if (await stateManager.hasUserSwapState(userId)) {
        // Get the state
        const state = await stateManager.getUserSwapState<TokenSwapState>(userId);

        // Only process if waiting for input
        if (state && (state.waitingForCustomBuyAmount || state.waitingForCustomSellAmount)) {
          // Reset the waiting flags
          state.waitingForCustomBuyAmount = false;
          state.waitingForCustomSellAmount = false;

          // Save the updated state
          await stateManager.setUserSwapState(userId, state);

          await ctx.reply('🟢 Operation cancelled. What would you like to do next?');
        } else {
          await ctx.reply('ℹ️ No active swap operation to cancel.');
        }
      } else {
        await ctx.reply('ℹ️ No active operation to cancel.');
      }
    } catch (error) {
      console.error('Error handling cancel command:', error);
      await ctx.reply('🔴 An error occurred while processing your request.');
    }
  });

  bot.use(async (ctx: Context, next: () => Promise<void>) => {
    // Only process text messages
    if (!ctx.message || !('text' in ctx.message)) {
      return next();
    }

    const userId = ctx.from?.id;
    if (!userId) {
      return next();
    }

    console.log(`[SWAP MIDDLEWARE] Checking if user ${userId} has active swap state`);

    // Get state from Redis

    // Process the message with our new function
    const processed = await processSwapInput(ctx, ctx.message.text.trim());
    if (processed) {
      console.log(`[SWAP MIDDLEWARE] Message processed by processSwapInput`);
      return; // Stop processing
    }

    // If we got here, the message wasn't processed, so continue with the next handler
    console.log(`[SWAP MIDDLEWARE] Message not processed by swap handler, passing to next handler`);
    return next();
  });
}
/**
 * Handle token buy operation with Jupiter swap
 * @param ctx Telegram context
 * @param solAmount Amount of SOL to use for buying
 */
async function handleTokenBuy(ctx: Context, solAmount: number): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId || !(await stateManager.hasUserSwapState(userId))) {
      // Check if this is a callback query context before calling answerCbQuery
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return;
    }

    // Get state data
    const state = await stateManager.getUserSwapState<TokenSwapState>(userId);
    if (!state) return;
    const tokenAddress = state.token;

    // Initial status message
    const statusMessage = await ctx.reply(
      `⚪ *Broadcasting Transaction...*\n\n` +
        `Swapping ${solAmount} SOL for ${state.tokenSymbol}\n\n` +
        `Please wait for transaction confirmation...`,
      { parse_mode: 'Markdown' }
    );

    const user = await getOrCreateUser(ctx);
    const userWallet = user.wallet_address;
    if (!userWallet) {
      await ctx.telegram.editMessageText(
        ctx.chat!.id,
        statusMessage.message_id,
        undefined,
        `🔴 Could not access your wallet. Please try again later.`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const { balance: solanaBalance } = await fetchSolanaBalanceKit(userWallet);
    if (!solanaBalance || solanaBalance < 0.01 || solanaBalance < solAmount) {
      await ctx.telegram.editMessageText(
        ctx.chat!.id,
        statusMessage.message_id,
        undefined,
        `🔴 You don't have enough SOL.`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    // Get transaction queue instance
    const txQueue = await TransactionQueue.getInstance();

    // Add swap operation to the queue
    const jobId = await txQueue.addToQueue(userId, 'TOKEN_BUY', {
      chatId: ctx.chat?.id,
      messageId: statusMessage.message_id,
      userWallet,
      tokenAddress,
      tokenSymbol: state.tokenSymbol || 'Unknown',
      tokenDecimals: state.tokenDecimals || 9,
      solAmount,
    });

    // Register a callback for job status updates
    txQueue.onJobUpdate(jobId, async job => {
      try {
        if (job.status === 'completed' && job.result) {
          const result = job.result;
          if (result.success) {
            // Update the status message with success
            await ctx.telegram.editMessageText(
              ctx.chat!.id,
              statusMessage.message_id,
              undefined,
              `🟢 *Swap Successful!*\n\n` +
                `Swapped ${result.inputAmount} SOL for ${result.outputAmount} ${result.tokenSymbol}\n\n` +
                `Transaction: \`${result.transactionSignature}\``,
              {
                parse_mode: 'Markdown',
                ...Markup.inlineKeyboard([
                  [
                    Markup.button.url(
                      '🔍 View on SolScan',
                      `https://solscan.io/tx/${result.transactionSignature}`
                    ),
                  ],
                ]),
              }
            );
          } else {
            // Update with error
            await ctx.telegram.editMessageText(
              ctx.chat!.id,
              statusMessage.message_id,
              undefined,
              `🔴 *Swap Failed*\n\n` + `Error: ${result.error}\n\n` + `Please try again later.`,
              { parse_mode: 'Markdown' }
            );
          }
        } else if (job.status === 'failed') {
          // Update with error
          await ctx.telegram.editMessageText(
            ctx.chat!.id,
            statusMessage.message_id,
            undefined,
            `🔴 *Error processing swap*\n\n` +
              `An error occurred while processing your swap. Please try again later.\n\n` +
              `Error: ${job.error || 'Unknown error'}`,
            { parse_mode: 'Markdown' }
          );
        }
      } catch (error) {
        console.error('Error handling job update:', error);
      }
    });

    console.log(`Added TOKEN_BUY job with ID: ${jobId}`);

    // Inform user if they're queued behind other operations
    const queueLength = (await txQueue.getQueueLength(userId)) as number;
    if (queueLength > 1) {
      await ctx.telegram.editMessageText(
        ctx.chat!.id,
        statusMessage.message_id,
        undefined,
        `⏳ *Your request has been queued*\n\n` +
          `Position in queue: ${queueLength}\n\n` +
          `Your transaction will be processed shortly.`,
        { parse_mode: 'Markdown' }
      );
    }
  } catch (error) {
    console.error('Error handling token buy:', error);
    // Don't use answerCbQuery here, use a generic error handling approach
    try {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Error processing your request');
      } else {
        await ctx.reply('🔴 Error processing your request. Please try again.');
      }
    } catch (err) {
      console.error('Error sending error message:', err);
    }
  }
}

async function handleTokenSell(ctx: Context, percentToSell: number): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId || !(await stateManager.hasUserSwapState(userId))) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return;
    }

    const state = await stateManager.getUserSwapState<TokenSwapState>(userId);
    if (!state) return;

    const tokenAddress = state.token;

    if ('callback_query' in ctx.update) {
      await ctx.answerCbQuery(`Preparing to sell ${percentToSell}% of tokens...`);
    }
    const statusMessage = await ctx.reply(
      `⚪ *Fetching token balance...*\n\n` + `Please wait for transaction confirmation...`,
      { parse_mode: 'Markdown' }
    );

    try {
      const user = await getOrCreateUser(ctx);
      const userWallet = user.wallet_address;
      const { amount, decimals } = await fetchTokenBalanceKit(tokenAddress, userWallet);
      const { balance: solanaBalance } = await fetchSolanaBalanceKit(userWallet);

      if (!solanaBalance || solanaBalance < 0.01) {
        await ctx.telegram.editMessageText(
          ctx.chat!.id,
          statusMessage.message_id,
          undefined,
          `🔴 You don't have enough SOL.`,
          { parse_mode: 'Markdown' }
        );
        return;
      }

      if (!userWallet) {
        await ctx.telegram.editMessageText(
          ctx.chat!.id,
          statusMessage.message_id,
          undefined,
          `🔴 Could not access your wallet. Please try again later.`,
          { parse_mode: 'Markdown' }
        );
        return;
      }
      if (!amount) {
        await ctx.telegram.editMessageText(
          ctx.chat!.id,
          statusMessage.message_id,
          undefined,
          `🔴 Could not access your token amount. Please try again later.`,
          { parse_mode: 'Markdown' }
        );
        return;
      }

      const sellAmount = Math.floor((parseInt(amount) * percentToSell) / 100);
      const formattedSellAmount = (sellAmount / Math.pow(10, decimals)).toFixed(6);

      await ctx.telegram.editMessageText(
        ctx.chat!.id,
        statusMessage.message_id,
        undefined,
        `⚪ *Broadcasting Transaction...*\n\n` +
          `Selling ${formattedSellAmount} ${state.tokenSymbol} (${percentToSell}%)\n\n` +
          `Please wait for transaction confirmation...`,
        { parse_mode: 'Markdown' }
      );

      const txQueue = await TransactionQueue.getInstance();

      await txQueue.addToQueue(userId, 'TOKEN_SELL', {
        chatId: ctx.chat?.id,
        messageId: statusMessage.message_id,
        userWallet,
        tokenAddress,
        tokenSymbol: state.tokenSymbol || 'Unknown',
        tokenDecimals: state.tokenDecimals || 9,
        sellAmount,
        percentToSell,
      });

      // Inform user if they're queued behind other operations
      const queueLength = (await txQueue.getQueueLength(userId)) as number;
      if (queueLength > 1) {
        await ctx.telegram.editMessageText(
          ctx.chat!.id,
          statusMessage.message_id,
          undefined,
          `⏳ *Your request has been queued*\n\n` +
            `Position in queue: ${queueLength}\n\n` +
            `Your transaction will be processed shortly.`,
          { parse_mode: 'Markdown' }
        );
      }
    } catch (error) {
      console.error('Error in token sell preparation:', error);
      await ctx.telegram.editMessageText(
        ctx.chat!.id,
        statusMessage.message_id,
        undefined,
        `🔴 Error preparing the sell operation. Please try again later.`,
        { parse_mode: 'Markdown' }
      );
    }
  } catch (error) {
    console.error('Error handling token sell:', error);
    // Handle error display based on context type
    try {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Error processing your request');
      } else {
        await ctx.reply('🔴 Error processing your request. Please try again.');
      }
    } catch (err) {
      console.error('Error sending error message:', err);
    }
  }
}

/**
 * Process text input for custom swap operations
 * @param ctx Telegram context
 * @param text Text input from user
 * @returns true if the message was processed, false otherwise
 */
export async function processSwapInput(ctx: Context, text: string): Promise<boolean> {
  try {
    const userId = ctx.from?.id;
    if (!userId) return false;

    // Mark the message as handled to prevent double-processing
    (ctx as any)._isHandledByCustomBuySell = true;

    // Check if there's an active swap state
    if (!(await stateManager.hasUserSwapState(userId))) {
      return false;
    }

    const swapState = await stateManager.getUserSwapState<TokenSwapState>(userId);
    if (!swapState) return false;

    // Check if we're waiting for a custom amount
    if (swapState.waitingForCustomBuyAmount) {
      // Reset waiting flag first
      swapState.waitingForCustomBuyAmount = false;
      await stateManager.setUserSwapState(userId, swapState);

      // Parse amount
      const amount = parseFloat(text);
      if (isNaN(amount) || amount < 0.0001) {
        await ctx.reply('⚠️ Invalid amount. Please enter a number like 0.1, 0.5, etc.');

        // Re-enable waiting flag
        swapState.waitingForCustomBuyAmount = true;
        await stateManager.setUserSwapState(userId, swapState);
        return true;
      }

      // Process the buy using existing function
      await handleTokenBuy(ctx, amount);
      return true;
    }

    if (swapState.waitingForCustomSellAmount) {
      // Reset waiting flag first
      swapState.waitingForCustomSellAmount = false;
      await stateManager.setUserSwapState(userId, swapState);

      // Parse percentage
      const percentage = parseFloat(text);
      if (isNaN(percentage) || percentage < 0.1 || percentage > 100) {
        await ctx.reply('⚠️ Invalid percentage. Please enter a number between 0.1 and 100.');

        // Re-enable waiting flag
        swapState.waitingForCustomSellAmount = true;
        await stateManager.setUserSwapState(userId, swapState);
        return true;
      }

      // Process the sell using existing function
      await handleTokenSell(ctx, percentage);
      return true;
    }

    return false;
  } catch (error) {
    console.error('[PROCESS SWAP INPUT] Error processing swap input:', error);
    return false;
  }
}
