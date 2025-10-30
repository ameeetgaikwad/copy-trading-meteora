import { Context, Markup } from 'telegraf';
import { PublicKey } from '@solana/web3.js';
import { swapWithJupiter } from './swapWithJupiter';
import { getHeliusConnection } from '../solana/connection';
import { getOrCreateUser } from '../services/userService';
import { createPositionAndAddLiquidity, AddLiquidityParams } from './addMeteoraPair';
import { StrategyType } from '@meteora-ag/dlmm';
import { getTokenReceivedForMint } from '../utils/tokenUtils/getTokenBalanceJupSwap';
import { fetchSolanaBalanceKit } from '../utils/tokenUtils/tokenDetails';

// Types for better type safety
interface LpPositionParams {
  tokenAddress: string;
  tokenName: string;
  tokenSymbol: string;
  tokenDecimals: number;
  solAmount: number;
  poolAddress: string;
  strategy: string;
  isSolSide?: boolean;
}

interface SwapResult {
  success: boolean;
  transactionSignature?: string;
  outputAmount?: string;
  error?: string;
}

interface ValidationResult {
  isValid: boolean;
  errorMessage?: string;
}

/**
 * Create a balanced spot LP position
 */
export async function createBalancedLpPosition(
  ctx: Context,
  messageId: number,
  params: LpPositionParams
): Promise<boolean> {
  try {
    // Validate inputs
    const validation = await validateInputs(params);
    if (!validation.isValid) {
      await ctx.reply(validation.errorMessage!);
      return false;
    }

    // Initialize resources
    const resources = await initializeResources(ctx, messageId, params.solAmount);
    if (!resources) {
      return false;
    }

    // Execute balanced LP creation
    return await executeBalancedLpCreation(ctx, messageId, params, resources);
  } catch (error) {
    console.error('Error creating balanced LP position:', error);
    await ctx.reply('🔴 Error creating LP position. Please try again later.');
    return false;
  }
}

/**
 * Create a one-sided LP position
 */
export async function createOneSidedLpPosition(
  ctx: Context,
  messageId: number,
  params: LpPositionParams
): Promise<boolean> {
  try {
    // Validate inputs
    const validation = await validateInputs(params);
    if (!validation.isValid) {
      await ctx.reply(validation.errorMessage!);
      return false;
    }

    // Initialize resources
    const resources = await initializeResources(ctx, messageId, params.solAmount);
    if (!resources) {
      return false;
    }

    // Execute one-sided LP creation
    return await executeOneSidedLpCreation(ctx, messageId, params, resources);
  } catch (error) {
    console.error('Error creating one-sided LP position:', error);
    await ctx.reply('🔴 Error creating LP position. Please try again later.');
    return false;
  }
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Validate input parameters
 */
async function validateInputs(params: LpPositionParams): Promise<ValidationResult> {
  // Validate pool address length
  if (!params.poolAddress || params.poolAddress.length < 30) {
    return {
      isValid: false,
      errorMessage: '🔴 Error: Invalid pool address. Please select a valid pool.'
    };
  }

  // Validate pool address format
  try {
    new PublicKey(params.poolAddress);
    return { isValid: true };
  } catch (error) {
    console.error('Invalid pool address format:', error);
    return {
      isValid: false,
      errorMessage: '🔴 Error: Invalid pool address format. Please select a valid pool.'
    };
  }
}

/**
 * Initialize resources (user, wallet, connection)
 */
async function initializeResources(ctx: Context, messageId: number, solAmount: number) {
  // Update status
  await updateStatus(ctx, messageId, '⚪ Initializing...');

  // Get user and wallet
  const user = await getOrCreateUser(ctx);
  const userWallet = user.wallet_address;

  if (!userWallet) {
    await updateStatus(ctx, messageId, '🔴 *Could not access your wallet. Please try again later.*');
    return null;
  }

  // Check SOL balance
  const { balance: solanaBalance } = await fetchSolanaBalanceKit(userWallet.toString());
  if (!solanaBalance || solanaBalance < 0.01 || solanaBalance < solAmount) {
    await updateStatus(ctx, messageId, '🔴 *You don\'t have enough SOL.*');
    return null;
  }

  const connection = getHeliusConnection();

  return {
    user,
    userWallet,
    connection,
    solanaBalance
  };
}

/**
 * Execute balanced LP creation
 */
async function executeBalancedLpCreation(
  ctx: Context,
  messageId: number,
  params: LpPositionParams,
  resources: any
): Promise<boolean> {
  const { user, userWallet, connection } = resources;
  const solToSwapAmount = params.solAmount / 2;

  // Step 1: Execute swap
  await updateStatus(ctx, messageId, `⚪ *Preparing to swap ${solToSwapAmount} SOL for ${params.tokenSymbol}...*`);
  
  const swapResult = await executeTokenSwap(userWallet, params.tokenAddress, solToSwapAmount);
  if (!swapResult.success) {
    await updateStatus(ctx, messageId, `🔴 *Swap failed: ${swapResult.error}*`);
    return false;
  }

  // Step 2: Get actual token amount
  const actualTokenAmount = await getActualTokenAmount(
    connection,
    swapResult.transactionSignature!,
    userWallet,
    params.tokenAddress
  );

  await updateStatus(ctx, messageId, `🟢 *Swap successful! Received ${actualTokenAmount.toFixed(6)} ${params.tokenSymbol}.*`);

  // Step 3: Add liquidity
  const addLiquidityParams = createAddLiquidityParams(
    params,
    user,
    userWallet,
    actualTokenAmount,
    solToSwapAmount
  );

  const broadcastCallback = createBroadcastCallback(ctx, messageId, params, 'balanced');
  const txSignature = await executeAddLiquidity(connection, addLiquidityParams, broadcastCallback);

  if (!txSignature) {
    await updateStatus(ctx, messageId, '🔴 *Transaction Failed*\n\nFailed to create LP position. Please try again later.');
    return false;
  }

  // Success message
  await sendSuccessMessage(ctx, messageId, params, txSignature, {
    type: 'balanced',
    solAmount: solToSwapAmount,
    tokenAmount: actualTokenAmount
  });

  return true;
}

/**
 * Execute one-sided LP creation
 */
async function executeOneSidedLpCreation(
  ctx: Context,
  messageId: number,
  params: LpPositionParams,
  resources: any
): Promise<boolean> {
  await updateStatus(ctx, messageId, '⚪ Creating one-sided LP position...');

  // Handle token-side position (requires swap)
  if (!params.isSolSide) {
    return await createTokenSidePosition(ctx, messageId, params, resources);
  }

  // Handle SOL-side position (no swap needed)
  return await createSolSidePosition(ctx, messageId, params, resources);
}

/**
 * Create token-side one-sided position
 */
async function createTokenSidePosition(
  ctx: Context,
  messageId: number,
  params: LpPositionParams,
  resources: any
): Promise<boolean> {
  const { user, userWallet, connection } = resources;

  // Execute swap
  await updateStatus(ctx, messageId, `⚪ *Preparing to swap ${params.solAmount} SOL for ${params.tokenSymbol}...*`);
  
  const swapResult = await executeTokenSwap(userWallet, params.tokenAddress, params.solAmount);
  if (!swapResult.success) {
    await updateStatus(ctx, messageId, `🔴 *Swap failed: ${swapResult.error}*`);
    return false;
  }

  // Get actual token amount
  const actualTokenAmount = parseInt(swapResult.outputAmount!) / Math.pow(10, params.tokenDecimals);
  await updateStatus(ctx, messageId, `🟢 *Swap successful! Received ${actualTokenAmount.toFixed(6)} ${params.tokenSymbol}.*`);

  // Add liquidity
  await updateStatus(ctx, messageId, `⚪ *Adding one-sided liquidity (${params.tokenSymbol} side) to Meteora pool...*`);
  
  const addLiquidityParams = createAddLiquidityParams(
    params,
    user,
    userWallet,
    actualTokenAmount,
    0
  );

  const broadcastCallback = createBroadcastCallback(ctx, messageId, params, 'one-sided-token');
  const txSignature = await executeAddLiquidity(connection, addLiquidityParams, broadcastCallback);

  if (!txSignature) {
    await updateStatus(ctx, messageId, '🔴 *Transaction Failed*\n\nFailed to create LP position. Please try again later.');
    return false;
  }

  // Success message
  await sendSuccessMessage(ctx, messageId, params, txSignature, {
    type: 'one-sided-token',
    tokenAmount: actualTokenAmount
  });

  return true;
}

/**
 * Create SOL-side one-sided position
 */
async function createSolSidePosition(
  ctx: Context,
  messageId: number,
  params: LpPositionParams,
  resources: any
): Promise<boolean> {
  const { user, userWallet, connection } = resources;

  // Add liquidity (no swap needed)
  const addLiquidityParams = createAddLiquidityParams(
    params,
    user,
    userWallet,
    0,
    params.solAmount
  );

  const broadcastCallback = createBroadcastCallback(ctx, messageId, params, 'one-sided-sol');
  const txSignature = await executeAddLiquidity(connection, addLiquidityParams, broadcastCallback);

  if (!txSignature) {
    await updateStatus(ctx, messageId, '🔴 *Transaction Failed*\n\nFailed to create LP position. Please try again later.');
    return false;
  }

  // Success message
  await sendSuccessMessage(ctx, messageId, params, txSignature, {
    type: 'one-sided-sol',
    solAmount: params.solAmount
  });

  return true;
}

/**
 * Execute token swap
 */
async function executeTokenSwap(
  userWallet: string,
  tokenAddress: string,
  solAmount: number
): Promise<SwapResult> {
  const solMint = 'So11111111111111111111111111111111111111112';
  const solToSwapLamports = solAmount * 1e9;

  try {
    return await swapWithJupiter({
      inputToken: solMint,
      outputToken: tokenAddress,
      amount: solToSwapLamports,
      slippageBps: 500,
      wallet: new PublicKey(userWallet),
    });
  } catch (error) {
    console.error('Error executing swap:', error);
    return {
      success: false,
      error: 'Swap execution failed'
    };
  }
}

/**
 * Get actual token amount from swap transaction
 */
async function getActualTokenAmount(
  connection: any,
  txSignature: string,
  userWallet: string,
  tokenAddress: string
): Promise<number> {
  const rawOutputAmount = await getTokenReceivedForMint(
    connection,
    txSignature,
    new PublicKey(userWallet),
    tokenAddress
  );
  return Number(rawOutputAmount);
}

/**
 * Create add liquidity parameters
 */
function createAddLiquidityParams(
  params: LpPositionParams,
  user: any,
  userWallet: string,
  tokenAmount: number,
  solAmount: number
): AddLiquidityParams {
  const strategyTypeNumber = getStrategyTypeNumber(params.strategy);

  return {
    pairAddress: params.poolAddress,
    userWallet: new PublicKey(userWallet),
    amountX: tokenAmount,
    amountY: solAmount,
    tokenXDecimals: params.tokenDecimals,
    tokenYDecimals: 9,
    tokenXSymbol: params.tokenSymbol,
    tokenYSymbol: 'SOL',
    strategyType: strategyTypeNumber,
    skipConfirmation: false,
    userId: user.id,
    traderId: undefined,
    lpType: 'manual',
  };
}

/**
 * Get strategy type number for Meteora SDK
 */
function getStrategyTypeNumber(strategy: string): number {
  switch (strategy) {
    case 'spot':
      return StrategyType.Spot;
    case 'curve':
      return StrategyType.Curve;
    case 'bid_ask':
      return StrategyType.BidAsk;
    default:
      return StrategyType.Spot;
  }
}

/**
 * Create broadcast callback for transaction updates
 */
function createBroadcastCallback(
  ctx: Context,
  messageId: number,
  params: LpPositionParams,
  type: string
) {
  return async (signature: string) => {
    try {
      const typeText = type.includes('balanced') ? 'balanced' : 
                      type.includes('sol') ? 'one-sided SOL' : 
                      `one-sided ${params.tokenSymbol}`;

      await ctx.telegram.editMessageText(
        ctx.chat!.id,
        messageId,
        undefined,
        `🟡 *Transaction Broadcasted*\n\n` +
          `Creating a ${typeText} LP position\n\n` +
          `Transaction: \`${signature}\`\n\n` +
          `Waiting for confirmation...`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.url('🔍 View on SolScan', `https://solscan.io/tx/${signature}`)],
          ]),
        }
      );
    } catch (error) {
      console.error('Error updating broadcast status:', error);
    }
  };
}

/**
 * Execute add liquidity with broadcast callback
 */
async function executeAddLiquidity(
  connection: any,
  addLiquidityParams: AddLiquidityParams,
  broadcastCallback: (signature: string) => Promise<void>
): Promise<string | null> {
  const paramsWithCallback = {
    ...addLiquidityParams,
    broadcastCallback,
  };

  try {
    return await createPositionAndAddLiquidity(connection, paramsWithCallback);
  } catch (error) {
    console.error('Error adding liquidity:', error);
    return null;
  }
}

/**
 * Update status message
 */
async function updateStatus(ctx: Context, messageId: number, message: string): Promise<void> {
  try {
    await ctx.telegram.editMessageText(
      ctx.chat!.id,
      messageId,
      undefined,
      message,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error updating status:', error);
  }
}

/**
 * Send success message
 */
async function sendSuccessMessage(
  ctx: Context,
  messageId: number,
  params: LpPositionParams,
  txSignature: string,
  details: any
): Promise<void> {
  let message = `🟢 *LP Position Created!*\n\n` +
    `*Pool:* ${params.poolAddress.slice(0, 8)}...${params.poolAddress.slice(-4)}\n` +
    `*Token:* ${params.tokenName} (${params.tokenSymbol})\n`;

  // Add type-specific details
  switch (details.type) {
    case 'balanced':
      message += `*Added:* ${details.solAmount} SOL + ${details.tokenAmount.toFixed(6)} ${params.tokenSymbol}\n`;
      break;
    case 'one-sided-token':
      message += `*Side:* Token-only\n*Added:* ${details.tokenAmount.toFixed(6)} ${params.tokenSymbol}\n`;
      break;
    case 'one-sided-sol':
      message += `*Side:* SOL-only\n*Added:* ${details.solAmount} SOL\n`;
      break;
  }

  message += `\n*Transaction:* \`${txSignature}\`\n\nUse /positions to view your positions.`;

  try {
    await ctx.telegram.editMessageText(
      ctx.chat!.id,
      messageId,
      undefined,
      message,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.url('🔍 View on SolScan', `https://solscan.io/tx/${txSignature}`)],
        ]),
      }
    );
  } catch (error) {
    console.error('Error sending success message:', error);
  }
}

export default {
  createBalancedLpPosition,
  createOneSidedLpPosition,
};
