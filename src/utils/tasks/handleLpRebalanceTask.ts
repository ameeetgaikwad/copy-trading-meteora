import { PublicKey } from '@solana/web3.js';
import { getQuickNodeConnection } from '../../solana/connection';
import { getBot } from '../../bot';
import { getTokenReceivedForMint } from '../tokenUtils/getTokenBalanceJupSwap';
import { swapWithJupiter } from '../../actions/swapWithJupiter';

/**
 * Payload for LP rebalance task handler
 */
export interface LpRebalancePayload {
  chatId: number;
  messageId: number;
  positionAddress: string;
  poolAddress: string;
  userWallet: string;
  tokenXSymbol: string;
  tokenYSymbol: string;
  tokenXMint: string;
  tokenYMint: string;
  tokenXDecimals: number;
  tokenYDecimals: number;
  lowerBinId: number;
  upperBinId: number;
  activeBinId: number;
  userId: number;
}

/**
 * Handler for the LP_REBALANCE task
 * This task will rebalance an LP position by:
 * 1. Checking if position is out of range
 * 2. If out of range, removing liquidity without closing position
 * 3. Swapping non-SOL tokens to SOL
 * 4. Adding liquidity back to the position with a balanced approach
 */
export async function handleLpRebalanceTask(payload: LpRebalancePayload) {
  const {
    positionAddress,
    poolAddress,
    userWallet,
    tokenXSymbol,
    tokenYSymbol,
    tokenXMint,
    tokenYMint,
    tokenXDecimals,
    tokenYDecimals,
    lowerBinId,
    upperBinId,
    activeBinId,
    chatId,
    messageId,
    userId,
  } = payload;

  try {
    const bot = getBot();
    if (!bot) {
      throw new Error('Bot instance not found');
    }
    console.log(userId);

    // Update UI to show we're checking position status
    await bot.telegram.editMessageText(
      chatId,
      messageId,
      undefined,
      `🔍 *Checking if ${tokenXSymbol}-${tokenYSymbol} position needs rebalancing...*`,
      { parse_mode: 'Markdown' }
    );

    // Check if position is out of range
    const isOutOfRange = activeBinId < lowerBinId || activeBinId > upperBinId;

    if (!isOutOfRange) {
      // Position is already in range, no need to rebalance
      await bot.telegram.editMessageText(
        chatId,
        messageId,
        undefined,
        `✅ *Position is already in range!*\n\nYour ${tokenXSymbol}-${tokenYSymbol} position is active and does not need rebalancing.`,
        { parse_mode: 'Markdown' }
      );
      return { success: true, message: 'Position is already in range' };
    }

    // Position is out of range, proceed with rebalancing
    await bot.telegram.editMessageText(
      chatId,
      messageId,
      undefined,
      `⚠️ *Position is out of range!*\n\nYour ${tokenXSymbol}-${tokenYSymbol} position is currently out of range. Starting rebalance process...\n\nStep 1/3: Removing liquidity...`,
      { parse_mode: 'Markdown' }
    );

    // Step 1: Remove liquidity without closing position
    const connection = getQuickNodeConnection();

    // Import removeLiquidity function
    const { removeLiquidity } = require('../../actions/removeMeteoraPair');

    // Create broadcast callback to update UI
    const updateBroadcastStatus = async (signature: string): Promise<void> => {
      try {
        await bot.telegram.editMessageText(
          chatId,
          messageId,
          undefined,
          `🟡 *Removing liquidity...*\n\nTransaction sent: \`${signature}\`\n\nWaiting for confirmation...`,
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
        console.error('Error updating broadcast status:', error);
      }
    };

    // Remove liquidity
    const removeTxSignature = await removeLiquidity({
      pairAddress: poolAddress,
      userWallet: new PublicKey(userWallet),
      positionAddress: positionAddress,
      percentageToRemove: 100, // Remove 100% of liquidity
      shouldClaimAndClose: false, // Don't close the position
      autoSwapToSol: false, // Don't auto-swap to SOL, we'll handle it ourselves
      broadcastCallback: updateBroadcastStatus,
    });

    if (!removeTxSignature) {
      throw new Error('Failed to remove liquidity');
    }

    // Update UI after liquidity is removed
    await bot.telegram.editMessageText(
      chatId,
      messageId,
      undefined,
      `✅ *Liquidity removed successfully!*\n\nStep 2/3: Swapping tokens to SOL...`,
      { parse_mode: 'Markdown' }
    );

    // Step 2: Swap tokens to SOL
    const solMint = 'So11111111111111111111111111111111111111112';
    let totalSolAmount = 0;

    // Swap token X to SOL if it's not SOL
    if (tokenXMint !== solMint) {
      // Get token X balance
      const tokenXBalance = await getTokenReceivedForMint(
        connection,
        removeTxSignature,
        new PublicKey(userWallet),
        tokenXMint
      );

      if (tokenXBalance && tokenXBalance > 0) {
        const tokenXAmount = tokenXBalance;
        await bot.telegram.editMessageText(
          chatId,
          messageId,
          undefined,
          `🔄 *Swapping ${tokenXAmount.toFixed(6)} ${tokenXSymbol} to SOL...*`,
          { parse_mode: 'Markdown' }
        );

        // Swap token X to SOL
        const swapResult = await swapWithJupiter({
          inputToken: tokenXMint,
          outputToken: solMint,
          amount: Math.floor(tokenXAmount * Math.pow(10, tokenXDecimals)),
          slippageBps: 100, // 1% slippage
          wallet: new PublicKey(userWallet),
        });

        if (swapResult.success && swapResult.outputAmount) {
          const solReceived = parseFloat(swapResult.outputAmount) / 1e9;
          totalSolAmount += solReceived;

          await bot.telegram.editMessageText(
            chatId,
            messageId,
            undefined,
            `✅ *Swapped ${tokenXAmount.toFixed(6)} ${tokenXSymbol} to ${solReceived.toFixed(6)} SOL*`,
            { parse_mode: 'Markdown' }
          );
        }
      }
    } else {
      // Token X is SOL, get balance
      const solXBalance = await getTokenReceivedForMint(
        connection,
        removeTxSignature,
        new PublicKey(userWallet),
        solMint
      );
      if (solXBalance) {
        totalSolAmount += solXBalance / 1e9;
      }
    }

    // Swap token Y to SOL if it's not SOL
    if (tokenYMint !== solMint) {
      // Get token Y balance
      const tokenYBalance = await getTokenReceivedForMint(
        connection,
        removeTxSignature,
        new PublicKey(userWallet),
        tokenYMint
      );

      if (tokenYBalance && tokenYBalance > 0) {
        const tokenYAmount = tokenYBalance;
        await bot.telegram.editMessageText(
          chatId,
          messageId,
          undefined,
          `🔄 *Swapping ${tokenYAmount.toFixed(6)} ${tokenYSymbol} to SOL...*`,
          { parse_mode: 'Markdown' }
        );

        // Swap token Y to SOL
        const swapResult = await swapWithJupiter({
          inputToken: tokenYMint,
          outputToken: solMint,
          amount: Math.floor(tokenYAmount * Math.pow(10, tokenYDecimals)),
          slippageBps: 100, // 1% slippage
          wallet: new PublicKey(userWallet),
        });

        if (swapResult.success && swapResult.outputAmount) {
          const solReceived = parseFloat(swapResult.outputAmount) / 1e9;
          totalSolAmount += solReceived;

          await bot.telegram.editMessageText(
            chatId,
            messageId,
            undefined,
            `✅ *Swapped ${tokenYAmount.toFixed(6)} ${tokenYSymbol} to ${solReceived.toFixed(6)} SOL*`,
            { parse_mode: 'Markdown' }
          );
        }
      }
    } else {
      // Token Y is SOL, get balance
      const solYBalance = await getTokenReceivedForMint(
        connection,
        removeTxSignature,
        new PublicKey(userWallet),
        solMint
      );
      if (solYBalance) {
        totalSolAmount += solYBalance / 1e9;
      }
    }

    // Get current SOL balance to confirm

    // Step 3: Add liquidity back with balanced approach
    await bot.telegram.editMessageText(
      chatId,
      messageId,
      undefined,
      `✅ *Tokens swapped to SOL successfully!*\n\nTotal SOL available: ${totalSolAmount.toFixed(6)} SOL\n\nStep 3/3: Adding balanced liquidity...`,
      { parse_mode: 'Markdown' }
    );

    // Calculate how much SOL to use (use 98% to leave some for fees)
    const solToUse = totalSolAmount * 0.98;

    // Import create balanced LP position function
    const { createBalancedLpPosition } = require('../../actions/manualLpCreation');

    // Create dummy context object with telegram methods
    const dummyCtx = {
      from: { id: payload.userId },
      chat: { id: payload.chatId },
      telegram: bot.telegram,
      reply: async (text: string, extra?: any) => {
        try {
          return await bot.telegram.sendMessage(payload.chatId, text, extra);
        } catch (error) {
          console.error('Error sending message:', error);
          return { message_id: 0 };
        }
      },
      deleteMessage: async () => true,
      answerCbQuery: async () => true,
    };

    // Add liquidity
    const success = await createBalancedLpPosition(dummyCtx, messageId, {
      tokenAddress: tokenXMint === solMint ? tokenYMint : tokenXMint,
      tokenName: tokenXMint === solMint ? tokenYSymbol : tokenXSymbol,
      tokenSymbol: tokenXMint === solMint ? tokenYSymbol : tokenXSymbol,
      tokenDecimals: tokenXMint === solMint ? tokenYDecimals : tokenXDecimals,
      solAmount: solToUse,
      poolAddress: poolAddress,
      strategy: 'spot', // Use spot strategy for rebalancing
    });

    if (!success) {
      throw new Error('Failed to add liquidity back to position');
    }

    return {
      success: true,
      message: 'Position rebalanced successfully',
      solAmount: totalSolAmount,
    };
  } catch (error) {
    console.error('Error in LP rebalance task:', error);

    // Try to send an error message to the user
    try {
      await getBot().telegram.sendMessage(
        payload.chatId,
        `🔴 Error rebalancing LP position: ${error instanceof Error ? error.message : String(error)}`
      );
    } catch (msgError) {
      console.error('Error sending error notification:', msgError);
    }

    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
