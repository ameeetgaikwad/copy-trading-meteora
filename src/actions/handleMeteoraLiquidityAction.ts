/**
 * Meteora Liquidity Action Handler
 *
 * This file handles Meteora liquidity transactions detected from Helius webhooks,
 * checking user balances and DB settings before executing transactions.
 */

import { Connection, PublicKey } from '@solana/web3.js';
import { addLiquidityFromDecodedTx } from './addMeteoraPair';
import { removeLiquidityFromDecodedTx } from './removeMeteoraPair';
import { TransactionType } from '../webhooks/decodeTxMeteora';
import { Telegraf, Markup } from 'telegraf';
import { swapWithJupiter } from './swapWithJupiter';
import { getTokenReceivedForMint } from '../utils/tokenUtils/getTokenBalanceJupSwap';
import { fetchSolanaBalanceKit } from '../utils/tokenUtils/tokenDetails';

// Types for better type safety
interface TokenAmounts {
  tokenXinSol: number;
  tokenYinSol: number;
  success: boolean;
}

interface SwapResult {
  success: boolean;
  transactionSignature?: string;
}

interface NotificationParams {
  telegramId?: string;
  bot?: Telegraf;
  message: string;
}

/**
 * Main entry point for handling Meteora liquidity transactions
 */
export async function handleMeteoraLiquidityAction(
  connection: Connection,
  decodedTx: any,
  userId: string,
  userWallet: PublicKey,
  telegramId?: string,
  bot?: Telegraf
): Promise<string | null> {
  try {
    if (!decodedTx?.type) {
      return null;
    }

    switch (decodedTx.type) {
      case TransactionType.AddLiquidity:
        return await handleAddLiquidity(connection, decodedTx, userId, userWallet, telegramId, bot);
      
      case TransactionType.RemoveLiquidity:
        return await handleRemoveLiquidity(connection, decodedTx, userId, userWallet, telegramId, bot);
      
      default:
        await sendNotification({
          telegramId,
          bot,
          message: `⚠️ *Unsupported Transaction*\n\nTransaction type: ${decodedTx.type}\n\nPlease contact support if you believe this is an error.`
        });
        return null;
    }
  } catch (error: any) {
    console.error(`Error in handleMeteoraLiquidityAction for user ${userId}:`, error);
    await sendErrorNotification(telegramId, bot, error.message || 'Unknown error');
    return null;
  }
}

/**
 * Handler for add liquidity events
 */
export async function handleAddLiquidity(
  connection: Connection,
  decodedTx: any,
  userId: string,
  userWallet: PublicKey,
  telegramId?: string,
  bot?: Telegraf
): Promise<string | null> {
  try {
    const tokenInfo = extractTokenInfo(decodedTx);
    const { maxLpAmount, maxLpAmountUSD } = decodedTx;

    // Check if we need to prepare tokens for LP
    if (!maxLpAmountUSD || maxLpAmountUSD <= 0) {
      return await executeAddLiquidity(connection, decodedTx, userId, userWallet);
    }

    // Check SOL balance first
    const hasEnoughSol = await checkSolBalance(userWallet, maxLpAmount, telegramId, bot, tokenInfo);
    if (!hasEnoughSol) {
      return null;
    }

    // Prepare token amounts and execute swaps if needed
    const preparedAmounts = await prepareAndSwapTokens(
      connection,
      decodedTx,
      userWallet,
      tokenInfo,
      maxLpAmount
    );

    if (!preparedAmounts.success) {
      return null;
    }

    // Execute add liquidity with prepared amounts
    const modifiedTx = {
      ...decodedTx,
      tokenXAmount: preparedAmounts.adjustedAmountX.toString(),
      tokenYAmount: preparedAmounts.adjustedAmountY.toString(),
      originalPositionAddress: decodedTx.originalPositionAddress || decodedTx.positionAddress || null,
    };

    const txSignature = await executeAddLiquidity(connection, modifiedTx, userId, userWallet);

    if (!txSignature) {
      await sendNotification({
        telegramId,
        bot,
        message: `🔴 *LP Transaction Failed*\n\nCould not add liquidity to ${tokenInfo.tokenXSymbol}-${tokenInfo.tokenYSymbol} pool.\n\nPlease try again later or check your wallet balance.`
      });
    }

    return txSignature;
  } catch (error) {
    console.error('handleAddLiquidity error:', error);
    return null;
  }
}

/**
 * Handler for remove liquidity events
 */
export async function handleRemoveLiquidity(
  connection: Connection,
  decodedTx: any,
  userId: string,
  userWallet: PublicKey,
  telegramId?: string,
  bot?: Telegraf
): Promise<string | null> {
  try {
    const tokenInfo = extractTokenInfo(decodedTx);

    // Validate pool address
    if (!decodedTx.poolAddress && !decodedTx.pairAddress) {
      await sendNotification({
        telegramId,
        bot,
        message: `🔴 *Failed to Remove Liquidity*\n\nCould not remove liquidity from ${tokenInfo.tokenXSymbol}-${tokenInfo.tokenYSymbol} pool because the pool address is missing.`
      });
      return null;
    }

    // Execute remove liquidity
    const txSignature = await executeRemoveLiquidity(connection, decodedTx, userId, userWallet);
    
    if (!txSignature) {
      await sendRemoveLiquidityFailureNotification(telegramId, bot, tokenInfo);
      return null;
    }

    // Auto-swap received tokens to SOL
    await autoSwapToSol(connection, txSignature, userWallet, decodedTx);

    // Send success notification
    await sendRemoveLiquiditySuccessNotification(telegramId, bot, tokenInfo, txSignature);

    return txSignature;
  } catch (error: any) {
    console.error('Error handling remove liquidity event:', error);
    await sendErrorNotification(telegramId, bot, error.message || 'Unknown error');
    return null;
  }
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Extract token information from decoded transaction
 */
function extractTokenInfo(decodedTx: any) {
  return {
    tokenXMint: decodedTx.tokenXMint || decodedTx.token1Mint,
    tokenYMint: decodedTx.tokenYMint || decodedTx.token2Mint,
    tokenXSymbol: decodedTx.tokenXSymbol || 'Token X',
    tokenYSymbol: decodedTx.tokenYSymbol || 'Token Y',
    tokenXDecimals: decodedTx.tokenXDecimals || 9,
    tokenYDecimals: decodedTx.tokenYDecimals || 9,
    tokenXPrice: decodedTx.tokenXPrice || 0,
    tokenYPrice: decodedTx.tokenYPrice || 0,
  };
}

/**
 * Check if user has enough SOL balance
 */
async function checkSolBalance(
  userWallet: PublicKey,
  maxLpAmount: number,
  telegramId?: string,
  bot?: Telegraf,
  tokenInfo?: any
): Promise<boolean> {
  const { balance: solanaBalance } = await fetchSolanaBalanceKit(userWallet.toString());
  
  if (solanaBalance && solanaBalance <= maxLpAmount + 0.06) {
    await sendNotification({
      telegramId,
      bot,
      message: `⚠️ *Insufficient Balance for Auto-LP*\n\nWe couldn't add liquidity to ${tokenInfo?.tokenXSymbol}-${tokenInfo?.tokenYSymbol} pool because you don't have enough SOL.\n\nAdd more SOL to your wallet to enable automated liquidity provision.`
    });
    return false;
  }
  
  return true;
}

/**
 * Prepare token amounts for LP creation
 */
function prepareTokenAmountsForLP(
  tokenXAmount: number,
  tokenYAmount: number,
  tokenXDecimals: number,
  tokenYDecimals: number,
  tokenXPrice: number,
  tokenYPrice: number,
  maxLp: number
): TokenAmounts {
  try {
    const tokenXValue = (tokenXAmount / Math.pow(10, tokenXDecimals)) * tokenXPrice;
    const tokenYValue = (tokenYAmount / Math.pow(10, tokenYDecimals)) * tokenYPrice;
    const totalValue = tokenXValue + tokenYValue;
    
    if (totalValue === 0) {
      return { tokenXinSol: 0, tokenYinSol: 0, success: false };
    }

    const tokenXPercent = tokenXValue / totalValue;
    const tokenYPercent = tokenYValue / totalValue;

    return {
      tokenXinSol: tokenXPercent * maxLp,
      tokenYinSol: tokenYPercent * maxLp,
      success: true,
    };
  } catch (error) {
    console.error('Error preparing token amounts for LP:', error);
    return { tokenXinSol: 0, tokenYinSol: 0, success: false };
  }
}

/**
 * Prepare tokens and execute swaps if needed
 */
async function prepareAndSwapTokens(
  connection: Connection,
  decodedTx: any,
  userWallet: PublicKey,
  tokenInfo: any,
  maxLpAmount: number
) {
  const { tokenXMint, tokenYMint, tokenXDecimals, tokenYDecimals, tokenXPrice, tokenYPrice } = tokenInfo;
  const amountX = parseFloat(decodedTx.tokenXAmount || '0');
  const amountY = parseFloat(decodedTx.tokenYAmount || '0');

  // Calculate prepared amounts
  const preparedAmounts = prepareTokenAmountsForLP(
    amountX,
    amountY,
    tokenXDecimals,
    tokenYDecimals,
    tokenXPrice,
    tokenYPrice,
    maxLpAmount
  );

  if (!preparedAmounts.success) {
    return { success: false, adjustedAmountX: 0, adjustedAmountY: 0 };
  }

  let adjustedAmountX = preparedAmounts.tokenXinSol * Math.pow(10, 9);
  let adjustedAmountY = preparedAmounts.tokenYinSol * Math.pow(10, 9);

  // Swap SOL to tokenX if needed
  if (tokenXMint !== 'So11111111111111111111111111111111111111112' && amountX !== 0) {
    const swapResult = await executeSwap(
      'So11111111111111111111111111111111111111112',
      tokenXMint,
      Math.floor(preparedAmounts.tokenXinSol * Math.pow(10, 9)),
      userWallet
    );

    if (swapResult.success && swapResult.transactionSignature) {
      const tokenReceived = await getTokenReceivedForMint(
        connection,
        swapResult.transactionSignature,
        userWallet,
        tokenXMint
      );
      if (tokenReceived) {
        adjustedAmountX = Math.floor(tokenReceived * Math.pow(10, tokenXDecimals));
      }
    }
  }

  // Swap SOL to tokenY if needed
  if (tokenYMint !== 'So11111111111111111111111111111111111111112' && amountY !== 0) {
    const swapResult = await executeSwap(
      'So11111111111111111111111111111111111111112',
      tokenYMint,
      Math.floor(preparedAmounts.tokenYinSol * Math.pow(10, 9)),
      userWallet
    );

    if (swapResult.success && swapResult.transactionSignature) {
      const tokenReceived = await getTokenReceivedForMint(
        connection,
        swapResult.transactionSignature,
        userWallet,
        tokenYMint
      );
      if (tokenReceived) {
        adjustedAmountY = Math.floor(tokenReceived * Math.pow(10, tokenYDecimals));
      }
    }
  }

  return { success: true, adjustedAmountX, adjustedAmountY };
}

/**
 * Execute a token swap
 */
async function executeSwap(
  inputToken: string,
  outputToken: string,
  amount: number,
  wallet: PublicKey
): Promise<SwapResult> {
  return await swapWithJupiter({
    inputToken,
    outputToken,
    amount,
    slippageBps: 500,
    wallet,
    usingHelius: true,
  });
}

/**
 * Execute add liquidity transaction
 */
async function executeAddLiquidity(
  connection: Connection,
  decodedTx: any,
  userId: string,
  userWallet: PublicKey
): Promise<string | null> {
  return await addLiquidityFromDecodedTx(
    connection,
    decodedTx,
    userWallet,
    Number(userId),
    'copy'
  );
}

/**
 * Execute remove liquidity transaction
 */
async function executeRemoveLiquidity(
  connection: Connection,
  decodedTx: any,
  userId: string,
  userWallet: PublicKey
): Promise<string | null> {
  try {
    return await removeLiquidityFromDecodedTx(
      connection,
      decodedTx,
      userWallet,
      userId,
      undefined
    );
  } catch (error) {
    console.error(`Error in removeLiquidityFromDecodedTx: ${error}`);
    return null;
  }
}

/**
 * Auto-swap received tokens to SOL after removing liquidity
 */
async function autoSwapToSol(
  connection: Connection,
  txSignature: string,
  userWallet: PublicKey,
  decodedTx: any
): Promise<void> {
  try {
    // Swap tokenX to SOL if it's not SOL
    if (decodedTx.tokenXMint !== 'So11111111111111111111111111111111111111112') {
      const tokenBalance = await getTokenReceivedForMint(
        connection,
        txSignature,
        userWallet,
        decodedTx.tokenXMint
      );

      if (tokenBalance) {
        await executeSwap(
          decodedTx.tokenXMint,
          'So11111111111111111111111111111111111111112',
          Math.floor(tokenBalance * Math.pow(10, decodedTx.tokenXDecimals)),
          userWallet
        );
      }
    }

    // Swap tokenY to SOL if it's not SOL
    if (decodedTx.tokenYMint !== 'So11111111111111111111111111111111111111112') {
      const tokenBalance = await getTokenReceivedForMint(
        connection,
        txSignature,
        userWallet,
        decodedTx.tokenYMint
      );

      if (tokenBalance) {
        await executeSwap(
          decodedTx.tokenYMint,
          'So11111111111111111111111111111111111111112',
          Math.floor(tokenBalance * Math.pow(10, decodedTx.tokenYDecimals)),
          userWallet
        );
      }
    }
  } catch (error) {
    console.error('Error in autoSwapToSol:', error);
    // Don't throw - this is optional functionality
  }
}

// ============================================================================
// NOTIFICATION HELPERS
// ============================================================================

/**
 * Send a notification to user
 */
async function sendNotification({ telegramId, bot, message }: NotificationParams): Promise<void> {
  if (!telegramId || !bot) return;

  try {
    await bot.telegram.sendMessage(telegramId, message, { parse_mode: 'Markdown' });
  } catch (error) {
    console.error('Error sending notification:', error);
  }
}

/**
 * Send error notification
 */
async function sendErrorNotification(
  telegramId?: string,
  bot?: Telegraf,
  errorMessage?: string
): Promise<void> {
  await sendNotification({
    telegramId,
    bot,
    message: `🔴 *Transaction Processing Error*\n\nWe encountered an error while processing your transaction.\n\nError details: ${errorMessage}\n\nOur team has been notified. Please try again later.`
  });
}

/**
 * Send remove liquidity success notification
 */
async function sendRemoveLiquiditySuccessNotification(
  telegramId?: string,
  bot?: Telegraf,
  tokenInfo?: any,
  txSignature?: string
): Promise<void> {
  if (!telegramId || !bot || !txSignature) return;

  try {
    await bot.telegram.sendMessage(
      telegramId,
      `🟢 *Liquidity Removed Successfully!*\n\n` +
        `Pool: ${tokenInfo?.tokenXSymbol}-${tokenInfo?.tokenYSymbol}\n` +
        `Transaction: \`${txSignature.slice(0, 8)}...${txSignature.slice(-8)}\`\n\n` +
        `Your liquidity has been removed and tokens returned to your wallet.`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.url('🔍 View on SolScan', `https://solscan.io/tx/${txSignature}`)],
        ]),
      }
    );
  } catch (error) {
    console.error('Error sending success notification:', error);
  }
}

/**
 * Send remove liquidity failure notification
 */
async function sendRemoveLiquidityFailureNotification(
  telegramId?: string,
  bot?: Telegraf,
  tokenInfo?: any
): Promise<void> {
  if (!telegramId || !bot) return;

  try {
    await sendNotification({
      telegramId,
      bot,
      message: `🔴 *Failed to Remove Liquidity*\n\nWe couldn't remove liquidity from ${tokenInfo?.tokenXSymbol}-${tokenInfo?.tokenYSymbol} pool. This could be because:\n\n1. You don't have an active position in this pool\n2. The transaction failed on the blockchain\n3. There may be an issue with your wallet's connection\n\nPlease check your positions manually or try again later.`
    });
  } catch (error) {
    console.error('Error sending failure notification:', error);
  }
}
