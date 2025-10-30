import { PublicKey } from '@solana/web3.js';
import { swapWithJupiter } from '../../actions/swapWithJupiter';
import { getBot } from '../../bot';

/**
 * Payload for buying a token
 */
export interface TokenBuyPayload {
  chatId: number;
  messageId: number;
  userWallet: string;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  solAmount: number;
}

/**
 * Handler for the TOKEN_BUY task
 */
export async function handleTokenBuyTask(payload: TokenBuyPayload) {
  const { chatId, messageId, userWallet, tokenAddress, tokenSymbol, solAmount, tokenDecimals } =
    payload;

  try {
    const solTokenAddress = 'So11111111111111111111111111111111111111112';
    const solAmountLamports = solAmount * 1e9;

    // Create a broadcast callback function to update UI
    const updateBroadcastStatus = async (signature: string): Promise<void> => {
      try {
        console.log(`Transaction ${signature} broadcast for token buy operation`);

        await getBot().telegram.editMessageText(
          chatId,
          messageId,
          undefined,
          `🟡 *Transaction Broadcasted*\n\n` +
            `Swapping ${solAmount} SOL for ${tokenSymbol}\n\n` +
            `Transaction: \`${signature}\`\n\n` +
            `Waiting for confirmation...`,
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

    // Execute the swap with broadcast callback
    const swapResult = await swapWithJupiter({
      inputToken: solTokenAddress,
      outputToken: tokenAddress,
      amount: solAmountLamports,
      slippageBps: 500,
      wallet: new PublicKey(userWallet),
      broadcastCallback: updateBroadcastStatus,
    });

    if (!swapResult.success) {
      // Send error notification to user
      try {
        await getBot().telegram.editMessageText(
          chatId,
          messageId,
          undefined,
          `🔴 *Swap Failed*\n\n` + `Error: ${swapResult.error}\n\n` + `Please try again later.`,
          { parse_mode: 'Markdown' }
        );
      } catch (err) {
        console.error('Error sending failure notification:', err);
      }

      return {
        success: false,
        error: swapResult.error,
        chatId,
        messageId,
      };
    }

    const actualOutputAmount = parseInt(swapResult.outputAmount || '0');
    const formattedOutputAmount = (actualOutputAmount / Math.pow(10, tokenDecimals || 9)).toFixed(
      6
    );

    // Send success notification to user
    try {
      await getBot().telegram.editMessageText(
        chatId,
        messageId,
        undefined,
        `🟢 *Swap Successful!*\n\n` +
          `Swapped ${solAmount} SOL for ${formattedOutputAmount} ${tokenSymbol}\n\n` +
          `Transaction: \`${swapResult.transactionSignature}\``,
        {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: '🔍 View on SolScan',
                  url: `https://solscan.io/tx/${swapResult.transactionSignature}`,
                },
              ],
            ],
          },
        }
      );
    } catch (err) {
      console.error('Error sending success notification:', err);
    }

    return {
      success: true,
      transactionSignature: swapResult.transactionSignature,
      outputAmount: formattedOutputAmount,
      inputAmount: solAmount,
      chatId,
      messageId,
      tokenSymbol,
    };
  } catch (error) {
    console.error('Error in handleTokenBuy task:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      chatId,
      messageId,
    };
  }
}
