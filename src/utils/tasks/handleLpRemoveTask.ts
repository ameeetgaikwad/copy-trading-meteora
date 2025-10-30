import { PublicKey } from '@solana/web3.js';
import { getHeliusConnection } from '../../solana/connection';
import { getBot } from '../../bot';
import { getTokenReceivedForMint } from '../tokenUtils/getTokenBalanceJupSwap';
import { swapWithJupiter } from '../../actions/swapWithJupiter';
import { fetchSolanaBalanceKit } from '../tokenUtils/tokenDetails';

// Types for better type safety
export interface LpRemovePayload {
  chatId: number;
  messageId: number;
  positionAddress: string;
  poolAddress: string;
  userWallet: string;
  tokenXSymbol: string;
  tokenYSymbol: string;
  autoConvertToSol?: boolean;
}

interface RemoveResult {
  success: boolean;
  error?: string;
  positionAddress: string;
  poolAddress: string;
  tokenXSymbol?: string;
  tokenYSymbol?: string;
  txSignature?: string;
  message?: string;
}

interface SwapParams {
  inputToken: string;
  outputToken: string;
  amount: number;
  userWallet: PublicKey;
  payload: LpRemovePayload;
}

/**
 * Handler for the LP_REMOVE task
 */
export async function handleLpRemoveTask(payload: LpRemovePayload): Promise<RemoveResult> {
  const { positionAddress, poolAddress, userWallet, tokenXSymbol, tokenYSymbol } = payload;

  try {
    console.log(`Removing LP position ${positionAddress} from pool ${poolAddress}`);
    console.log(`Tokens: ${tokenXSymbol}-${tokenYSymbol}, Auto-convert to SOL: ${payload.autoConvertToSol}`);

    // Validate SOL balance
    const hasEnoughSol = await validateSolBalance(userWallet, payload);
    if (!hasEnoughSol) {
      return createErrorResult(payload, 'Insufficient SOL balance');
    }

    // Execute position closure
    const closeResult = await executePositionClosure(payload);
    if (!closeResult.success) {
      return closeResult;
    }

    // Handle auto-swap if enabled and tokens received
    if (closeResult.success && closeResult.txSignature) {
      await handleAutoSwapAndPnl(payload, {
        txSignature: closeResult.txSignature,
        tokenX: closeResult.tokenX,
        tokenXDecimal: closeResult.tokenXDecimal
      });
    }

    return {
      success: true,
      positionAddress,
      poolAddress,
      tokenXSymbol,
      tokenYSymbol,
      txSignature: closeResult.txSignature,
      message: 'LP position removed',
    };
  } catch (error) {
    console.error('Error in LP removal:', error);
    await sendErrorNotification(payload, error);
    
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      positionAddress,
      poolAddress,
    };
  }
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Validate user has enough SOL balance
 */
async function validateSolBalance(userWallet: string, payload: LpRemovePayload): Promise<boolean> {
  const { balance: solanaBalance } = await fetchSolanaBalanceKit(userWallet);
  
  if (!solanaBalance || solanaBalance < 0.01) {
    await sendNotification(payload, {
      message: '🔴 *You don\'t have enough SOL to cover tx fees. Please try again later.*',
      type: 'error'
    });
    return false;
  }
  
  return true;
}

/**
 * Execute position closure
 */
async function executePositionClosure(payload: LpRemovePayload): Promise<RemoveResult & { txSignature?: string; tokenX?: string; tokenXDecimal?: number }> {
  const { positionAddress, poolAddress, userWallet } = payload;
  
  try {
    const { closePosition } = require('../../actions/removeMeteoraPair');
    const broadcastCallback = createBroadcastCallback(payload, 'removal');
    
    const result = await closePosition(
      poolAddress,
      positionAddress,
      new PublicKey(userWallet),
      broadcastCallback
    );

    if (!result) {
      await sendNotification(payload, {
        message: '🔴 *Error Removing Liquidity*\n\nFailed to remove liquidity from position. Please try again later.',
        type: 'error'
      });
      
      return {
        success: false,
        error: 'Failed to remove liquidity',
        positionAddress,
        poolAddress,
      };
    }

    return {
      success: true,
      positionAddress,
      poolAddress,
      txSignature: result.txSignature,
      tokenX: result.tokenX,
      tokenXDecimal: result.tokenXDecimal,
    };
  } catch (error) {
    console.error('Error executing position closure:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      positionAddress,
      poolAddress,
    };
  }
}

/**
 * Handle auto-swap and PnL card generation
 */
async function handleAutoSwapAndPnl(
  payload: LpRemovePayload,
  closeResult: { txSignature: string; tokenX?: string; tokenXDecimal?: number }
): Promise<void> {
  const { txSignature, tokenX, tokenXDecimal } = closeResult;
  const connection = getHeliusConnection();

  try {
    // Check if we received any tokens to swap
    const amountToSwap = await getTokenReceivedForMint(
      connection,
      txSignature,
      new PublicKey(payload.userWallet),
      tokenX!
    );

    // Execute auto-swap if we have tokens
    if (amountToSwap > 0) {
      const swapResult = await executeAutoSwap({
        inputToken: tokenX!,
        outputToken: 'So11111111111111111111111111111111111111112',
        amount: Math.floor(amountToSwap * 10 ** tokenXDecimal!),
        userWallet: new PublicKey(payload.userWallet),
        payload,
      });

      if (swapResult.success) {
        await sendSwapSuccessNotification(payload, txSignature, swapResult.transactionSignature!);
        return;
      }
    } else {
      // No swap needed or swap failed - send regular success notification
      await sendRemovalSuccessNotification(payload, txSignature);
    }
  } catch (error) {
    console.error('Error in auto-swap and PnL handling:', error);
    // Still send success notification for the removal
    await sendRemovalSuccessNotification(payload, txSignature);
  }
}

/**
 * Execute auto-swap to SOL
 */
async function executeAutoSwap(params: SwapParams): Promise<{ success: boolean; transactionSignature?: string }> {
  const { inputToken, outputToken, amount, userWallet, payload } = params;
  
  try {
    const broadcastCallback = createBroadcastCallback(payload, 'swap');
    
    const swapResult = await swapWithJupiter({
      inputToken,
      outputToken,
      amount,
      slippageBps: 500,
      wallet: userWallet,
      priorityFee: 1000000,
      usingHelius: true,
      broadcastCallback,
    });

    return {
      success: swapResult.success,
      transactionSignature: swapResult.transactionSignature,
    };
  } catch (error) {
    console.error('Error executing auto-swap:', error);
    return { success: false };
  }
}

/**
 * Create broadcast callback for transaction updates
 */
function createBroadcastCallback(payload: LpRemovePayload, type: 'removal' | 'swap') {
  return async (signature: string): Promise<void> => {
    try {
      console.log(`Transaction ${signature} broadcast for LP ${type} operation`);

      if (!payload.chatId || !payload.messageId) return;

      const message = type === 'removal' 
        ? `🟡 *Transaction Broadcasted*\n\nRemoving LP position for ${payload.tokenXSymbol}-${payload.tokenYSymbol}\n\nTransaction: \`${signature}\`\n\nWaiting for confirmation...`
        : `🟡 *Swapping To Sol*\n\nTransaction: \`${signature}\`\n\nWaiting for confirmation...`;

      await getBot().telegram.editMessageText(
        payload.chatId,
        payload.messageId,
        undefined,
        message,
        {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔍 View on SolScan', url: `https://solscan.io/tx/${signature}` }],
            ],
          },
        }
      );
    } catch (error) {
      console.error('Error sending broadcast notification:', error);
    }
  };
}

// ============================================================================
// NOTIFICATION HELPERS
// ============================================================================

/**
 * Send notification to user
 */
async function sendNotification(
  payload: LpRemovePayload,
  options: { message: string; type: 'error' | 'success' | 'info' }
): Promise<void> {
  if (!payload.chatId || !payload.messageId) return;

  try {
    await getBot().telegram.editMessageText(
      payload.chatId,
      payload.messageId,
      undefined,
      options.message,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error sending notification:', error);
  }
}

/**
 * Send swap success notification
 */
async function sendSwapSuccessNotification(
  payload: LpRemovePayload,
  closeTxSignature: string,
  swapTxSignature: string
): Promise<void> {
  if (!payload.chatId || !payload.messageId) return;

  try {
    await getBot().telegram.editMessageText(
      payload.chatId,
      payload.messageId,
      undefined,
      `🟢 *LP Position Closed & Swapped To SOL*\n\n` +
        `Position: \`${payload.positionAddress.slice(0, 8)}...\`\n` +
        `Pair: \`${payload.poolAddress.slice(0, 8)}...\`\n\n` +
        `Generating your PnL card...`,
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔍 View Close Tx On SolScan', url: `https://solscan.io/tx/${closeTxSignature}` }],
            [{ text: '🔍 View Swap Tx On SolScan', url: `https://solscan.io/tx/${swapTxSignature}` }],
          ],
        },
      }
    );
  } catch (error) {
    console.error('Error sending swap success notification:', error);
  }
}

/**
 * Send removal success notification
 */
async function sendRemovalSuccessNotification(
  payload: LpRemovePayload,
  txSignature: string
): Promise<void> {
  if (!payload.chatId || !payload.messageId) return;

  try {
    await getBot().telegram.editMessageText(
      payload.chatId,
      payload.messageId,
      undefined,
      `🟢 *LP Position Closed*\n\n` +
        `Position: \`${payload.positionAddress.slice(0, 8)}...\`\n` +
        `Pair: \`${payload.poolAddress.slice(0, 8)}...\`\n\n` +
        `Generating your PnL card...`,
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔍 View Close Tx On SolScan', url: `https://solscan.io/tx/${txSignature}` }],
          ],
        },
      }
    );
  } catch (error) {
    console.error('Error sending removal success notification:', error);
  }
}

/**
 * Send error notification
 */
async function sendErrorNotification(payload: LpRemovePayload, error: unknown): Promise<void> {
  if (!payload.chatId || !payload.messageId) return;

  try {
    await getBot().telegram.editMessageText(
      payload.chatId,
      payload.messageId,
      undefined,
      `🔴 *Error Removing Liquidity*\n\n` +
        `Error: ${error instanceof Error ? error.message : String(error)}\n\n` +
        `Please try again later.`,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error sending error notification:', error);
  }
}

/**
 * Create error result
 */
function createErrorResult(payload: LpRemovePayload, error: string): RemoveResult {
  return {
    success: false,
    error,
    positionAddress: payload.positionAddress,
    poolAddress: payload.poolAddress,
  };
}
