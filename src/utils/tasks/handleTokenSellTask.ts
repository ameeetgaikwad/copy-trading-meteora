import { PublicKey } from '@solana/web3.js';
import { swapWithJupiter } from '../../actions/swapWithJupiter';
import { getBot } from '../../bot';

/**
 * Payload for selling a token
 */
export interface TokenSellPayload {
  chatId: number;
  messageId: number;
  userWallet: string;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  sellAmount: number;
  percentToSell: number;
}

/**
 * Handler for the TOKEN_SELL task
 */
export async function handleTokenSellTask(payload: TokenSellPayload) {
  const { chatId, messageId, userWallet, tokenAddress, tokenSymbol, sellAmount, percentToSell } =
    payload;

  try {
    const solTokenAddress = 'So11111111111111111111111111111111111111112';

    // Create a broadcast callback function
    const updateBroadcastStatus = async (signature: string): Promise<void> => {
      try {
        console.log(`Transaction ${signature} broadcast for token sell operation`);

        // Format the amount for display
        const formattedSellAmount = (sellAmount / Math.pow(10, payload.tokenDecimals || 9)).toFixed(
          6
        );

        // Send notification to user
        await getBot().telegram.editMessageText(
          chatId,
          messageId,
          undefined,
          `🟡 *Transaction Broadcasted*\n\n` +
            `Selling ${formattedSellAmount} ${tokenSymbol} (${percentToSell}%)\n\n` +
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
      inputToken: tokenAddress,
      outputToken: solTokenAddress,
      amount: sellAmount,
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
    const formattedOutputAmount = (actualOutputAmount / 1e9).toFixed(6); // SOL has 9 decimals

    // Format input amount for display
    const formattedSellAmount = (sellAmount / Math.pow(10, payload.tokenDecimals || 9)).toFixed(6);

    // Send success notification to user
    try {
      await getBot().telegram.editMessageText(
        chatId,
        messageId,
        undefined,
        `🟢 *Swap Successful!*\n\n` +
          `Sold ${formattedSellAmount} ${tokenSymbol} for ${formattedOutputAmount} SOL\n\n` +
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
      inputAmount: sellAmount,
      percentSold: percentToSell,
      chatId,
      messageId,
      tokenSymbol,
    };
  } catch (error) {
    console.error('Error in handleTokenSell task:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      chatId,
      messageId,
    };
  }
}
