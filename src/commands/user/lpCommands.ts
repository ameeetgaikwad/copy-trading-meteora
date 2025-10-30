import { Context, Markup } from 'telegraf';
import { PublicKey } from '@solana/web3.js';
import { getOrCreateUser, getTradeSettings } from '../../services/userService';
import { LoadingAnimation } from '../../utils/loadingAnimation';
import { TransactionQueue } from '../../services/redis/transactionQueueCompat';
import { RedisStateManager } from '../../services/redis/redisStateManager';
import {
  fetchSolanaBalanceKit,
  fetchTokenBalanceKit,
  fetchTokenJup,
} from '../../utils/tokenUtils/tokenDetails';
import { shortenAddressWithLink } from '../../utils/format';
import { getMeteoraPools } from '../../actions/meteoraPools';

// Initialize state manager
const stateManager = RedisStateManager.getInstance();

// Position types for LP creation
enum PositionType {
  BALANCED = 'balanced',
  ONE_SIDED = 'one_sided',
}

// Strategy types for LP creation
enum StrategyType {
  SPOT = 'spot',
  CURVE = 'curve',
  BID_ASK = 'bid_ask',
}

// Liquidity side for one-sided positions
enum LiquiditySide {
  SOL = 'sol',
  TOKEN = 'token',
}

// User conversation state for LP creation
interface LPCreationState {
  token: string;
  tokenName?: string;
  tokenSymbol?: string;
  binStep?: number;
  tokenDecimals?: number;
  tokenPrice?: number;
  strategy?: StrategyType;
  positionType?: PositionType;
  liquiditySide?: LiquiditySide;
  amountToken?: number;
  amountSol?: number;
  tokenBalance?: number;
  pairAddress?: string;
  slippage?: number;
  waitingForCustomSol?: boolean;
  waitingForCustomPool?: boolean;
  waitingForCustomBuyAmount?: boolean;
  waitingForCustomSellAmount?: boolean;
  messageId?: number;
  lastMessageHash?: string;
  swapDetails?: {
    inputToken: string;
    outputToken: string;
    inputAmount: number;
    expectedOutputAmount: string;
    slippageBps: number;
  };
}

/**
 * Helper function to get LP state safely with proper typing
 * @param ctx Telegram context
 * @returns Object with userId and state if successful, or null if failed
 */
async function getLPStateData(
  ctx: Context
): Promise<{ userId: number; state: LPCreationState } | null> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('User not identified');
      } else {
        await ctx.reply('🔴 Error: Could not identify user.');
      }
      return null;
    }

    // Check if LP state exists
    const hasState = await stateManager.hasUserLPState(userId);
    if (!hasState) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else {
        await ctx.reply('🔴 Session expired. Please start again with /lp_create.');
      }
      return null;
    }

    // Get the state
    const state = await stateManager.getUserLPState<LPCreationState>(userId);
    if (!state) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session data not found');
      } else {
        await ctx.reply('🔴 Session expired. Please start again with /lp_create.');
      }
      return null;
    }

    return { userId, state };
  } catch (error) {
    console.error('Error getting LP state:', error);
    if ('callback_query' in ctx.update) {
      await ctx.answerCbQuery('Error processing your request');
    } else {
      await ctx.reply('🔴 An error occurred. Please try again.');
    }
    return null;
  }
}

/**
 * Start manual LP creation process
 * @param ctx Telegram context
 */
export async function startManualLPCreation(ctx: Context): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      await ctx.reply('🔴 Error: Could not identify user.');
      return;
    }
    const initialState: LPCreationState = {
      token: '',
      waitingForCustomSol: false,
      waitingForCustomPool: false,
      slippage: 0.5, // Default slippage
    };

    await stateManager.setUserLPState(userId, initialState);

    await ctx.reply(
      '🪙 *Create LP Position*\n\n' +
        'Please enter the token address you want to add liquidity for.\n\n' +
        'This will be paired with SOL in a liquidity pool.',
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error starting LP creation:', error);
    await ctx.reply(
      '🔴 An error occurred while starting the LP creation flow. Please try again later.'
    );
  }
}

/**
 * Handle token address submission
 * @param ctx Telegram context
 * @param tokenAddress Token address
 */
export async function handleTokenAddressSubmission(
  ctx: Context,
  tokenAddress: string
): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      await ctx.reply('🔴 Error: Could not identify user.');
      return;
    }
    await clearLPCreationState(userId);
    const initialState: LPCreationState = {
      token: tokenAddress,
      waitingForCustomSol: false,
      waitingForCustomPool: false,
      slippage: 0.5, // Default slippage
    };

    await stateManager.setUserLPState(userId, initialState);
    if (tokenAddress.length < 32 || tokenAddress.length > 44) {
      await ctx.reply(
        "⚠️ That doesn't look like a valid Solana token address. Please enter a valid address or type /cancel to abort."
      );
      return;
    }

    await ctx.reply('Select Action To Perform', {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('🌊 Open LP Position', 'action_open_lp')],
        [Markup.button.callback('Buy/Sell Tokens', 'action_buy_sell')],
      ]),
    });
  } catch (error) {
    console.error('Error handling token address:', error);
    await ctx.reply('🔴 An error occurred. Please try again or use /cancel to abort.');
  }
}

/**
 * Clear LP creation state for user
 * @param userId Telegram user ID
 */
export async function clearLPCreationState(userId: number): Promise<void> {
  await stateManager.deleteLPState(userId);
}

/**
 * Handle cancel command to abort any ongoing operation
 * @param ctx Telegram context
 */
export async function handleCancelCommand(ctx: Context): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      await ctx.reply('🔴 Error: Could not identify user.');
      return;
    }

    if (await stateManager.hasLPState(userId)) {
      await clearLPCreationState(userId);
      await ctx.reply('🟢 Operation cancelled. What would you like to do next?');
    } else {
      await ctx.reply('ℹ️ No active operation to cancel.');
    }
  } catch (error) {
    console.error('Error handling cancel command:', error);
    await ctx.reply('🔴 An error occurred while processing your request.');
  }
}

/**
 * Get LP creation state for user
 * @param userId Telegram user ID
 * @returns The user's LP creation state or null if not found
 */
export async function getLPCreationState(userId: number): Promise<LPCreationState | null> {
  return await stateManager.getUserLPState<LPCreationState>(userId);
}

async function handlePoolSelection(ctx: Context, userId: number): Promise<void> {
  try {
    const state = await stateManager.getUserLPState<LPCreationState>(userId);
    if (!state) {
      await ctx.reply('🔴 Session expired. Please start again with /lp_create.');
      return;
    }
    const loadingMessage = await ctx.reply('🏊 *Finding the best Meteora pools...*', {
      parse_mode: 'Markdown',
    });
    const solMint = 'So11111111111111111111111111111111111111112';
    const pools = await getMeteoraPools(state.token, solMint);

    // If no pools found
    if (!pools || pools.length === 0) {
      await ctx.telegram.deleteMessage(ctx.chat!.id, loadingMessage.message_id).catch(() => {});
      await ctx.reply(
        `🔴 No Meteora pools found for ${state.tokenSymbol}-SOL pair. Please try another token.`
      );
      return;
    }

    let poolsInfoText = `*Top Meteora Pools for ${state.tokenSymbol}-SOL Pair*\n\n`;

    pools.forEach((pool, index) => {
      const formattedApr = pool.apr.toFixed(2) + '%';
      const formattedBinStep = pool.bin_step;
      const formattedBaseFeePercentage = pool.base_fee_percentage + '%';
      const formattedLiquidity = formatCurrency(pool.liquidity);
      const formattedVolume = pool.volume24h ? formatCurrency(pool.volume24h) : 'N/A';
      const shortAddr = pool.address.slice(0, 4) + '...' + pool.address.slice(-4);
      const solscanLink = `https://solscan.io/account/${pool.address}`;
    
      poolsInfoText +=
        `${index + 1}. [${pool.tokenA.symbol}-${pool.tokenB.symbol} (${shortAddr})](${solscanLink})\n` +
        '```\n' +
        `↳ TVL: ${formattedLiquidity} • Step: ${formattedBinStep} • Fee: ${formattedBaseFeePercentage}\n` +
        `↳ 24H APR: ${formattedApr} • Vol: ${formattedVolume}\n` +
        '```\n\n';
    });
    
    poolsInfoText += '_Select a pool or enter a custom address:_';
    await ctx.telegram.editMessageText(
      ctx.chat!.id,
      loadingMessage.message_id,
      undefined,
      poolsInfoText,
      {
        parse_mode: 'Markdown',
        link_preview_options: { is_disabled: true },
        ...Markup.inlineKeyboard([
          pools.map((pool, index) =>
            Markup.button.callback(
              `${index + 1}`,
              `lp_pool_${pool.address}|${pool.bin_step}`
            )
          ),
          [
            Markup.button.callback('📋 Enter Custom Pool Address', 'lp_pool_custom|0'),
          ],
        ]),
      }
    );
    
  } catch (error) {
    console.error('Error handling pool selection:', error);
    await ctx.reply('🔴 An error occurred while processing your request.');
  }
}

/**
 * Handle SOL amount selection and proceed to pool selection
 * @param ctx Telegram context
 * @param userId User's Telegram ID
 * @param solAmount Selected SOL amount
 */
async function handleSolAmountSelection(
  ctx: Context,
  userId: number,
  solAmount: number
): Promise<void> {
  try {
    const state = await stateManager.getUserLPState<LPCreationState>(userId);
    if (!state) {
      await ctx.reply('🔴 Session expired. Please start again with /lp_create.');
      return;
    }
    state.amountSol = solAmount;
    await stateManager.setUserLPState(userId, state);
    await handleAddLiquiditySubmission(ctx, userId);
  } catch (error) {
    console.error('Error handling SOL amount selection:', error);
    await ctx.reply(
      '🔴 Error processing your selection. Please try again or use /cancel to abort.'
    );
  }
}

async function handleAddLiquiditySubmission(ctx: Context, userId: number): Promise<void> {
  try {
    const state = await stateManager.getUserLPState<LPCreationState>(userId);
    if (!state) {
      await ctx.reply('🔴 Session expired. Please start again with /lp_create.');
      return;
    }

    const strategy = state.strategy;
    const positionType = state.positionType;
    const liquiditySide = state.liquiditySide;
    const amountSol = parseFloat(state.amountSol.toString());
    const messageId = state.messageId;

    const lpMessageButtons = [];
    const user = await getOrCreateUser(ctx);
    const tradeSettings = await getTradeSettings(user.id);
    const defaultAmount = tradeSettings?.default_sol_amount || 1;

    lpMessageButtons.push([Markup.button.callback('----Select Strategy----', 'noop')]);

    lpMessageButtons.push([
      Markup.button.callback(
        strategy === StrategyType.SPOT ? '🟢Spot' : 'Spot',
        'lp_strategy_spot'
      ),
      Markup.button.callback(
        strategy === StrategyType.CURVE ? '🟢Curve' : 'Curve',
        'lp_strategy_curve'
      ),
      Markup.button.callback(
        strategy === StrategyType.BID_ASK ? '🟢BidAsk' : 'BidAsk',
        'lp_strategy_bid_ask'
      ),
    ]);

    lpMessageButtons.push([Markup.button.callback('----Select Position Type----', 'noop')]);

    lpMessageButtons.push([
      Markup.button.callback(
        positionType === PositionType.BALANCED ? '🟢Balanced' : 'Balanced',
        'lp_type_balanced'
      ),
      Markup.button.callback(
        positionType === PositionType.ONE_SIDED ? '🟢One-Sided' : 'One-Sided',
        'lp_type_one_sided'
      ),
    ]);

    lpMessageButtons.push([Markup.button.callback('----Select Liquidity Side----', 'noop')]);

    lpMessageButtons.push([
      Markup.button.callback(
        liquiditySide === LiquiditySide.SOL || positionType === PositionType.BALANCED
          ? '🟢SOL'
          : 'SOL',
        'lp_side_sol'
      ),
      Markup.button.callback(
        liquiditySide === LiquiditySide.TOKEN || positionType === PositionType.BALANCED
          ? `🟢${state.tokenSymbol}`
          : `${state.tokenSymbol}`,
        'lp_side_token'
      ),
    ]);

    lpMessageButtons.push([Markup.button.callback('----Select Amount----', 'noop')]);

    lpMessageButtons.push([
      Markup.button.callback(amountSol === defaultAmount ? `🟢 ${defaultAmount} SOL` : `${defaultAmount} SOL`, `lp_sol_amount_${defaultAmount}`),
      Markup.button.callback(amountSol === 5.0 ? `🟢 5 SOL` : `5 SOL`, `lp_sol_amount_5`),
      Markup.button.callback(
        amountSol !== defaultAmount && amountSol !== 5.0 ? `🟢 ${amountSol} SOL` : `X SOL`, 
        'lp_sol_amount_custom'
      ),
    ]);

    lpMessageButtons.push([Markup.button.callback('🌊 Open LP Position', 'handle_lp_confirm')]);

    const lpMessageText = `🏊 *Selected Meteora Pool:* ${shortenAddressWithLink(state.pairAddress)}\n\n`;
    
    // Create a hash of the current message content and buttons to detect changes
    const currentMessageHash = JSON.stringify({
      text: lpMessageText,
      buttons: lpMessageButtons.map(row => row.map(btn => ({ text: btn.text, callback_data: btn.callback_data })))
    });
    
    // Check if this is the same content as last time to prevent "message is not modified" error
    if (state.lastMessageHash === currentMessageHash && messageId !== 0) {
      // Content is identical, skip the update
      return;
    }
    
    // Store the hash for next comparison
    state.lastMessageHash = currentMessageHash;
    await stateManager.setUserLPState(userId, state);
    
    if (messageId !== 0) {
      await ctx.telegram.editMessageText(ctx.chat.id, messageId, undefined, lpMessageText, {
        parse_mode: 'Markdown',
        link_preview_options: { is_disabled: true },
        ...Markup.inlineKeyboard(lpMessageButtons),
      });
    } else {
     const newMessage = await ctx.reply(lpMessageText, {
        parse_mode: 'Markdown',
        link_preview_options: { is_disabled: true },
        ...Markup.inlineKeyboard(lpMessageButtons),
      });
      state.messageId = newMessage.message_id;
      await stateManager.setUserLPState(userId, state);
    }
  } catch (error) {
    console.error('Error handling SOL amount selection:', error);
    await ctx.reply(
      '🔴 Error processing your selection. Please try again or use /cancel to abort.'
    );
  }
}

/**
 * Register LP-related button handlers
 * @param bot Telegraf bot instance with action method
 */
export function registerLPButtons(bot: any): void {
  bot.action('action_open_lp', async (ctx: Context) => {
    try {
      const userStateData = await getLPUserState(ctx);
      const { state, userId } = userStateData;

      // Show loading animation message
      const loadingMessage = await ctx.reply('📡 *Hang Tight Fetching Token Details...*', {
        parse_mode: 'Markdown',
      });

      const tokenAddress = state.token;
      const tokenData = await fetchTokenJup(tokenAddress);
      state.tokenSymbol = tokenData?.symbol || tokenAddress.slice(0, 4);
      state.tokenName = tokenData?.name || `Token ${tokenAddress.slice(0, 4)}`;
      state.tokenDecimals = tokenData?.decimals || 9;
      state.tokenPrice = tokenData?.price || 0; // Get user's token balance if possible
      let tokenBalance = '0';
      try {
        const user = await getOrCreateUser(ctx);
        const { amount } = await fetchTokenBalanceKit(tokenAddress, user.wallet_address);
        if (amount) {
          tokenBalance = amount;
          state.tokenBalance = Number(tokenBalance);
        }
      } catch (balanceError) {
        console.error('Error fetching token balance:', balanceError);
      }
      await stateManager.setUserLPState(userId, state);

      await ctx.telegram.deleteMessage(ctx.chat!.id, loadingMessage.message_id).catch(() => {});

      // Show token details modal with buy/sell options
      await ctx.reply(
        `🪙 *Token Info* \n\n` +
          `🔷 *Name:* ${state.tokenName}\n` +
          `💎 *Symbol:* ${state.tokenSymbol}\n` +
          `📬 *Address:* ${shortenAddressWithLink(tokenAddress)}\n` +
          `🔢 *Decimals:* ${state.tokenDecimals}\n` +
          `🧊 *Frozen:* ${tokenData?.freeze_authority === null ? '🟢' : '🔴'}\n` +
          `🔒 *Mintable:* ${tokenData?.mint_authority === null ? '🟢' : '🔴'}\n` +
          `🪐 *Jup verified:* ${tokenData?.tags?.includes('verified') ? '🟢' : '🔴'}\n` +
          `📊 *24h Volume:* ${Math.floor(tokenData?.daily_volume || 0)} USD\n\n` +
          `💼 *Your Balance:* ${Number(BigInt(tokenBalance) / BigInt(10 ** state.tokenDecimals)).toFixed(2)} ${state.tokenSymbol}\n\n` +
          `🌐 [DEXSCREENER](https://dexscreener.com/solana/${tokenAddress}) • [GMGN](https://gmgn.ai/sol/token/${tokenAddress}) • [BIRDEYE](https://birdeye.so/token/${tokenAddress})\n\n` +
          `⚙️ *Select an action to proceed:* \n`,
        {
          parse_mode: 'Markdown',
          link_preview_options: {
            is_disabled: true,
          },
          ...Markup.inlineKeyboard([
            [Markup.button.callback(`🌊 Open LP Position`, `token_open_position_${tokenAddress}`)],
            [Markup.button.callback(`↩️ Back`, `action_back`)],
          ]),
        }
      );
    } catch (error) {
      console.error('Error handling open LP position:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  bot.action('action_buy_sell', async (ctx: Context) => {
    try {
      const userStateData = await getLPUserState(ctx);
      if (!userStateData) return;

      const { state, userId } = userStateData;

      // Show loading animation message
      const loadingMessage = await ctx.reply('📡 *Hang Tight Fetching Token Details...*', {
        parse_mode: 'Markdown',
      });

      const tokenAddress = state.token;
      const tokenData = await fetchTokenJup(tokenAddress);
      state.tokenSymbol = tokenData?.symbol || tokenAddress.slice(0, 4);
      state.tokenName = tokenData?.name || `Token ${tokenAddress.slice(0, 4)}`;
      state.tokenDecimals = tokenData?.decimals || 9;
      state.tokenPrice = tokenData?.price || 0;

      // Get user's token balance if possible
      let tokenBalance = '0';
      let user;
      try {
        user = await getOrCreateUser(ctx);
        const { amount } = await fetchTokenBalanceKit(tokenAddress, user.wallet_address);
        if (amount) {
          tokenBalance = amount;
          state.tokenBalance = Number(tokenBalance);
        }
      } catch (balanceError) {
        console.error('Error fetching token balance:', balanceError);
      }
      const tradeSettings = await getTradeSettings(user.id);
      const defaultAmount = tradeSettings?.default_sol_amount || 1;

      await stateManager.setUserLPState(userId, state);

      await ctx.telegram.deleteMessage(ctx.chat!.id, loadingMessage.message_id).catch(() => {});

      // Show token details modal with buy/sell options
      await ctx.reply(
        `🪙 *Token Info*\n\n` +
          `🔷 *Name:* ${state.tokenName}\n` +
          `💎 *Symbol:* ${state.tokenSymbol}\n` +
          `📬 *Address:* ${shortenAddressWithLink(tokenAddress)}\n` +
          `🔢 *Decimals:* ${state.tokenDecimals}\n` +
          `🧊 *Frozen:* ${tokenData?.freeze_authority === null ? '🟢' : '🔴'}\n` +
          `🔒 *Mintable:* ${tokenData?.mint_authority === null ? '🟢' : '🔴'}\n` +
          `🪐 *Jup verified:* ${tokenData?.tags?.includes('verified') ? '🟢' : '🔴'}\n` +
          `📊 *24h Volume:* ${Math.floor(tokenData?.daily_volume || 0)} USD\n\n` +
          `💼 *Your Balance:* ${Number(BigInt(tokenBalance) / BigInt(10 ** state.tokenDecimals)).toFixed(2)} ${state.tokenSymbol}\n\n` +
          `🌐 [DEXSCREENER](https://dexscreener.com/solana/${tokenAddress}) • [GMGN](https://gmgn.ai/sol/token/${tokenAddress}) • [BIRDEYE](https://birdeye.so/token/${tokenAddress})\n\n` +
          `⚙️ *Select an action to proceed:*`,
        {
          parse_mode: 'Markdown',
          link_preview_options: {
            is_disabled: true,
          },
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback(`Buy ${defaultAmount} SOL`, `token_buy:${defaultAmount}`),
              Markup.button.callback(`Buy 5 SOL`, `token_buy:5`),
              Markup.button.callback(`X SOL`, `token_buy_custom_sol`),
            ],
            [
              Markup.button.callback(`Sell 50%`, `token_sell:50`),
              Markup.button.callback(`Sell 100%`, `token_sell:100`),
              Markup.button.callback(`Sell X%`, `token_sell_custom_sol`),
            ],
            [Markup.button.callback(`↩️ Back`, `action_back`)],
          ]),
        }
      );
    } catch (error) {
      console.error('Error handling buy/sell tokens:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  bot.action(/token_open_position_(.+)/, async (ctx: Context) => {
    try {
      const userStateData = await getLPUserState(ctx);
      if (!userStateData) return;

      const { userId, state } = userStateData;
      const tokenAddress = (ctx as any).match[1];

      // Make sure token address matches
      if (state.token !== tokenAddress) {
        state.token = tokenAddress;
        await stateManager.setUserLPState(userId, state);
      }

      await handlePoolSelection(ctx, userId);
      // await ctx.answerCbQuery(`Creating LP position for ${state.tokenSymbol || 'token'}`);
      // await ctx.reply('🔄 *Create LP Position: Step 2*\n\n' + 'Select the strategy type:', {
      //   parse_mode: 'Markdown',
      //   ...Markup.inlineKeyboard([
      //     [Markup.button.callback('Spot (Standard Distribution)', 'lp_strategy_spot')],
      //     [Markup.button.callback('Curve (Weighted Distribution)', 'lp_strategy_curve')],
      //     [Markup.button.callback('BidAsk (Support/Resistance)', 'lp_strategy_bid_ask')],
      //   ]),
      // });
    } catch (error) {
      console.error('Error opening LP position:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle strategy type selection
  bot.action(/lp_strategy_(.+)/, async (ctx: Context) => {
    try {
      const userStateData = await getLPUserState(ctx);
      if (!userStateData) return;

      const { userId, state } = userStateData;
      const strategyType = (ctx as any).match[1];

      switch (strategyType) {
        case 'spot':
          state.strategy = StrategyType.SPOT;
          await ctx.answerCbQuery('Selected Spot strategy');
          break;
        case 'curve':
          state.strategy = StrategyType.CURVE;
          await ctx.answerCbQuery('Selected Curve strategy');
          break;
        case 'bid_ask':
          state.strategy = StrategyType.BID_ASK;
          await ctx.answerCbQuery('Selected BidAsk strategy');
          break;
        default:
          await ctx.answerCbQuery('Invalid strategy type');
          return;
      }

      await stateManager.setUserLPState(userId, state);
      await handleAddLiquiditySubmission(ctx, userId);
    } catch (error) {
      console.error('Error handling strategy selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle spot LP selection
  bot.action('lp_type_spot', async (ctx: Context) => {
    try {
      // Get user state using our helper function
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { userId, state } = stateData;

      // Update state
      state.positionType = PositionType.BALANCED;

      // Save updated state
      await stateManager.setUserLPState(userId, state);

      await ctx.answerCbQuery('Selected spot LP position');
      await ctx.deleteMessage().catch(() => {});

      // Show SOL amount selection for spot position
      await ctx.reply(
        '💰 *Create LP Position: Step 3*\n\n' +
          `How much SOL would you like to add to your ${state.tokenSymbol}-SOL position?`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback('1 SOL', 'lp_sol_amount_1'),
              Markup.button.callback('5 SOL', 'lp_sol_amount_5'),
              Markup.button.callback('Custom SOL', 'lp_sol_amount_custom'),
            ],
            [Markup.button.callback('↩️ Back', 'lp_back_to_type')],
          ]),
        }
      );
    } catch (error) {
      console.error('Error handling spot LP selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle balanced LP selection - RENAME from 'lp_type_spot' to 'lp_type_balanced'
  bot.action('lp_type_balanced', async (ctx: Context) => {
    try {
      // Get user state using our helper function
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { userId, state } = stateData;

      // Update state
      state.positionType = PositionType.BALANCED;
      await stateManager.setUserLPState(userId, state);
      await ctx.answerCbQuery('Selected balanced LP position');
      await handleAddLiquiditySubmission(ctx, userId);
    } catch (error) {
      console.error('Error handling balanced LP selection:', error);
      await ctx.answerCbQuery('Errowr processing your request');
    }
  });

  // Handle one-sided LP selection
  bot.action('lp_type_one_sided', async (ctx: Context) => {
    try {
      // Get user state using our helper function
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { userId, state } = stateData;

      // Update state
      state.positionType = PositionType.ONE_SIDED;

      // Save updated state
      await stateManager.setUserLPState(userId, state);
      await ctx.answerCbQuery('Selected one-sided LP position');
      await handleAddLiquiditySubmission(ctx, userId);
    } catch (error) {
      console.error('Error handling one-sided LP selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle SOL side selection for one-sided LP
  bot.action('lp_side_sol', async (ctx: Context) => {
    try {
      // Get user state using our helper function
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { userId, state } = stateData;

      // Update state
      state.liquiditySide = LiquiditySide.SOL;

      // Save updated state
      await stateManager.setUserLPState(userId, state);

      await ctx.answerCbQuery('Selected SOL side');
      await handleAddLiquiditySubmission(ctx, userId);
    } catch (error) {
      console.error('Error handling SOL side selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle token side selection for one-sided LP
  bot.action('lp_side_token', async (ctx: Context) => {
    try {
      // Get user state using our helper function
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { userId, state } = stateData;

      // Update state
      state.liquiditySide = LiquiditySide.TOKEN;

      // Save updated state
      await stateManager.setUserLPState(userId, state);
      await handleAddLiquiditySubmission(ctx, userId);

      await ctx.answerCbQuery(`Selected ${state.tokenSymbol} side`);
    } catch (error) {
      console.error('Error handling token side selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle fixed SOL amount selections
  bot.action(/^lp_sol_amount_([\d.]+)$/, async (ctx: Context & { match: RegExpMatchArray }) => {
    try {
      const userId = ctx.from?.id;
      if (!userId || !(await stateManager.hasUserLPState(userId))) {
        await ctx.answerCbQuery('Session expired');
        return;
      }
  
      const match = ctx.match[1];
      const amount = parseFloat(match);
  
      if (isNaN(amount)) {
        await ctx.answerCbQuery('Invalid amount');
        return;
      }
  
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;
  
      const { state } = stateData;
  
      // Check if the same amount is already selected to prevent "message is not modified" error
      if (state.amountSol === amount) {
        await ctx.answerCbQuery(`${amount} SOL already selected`);
        return;
      }
  
      state.amountSol = amount;
  
      // Save updated state
      await stateManager.setUserLPState(userId, state);
  
      await ctx.answerCbQuery(`Selected ${amount} SOL`);
      await handleSolAmountSelection(ctx, userId, amount);
      await handleAddLiquiditySubmission(ctx, userId);
    } catch (error) {
      console.error('Error handling SOL selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });
  

  // Handle custom SOL amount selection
  bot.action('lp_sol_amount_custom', async (ctx: Context) => {
    try {
      const userId = ctx.from?.id;
      if (!userId || !(await stateManager.hasUserLPState(userId))) {
        await ctx.answerCbQuery('Session expired');
        return;
      }

      // Get state data using our helper function
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { state } = stateData;
      await ctx.deleteMessage().catch(() => {});
      const message =
        '💰 *Create LP Position: Custom SOL Amount*\n\n' +
        'Please enter the amount of SOL you want to use (e.g., 0.5, 2.5, 10):\n\n' +
        'Or use /cancel to abort.';
      await ctx.reply(message, {
        parse_mode: 'Markdown',
      });
      await ctx.answerCbQuery('Enter custom SOL amount');
      state.messageId = 0;
      state.waitingForCustomSol = true;
      await stateManager.setUserLPState(userId, state);
      await ctx.answerCbQuery('Enter custom SOL amount');
    } catch (error) {
      console.error('Error handling custom SOL selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Handle pool selection
  bot.action(/lp_pool_([^|]+)\|(\d+)/, async (ctx: Context) => {
    try {
      const userId = ctx.from?.id;
      if (!userId || !(await stateManager.hasUserLPState(userId))) {
        await ctx.answerCbQuery('Session expired');
        return;
      }

      const loadingMessage = await ctx.reply('🏊 *Loading Lp creation...*', {
        parse_mode: 'Markdown',
        link_preview_options: { is_disabled: true },
      });

      const match = (ctx as any).match;
      const poolId = match[1];
      const binStep = parseInt(match[2]) || 0;
      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { state } = stateData;
      if (poolId === 'custom') {
        state.waitingForCustomPool = true;

        // Save the updated state
        await stateManager.setUserLPState(userId, state);

        await ctx.answerCbQuery('Enter custom pool address');
        await ctx.deleteMessage().catch(() => {});

        // Prompt for custom pool address
        await ctx.reply(
          '🏊 *Enter Custom Pool Address*\n\n' +
            'Please enter the Meteora pool address you want to use:\n\n' +
            'Or use /cancel to abort.',
          { parse_mode: 'Markdown' }
        );
        return;
      }

      state.pairAddress = poolId;
      state.binStep = binStep;
      state.strategy = StrategyType.SPOT;
      state.positionType = PositionType.BALANCED;
      state.liquiditySide = LiquiditySide.SOL;
      state.amountSol = 0.0;
      state.messageId = loadingMessage.message_id;

      await ctx.answerCbQuery(`Selected pool ${poolId}`);
      await ctx.deleteMessage().catch(() => {});
      await stateManager.setUserLPState(userId, state);

      const lpMessageButtons = [];

      lpMessageButtons.push([Markup.button.callback('----Select Strategy----', 'noop')]);

      lpMessageButtons.push([
        Markup.button.callback('Spot', 'lp_strategy_spot'),
        Markup.button.callback('Curve', 'lp_strategy_curve'),
        Markup.button.callback('BidAsk', 'lp_strategy_bid_ask'),
      ]);

      lpMessageButtons.push([Markup.button.callback('----Select Position Type----', 'noop')]);

      lpMessageButtons.push([
        Markup.button.callback('Balanced', 'lp_position_type_balanced'),
        Markup.button.callback('One-Sided', 'lp_position_type_one_sided'),
      ]);

      lpMessageButtons.push([Markup.button.callback('----Select Liquidity Side----', 'noop')]);

      lpMessageButtons.push([
        Markup.button.callback('SOL', 'lp_liquidity_side_sol'),
        Markup.button.callback(`${state.tokenSymbol}`, 'lp_liquidity_side_token'),
      ]);

      lpMessageButtons.push([Markup.button.callback('----Select Amount----', 'noop')]);

      lpMessageButtons.push([
        Markup.button.callback('1 SOL', 'lp_sol_amount_1'),
        Markup.button.callback('5 SOL', 'lp_sol_amount_5'),
        Markup.button.callback('X SOL', 'lp_sol_amount_custom'),
      ]);

      lpMessageButtons.push([Markup.button.callback('🌊 Open LP Position', 'handle_lp_confirm')]);


      const lpMessageText = `🏊 *Selected Meteora Pool:* ${shortenAddressWithLink(state.pairAddress)}\n\n`;

      await ctx.telegram.editMessageText(ctx.chat.id, state.messageId, undefined, lpMessageText, {
        parse_mode: 'Markdown',
        link_preview_options: { is_disabled: true },
        ...Markup.inlineKeyboard(lpMessageButtons),
      });

      await handleAddLiquiditySubmission(ctx, userId);

      // await showLpConfirmation(ctx, state);
    } catch (error) {
      console.error('Error handling pool selection:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Confirm LP position creation
  bot.action('lp_create', async (ctx: Context) => {
    try {
      const userId = ctx.from?.id;
      if (!userId || !(await stateManager.hasUserLPState(userId))) {
        await ctx.answerCbQuery('Session expired');
        return;
      }

      const stateData = await getLPStateData(ctx);
      if (!stateData) return;

      const { state } = stateData;

      // Validate the pool address
      if (!state.pairAddress || state.pairAddress.length < 30) {
        console.error('Missing or invalid pool address:', state.pairAddress);
        await ctx.answerCbQuery('Pool address is missing. Please go back and select a pool first.');
        return;
      }

      // Validate pool address format
      try {
        new PublicKey(state.pairAddress);
      } catch (error) {
        console.error('Invalid pool address format:', error);
        await ctx.answerCbQuery(
          'Invalid pool address format. Please go back and select a valid pool.'
        );
        return;
      }

      await ctx.answerCbQuery('Creating LP position...');
      await ctx.deleteMessage().catch(() => {});

      // Initial message to show user their request is being processed
      const statusMessage = await ctx.reply(
        `⚪ *Preparing to create LP position...*\n\n` +
          `Your request is being processed. Please wait.`,
        { parse_mode: 'Markdown' }
      );

      // Get transaction queue instance
      const txQueue = await TransactionQueue.getInstance();
      await txQueue.addToQueue(userId, 'LP_CREATE', {
        chatId: ctx.chat?.id,
        messageId: statusMessage.message_id,
        tokenAddress: state.token,
        tokenName: state.tokenName || 'Unknown',
        tokenSymbol: state.tokenSymbol || 'TKN',
        tokenDecimals: state.tokenDecimals || 9,
        solAmount: state.amountSol || 0,
        poolAddress: state.pairAddress || '',
        positionType: state.positionType || 'BALANCED',
        liquiditySide: state.liquiditySide,
        strategy: state.strategy || 'SPOT',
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
      console.error('Error confirming LP position:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  // Cancel LP position creation
  bot.action('lp_cancel', async (ctx: Context) => {
    try {
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.answerCbQuery('Session expired');
        return;
      }

      await ctx.answerCbQuery('Operation cancelled');
      await ctx.deleteMessage().catch(() => {});

      // Clear user state
      clearLPCreationState(userId);

      await ctx.reply('🟢 LP position creation cancelled.');
    } catch (error) {
      console.error('Error canceling LP position:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });


  // Handle text input for custom SOL amount
  bot.on('text', async (ctx: Context) => {
    const userId = ctx.from?.id;
    if (!userId || !(await stateManager.hasUserLPState(userId))) {
      return;
    }

    const { state } = await getLPStateData(ctx);

    // Check if message exists and has text property
    if (!ctx.message || !('text' in ctx.message)) {
      return;
    }

    const text = ctx.message.text.trim();

    // Handle different waiting states
    if (state.waitingForCustomSol) {
      state.waitingForCustomSol = false;
      await stateManager.setUserLPState(userId, state);

      // Try to parse the SOL amount
      try {
        const solAmount = parseFloat(text);

        // Accept very small amounts as low as 0.01 SOL
        if (isNaN(solAmount) || solAmount < 0.01) {
          await ctx.reply(
            '⚠️ Please enter a valid SOL amount (minimum 0.01 SOL). Try again or use /cancel to abort.'
          );
          state.waitingForCustomSol = true;
          await stateManager.setUserLPState(userId, state);
          return true;
        }

        state.amountSol = solAmount;
        await stateManager.setUserLPState(userId, state);
        await ctx.deleteMessage().catch(() => {});
        await handleSolAmountSelection(ctx, userId, solAmount);
        return true;
      } catch (error) {
        console.error('Error parsing custom SOL amount:', error);
        await ctx.reply(
          '⚠️ Invalid SOL amount. Please enter a number like 0.01, 0.5, etc. Try again or use /cancel to abort.'
        );
        state.waitingForCustomSol = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }
    }
    // Handle custom pool address input
    else if (state.waitingForCustomPool) {
      state.waitingForCustomPool = false;
      await stateManager.setUserLPState(userId, state);

      // Basic validation for Solana address
      if (text.length < 32 || text.length > 44) {
        await ctx.reply(
          "⚠️ That doesn't look like a valid Solana address. Please enter a valid pool address or use /cancel to abort."
        );
        state.waitingForCustomPool = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }

      // Additional validation - check if it's a valid public key format
      try {
        new PublicKey(text);
      } catch (error) {
        console.error('Invalid Solana public key format:', error);
        await ctx.reply(
          "⚠️ That's not a valid Solana public key format. Please enter a valid pool address or use /cancel to abort."
        );
        state.waitingForCustomPool = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }

      // Show loading animation
      const loadingAnimation = new LoadingAnimation(ctx, 'Validating pool address...');
      await loadingAnimation.start();

      try {
        // In a real implementation, we would validate the pool address
        // For now, just simulate a delay
        await new Promise(resolve => setTimeout(resolve, 1500));

        // Store the pool address
        state.pairAddress = text;
        await stateManager.setUserLPState(userId, state);

        await loadingAnimation.stop();

        // Show confirmation screen
        await showLpConfirmation(ctx, state);
        return true;
      } catch (error) {
        console.error('Error validating pool address:', error);
        await loadingAnimation.stop(
          '🔴 Error validating pool address. Please try again or use /cancel to abort.'
        );
        state.waitingForCustomPool = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }
    }
    // Handle custom buy amount input
    else if (state.waitingForCustomBuyAmount) {
      state.waitingForCustomBuyAmount = false;
      await stateManager.setUserLPState(userId, state);

      try {
        // Parse the SOL amount
        const solAmount = parseFloat(text);

        // Accept very small amounts as low as 0.01 SOL
        if (isNaN(solAmount) || solAmount < 0.01) {
          await ctx.reply(
            '⚠️ Please enter a valid SOL amount (minimum 0.01 SOL). Try again or use /cancel to abort.'
          );
          state.waitingForCustomBuyAmount = true;
          await stateManager.setUserLPState(userId, state);
          return true;
        }

        // Execute the buy with the custom amount
        await handleTokenBuy(ctx, solAmount);
        return true;
      } catch (error) {
        console.error('Error handling custom buy amount:', error);
        await ctx.reply(
          '⚠️ Invalid SOL amount. Please enter a number like 0.01, 0.5, etc. Try again or use /cancel to abort.'
        );
        state.waitingForCustomBuyAmount = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }
    }
    // Handle custom sell amount input
    else if (state.waitingForCustomSellAmount) {
      state.waitingForCustomSellAmount = false;
      await stateManager.setUserLPState(userId, state);

      try {
        // Parse the percentage
        const percentage = parseFloat(text);

        // Allow percentages as small as 0.1%
        if (isNaN(percentage) || percentage < 0.1 || percentage > 100) {
          await ctx.reply(
            '⚠️ Please enter a valid percentage between 0.1 and 100. Try again or use /cancel to abort.'
          );
          state.waitingForCustomSellAmount = true;
          await stateManager.setUserLPState(userId, state);
          return true;
        }

        // Execute the sell with the custom percentage
        await handleTokenSell(ctx, percentage);
        return true;
      } catch (error) {
        console.error('Error handling custom sell amount:', error);
        await ctx.reply(
          '⚠️ Invalid percentage. Please enter a number between 0.1 and 100 (e.g., 0.5, 10, 50). Try again or use /cancel to abort.'
        );
        state.waitingForCustomSellAmount = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }
    }
  });

  bot.action(/^token_buy:(\d+(\.\d+)?|\.\d+)$/, async (ctx: Context) => {
    const match = (ctx as any).match as RegExpExecArray;
    const amount = parseFloat(match[1]);
    await handleTokenBuy(ctx, amount);
  });


  // Handle buy token with custom SOL amount
  bot.action(/token_buy_custom_(.+)/, async (ctx: Context) => {
    try {
      const userStateData = await getLPUserState(ctx);
      if (!userStateData) return;

      const { userId, state } = userStateData;

      // Set waiting for custom amount
      state.waitingForCustomBuyAmount = true;
      await stateManager.setUserLPState(userId, state);

      await ctx.answerCbQuery('Enter amount of SOL to use');
      await ctx.deleteMessage().catch(() => {});

      // Prompt for custom amount
      await ctx.reply(
        `💰 *Buy ${state.tokenSymbol}*\n\n` +
          'Please enter the amount of SOL you want to swap:\n\n' +
          'For example: 0.5, 2, 10\n\n' +
          'Or use /cancel to abort.',
        { parse_mode: 'Markdown' }
      );
    } catch (error) {
      console.error('Error setting up custom buy:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  bot.action(/^token_sell:(\d+)$/, async (ctx: Context) => {
    const match = (ctx as any).match as RegExpExecArray;
    const percentage = Number(match[1]);
    await handleTokenSell(ctx, percentage);
  });

  // Handle sell token with custom amount
  bot.action(/token_sell_custom_(.+)/, async (ctx: Context) => {
    try {
      const userStateData = await getLPUserState(ctx);
      if (!userStateData) return;

      const { userId, state } = userStateData;

      // Set waiting for custom amount
      state.waitingForCustomSellAmount = true;
      await stateManager.setUserLPState(userId, state);

      await ctx.answerCbQuery('Enter percentage or amount to sell');
      await ctx.deleteMessage().catch(() => {});

      // Prompt for custom amount
      await ctx.reply(
        `💰 *Sell ${state.tokenSymbol}*\n\n` +
          'Please enter the percentage of your tokens to sell (1-100):\n\n' +
          'For example: 25, 75, 100\n\n' +
          'Or use /cancel to abort.',
        { parse_mode: 'Markdown' }
      );
    } catch (error) {
      console.error('Error setting up custom sell:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  bot.action('handle_lp_confirm', async (ctx: Context) => {
    const userStateData = await getLPUserState(ctx);
    if (!userStateData) return;

    const { state } = userStateData;
    await showLpConfirmation(ctx, state);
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
}

/**
 * Show LP confirmation screen
 * @param ctx Telegram context
 * @param state User's LP creation state
 */
async function showLpConfirmation(ctx: Context, state: LPCreationState): Promise<void> {
  try {
    try {
      new PublicKey(state.pairAddress);
    } catch (error) {
      console.error('Invalid pool address format:', error);
      await ctx.reply('🔴 Error: Invalid pool address format. Please select a valid pool.');
      return;
    }
    let strategyText = '';

    // Get human-friendly strategy text
    switch (state.strategy) {
      case StrategyType.SPOT:
        strategyText = 'Spot (Standard Distribution)';
        break;
      case StrategyType.CURVE:
        strategyText = 'Curve (Weighted Distribution)';
        break;
      case StrategyType.BID_ASK:
        strategyText = 'BidAsk (Support/Resistance)';
        break;
      default:
        strategyText = 'Spot (Standard Distribution)';
    }

    const dexscreenerLink = `https://dexscreener.com/solana/${state.token}`;
    const gmgnLink = `https://gmgn.ai/sol/token/${state.token}`;
    const birdeyeLink = `https://birdeye.so/token/${state.token}`;

    // Show confirmation
    await ctx.reply(
      '🟢 *Confirm LP Position*\n\n' +
        `You're about to open a *${state.positionType === PositionType.BALANCED ? 'balanced' : 'one-sided'}* LP position using *${state.amountSol} SOL*\n\n` +
        `🔹 *Token:* ${state.tokenName} (${state.tokenSymbol})\n` +
        `📈 *Strategy:* ${strategyText}\n` +
        `📊 *Position Type:* ${state.positionType === PositionType.BALANCED ? 'Balanced' : 'One-sided'}\n` +
        `📐 *Bin Step:* ${state.binStep == 0 ? 'N/A' : state.binStep}\n` + // Add bin step if available
        `🏊 *Pool Address:* [${state.pairAddress.slice(0, 4)}…${state.pairAddress.slice(-4)}](https://solscan.io/address/${state.pairAddress})\n\n` +
        `🌐 [DEXSCREENER](${dexscreenerLink}) • [GMGN](${gmgnLink}) • [BIRDEYE](${birdeyeLink})\n\n` +
        '*Would you like to proceed?*',
      {
        parse_mode: 'Markdown',
        link_preview_options: {
          is_disabled: true,
        },
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback('🟢 Confirm', 'lp_create'),
            Markup.button.callback('🔴 Cancel', 'lp_cancel'),
          ],
        ]),
      }
    );
  } catch (error) {
    console.error('Error showing LP confirmation:', error);
    await ctx.reply('🔴 Error showing confirmation. Please try again or use /cancel to abort.');
  }
}

/**
 * Format a currency number with B/M/K suffixes
 * @param value The number to format
 * @returns Formatted currency string
 */
function formatCurrency(value: number): string {
  if (value >= 1_000_000_000) {
    return '$' + (value / 1_000_000_000).toFixed(2) + 'B';
  } else if (value >= 1_000_000) {
    return '$' + (value / 1_000_000).toFixed(2) + 'M';
  } else if (value >= 1_000) {
    return '$' + (value / 1_000).toFixed(2) + 'K';
  } else {
    return '$' + value.toFixed(2);
  }
}

/**
 * Handle token buy operation with Jupiter swap
 * @param ctx Telegram context
 * @param solAmount Amount of SOL to use for buying
 */
async function handleTokenBuy(ctx: Context, solAmount: number): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId || !(await stateManager.hasUserLPState(userId))) {
      // Check if this is a callback query context before calling answerCbQuery
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return;
    }

    // Get state data
    const stateData = await getLPStateData(ctx);
    if (!stateData) return;

    const { state } = stateData;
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

/**
 * Handle token sell operation with Jupiter swap
 * @param ctx Telegram context
 * @param percentToSell Percentage of tokens to sell (0-100)
 */
async function handleTokenSell(ctx: Context, percentToSell: number): Promise<void> {
  try {
    const userId = ctx.from?.id;
    if (!userId || !(await stateManager.hasUserLPState(userId))) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else {
        await ctx.reply('🔴 Session expired. Please start again.');
      }
      return;
    }

    const stateData = await getLPStateData(ctx);
    if (!stateData) return;

    const { state } = stateData;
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
 * Check if a user is waiting for custom amount input in any form
 * @param userId Telegram user ID
 * @returns True if user is waiting for custom input
 */
export async function isWaitingForCustomInput(userId: number): Promise<boolean> {
  const state = await stateManager.getUserLPState<LPCreationState>(userId);
  if (!state) return false;

  return !!(
    state.waitingForCustomSol ||
    state.waitingForCustomPool ||
    state.waitingForCustomBuyAmount ||
    state.waitingForCustomSellAmount
  );
}

/**
 * Directly process input from user for any waiting state
 * @param ctx Telegram context
 * @param text Text input from user
 * @returns True if input was processed, false otherwise
 */
export async function processCustomInputIfWaiting(ctx: Context, text: string): Promise<boolean> {
  const userId = ctx.from?.id;
  if (!userId) {
    return false;
  }

  // Check if user exists in Redis
  if (!(await stateManager.hasUserLPState(userId))) {
    return false;
  }

  const state = await stateManager.getUserLPState<LPCreationState>(userId);
  if (!state) {
    return false;
  }

  // Handle different waiting states
  if (state.waitingForCustomSol) {
    state.waitingForCustomSol = false;
    await stateManager.setUserLPState(userId, state);

    // Try to parse the SOL amount
    try {
      const solAmount = parseFloat(text);

      // Accept very small amounts as low as 0.01 SOL (more reasonable minimum)
      if (isNaN(solAmount) || solAmount < 0.01) {
        await ctx.reply(
          '⚠️ Please enter a valid SOL amount (minimum 0.01 SOL). Try again or use /cancel to abort.'
        );
        state.waitingForCustomSol = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }

      state.amountSol = solAmount;
      await stateManager.setUserLPState(userId, state);

      // Proceed with the SOL amount selection
      await handleSolAmountSelection(ctx, userId, solAmount);
      return true;
    } catch (error) {
      console.error('Error parsing custom SOL amount:', error);
      await ctx.reply(
        '⚠️ Invalid SOL amount. Please enter a number like 0.01, 0.5, etc. Try again or use /cancel to abort.'
      );
      state.waitingForCustomSol = true;
      await stateManager.setUserLPState(userId, state);
      return true;
    }
  }

  // Handle custom pool address input
  else if (state.waitingForCustomPool) {
    state.waitingForCustomPool = false;
    await stateManager.setUserLPState(userId, state);

    // Basic validation for Solana address
    if (text.length < 32 || text.length > 44) {
      await ctx.reply(
        "⚠️ That doesn't look like a valid Solana address. Please enter a valid pool address or use /cancel to abort."
      );
      state.waitingForCustomPool = true;
      await stateManager.setUserLPState(userId, state);
      return true;
    }

    // Additional validation - check if it's a valid public key format
    try {
      new PublicKey(text);
    } catch (error) {
      console.error('Invalid Solana public key format:', error);
      await ctx.reply(
        "⚠️ That's not a valid Solana public key format. Please enter a valid pool address or use /cancel to abort."
      );
      state.waitingForCustomPool = true;
      await stateManager.setUserLPState(userId, state);
      return true;
    }

    // Show loading animation
    const loadingAnimation = new LoadingAnimation(ctx, 'Validating pool address...');
    await loadingAnimation.start();

    try {
      // In a real implementation, we would validate the pool address
      // For now, just simulate a delay
      await new Promise(resolve => setTimeout(resolve, 1500));

      // Store the pool address
      state.pairAddress = text;
      await stateManager.setUserLPState(userId, state);

      await loadingAnimation.stop();

      // Show confirmation screen
      await showLpConfirmation(ctx, state);
      return true;
    } catch (error) {
      console.error('Error validating pool address:', error);
      await loadingAnimation.stop(
        '🔴 Error validating pool address. Please try again or use /cancel to abort.'
      );
      state.waitingForCustomPool = true;
      await stateManager.setUserLPState(userId, state);
      return true;
    }
  }

  // Handle custom buy amount input
  else if (state.waitingForCustomBuyAmount) {
    state.waitingForCustomBuyAmount = false;
    await stateManager.setUserLPState(userId, state);

    try {
      // Parse the SOL amount
      const solAmount = parseFloat(text);

      // Accept very small amounts as low as 0.01 SOL
      if (isNaN(solAmount) || solAmount < 0.01) {
        await ctx.reply(
          '⚠️ Please enter a valid SOL amount (minimum 0.01 SOL). Try again or use /cancel to abort.'
        );
        state.waitingForCustomBuyAmount = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }

      // Execute the buy with the custom amount
      await handleTokenBuy(ctx, solAmount);
      return true;
    } catch (error) {
      console.error('Error handling custom buy amount:', error);
      await ctx.reply(
        '⚠️ Invalid SOL amount. Please enter a number like 0.01, 0.5, etc. Try again or use /cancel to abort.'
      );
      state.waitingForCustomBuyAmount = true;
      await stateManager.setUserLPState(userId, state);
      return true;
    }
  }

  // Handle custom sell amount input
  else if (state.waitingForCustomSellAmount) {
    state.waitingForCustomSellAmount = false;
    await stateManager.setUserLPState(userId, state);

    try {
      // Parse the percentage
      const percentage = parseFloat(text);

      // Allow percentages as small as 0.1%
      if (isNaN(percentage) || percentage < 0.1 || percentage > 100) {
        await ctx.reply(
          '⚠️ Please enter a valid percentage between 0.1 and 100. Try again or use /cancel to abort.'
        );
        state.waitingForCustomSellAmount = true;
        await stateManager.setUserLPState(userId, state);
        return true;
      }

      // Execute the sell with the custom percentage
      await handleTokenSell(ctx, percentage);
      return true;
    } catch (error) {
      console.error('Error handling custom sell amount:', error);
      await ctx.reply(
        '⚠️ Invalid percentage. Please enter a number between 0.1 and 100 (e.g., 0.5, 10, 50). Try again or use /cancel to abort.'
      );
      state.waitingForCustomSellAmount = true;
      await stateManager.setUserLPState(userId, state);
      return true;
    }
  }

  return false;
}

/**
 * Helper function to get LP user state with validation
 * @param ctx Telegram context
 * @param requiredProps Optional list of properties to validate
 * @returns Object with userId and state if valid, null otherwise
 */
async function getLPUserState(
  ctx: Context,
  requiredProps: Array<keyof LPCreationState> = ['token']
): Promise<{ userId: number; state: LPCreationState } | null> {
  try {
    const userId = ctx.from?.id;
    if (!userId) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('User not identified');
      } else {
        await ctx.reply('🔴 Error: Could not identify user.');
      }
      return null;
    }

    // Check if LP state exists
    if (!(await stateManager.hasLPState(userId))) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session expired');
      } else {
        await ctx.reply('🔴 Session expired. Please start again with /lp_create.');
      }
      return null;
    }

    // Get the state
    const state = await stateManager.getLPState<LPCreationState>(userId);
    if (!state) {
      if ('callback_query' in ctx.update) {
        await ctx.answerCbQuery('Session data not found');
      } else {
        await ctx.reply('🔴 Session expired. Please start again with /lp_create.');
      }
      return null;
    }

    // Validate required props if specified
    for (const prop of requiredProps) {
      if (!(prop in state)) {
        if ('callback_query' in ctx.update) {
          await ctx.answerCbQuery('Invalid session state');
        } else {
          await ctx.reply('🔴 Invalid session state. Please start again with /lp_create.');
        }
        return null;
      }
    }

    return { userId, state };
  } catch (error) {
    console.error('Error getting LP user state:', error);
    if ('callback_query' in ctx.update) {
      await ctx.answerCbQuery('Error processing your request');
    } else {
      await ctx.reply('🔴 An error occurred. Please try again.');
    }
    return null;
  }
}
