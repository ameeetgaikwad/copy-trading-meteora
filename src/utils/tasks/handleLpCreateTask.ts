import { getBot } from '../../bot';

/**
 * Payload for LP creation task handler
 */
export interface LpCreatePayload {
  chatId: number;
  messageId: number;
  tokenAddress: string;
  tokenName: string;
  tokenSymbol: string;
  tokenDecimals: number;
  solAmount: number;
  poolAddress: string;
  positionType: string;
  liquiditySide?: string;
  strategy: string;
}

/**
 * Handler for the LP_CREATE task
 */
export async function handleLpCreateTask(payload: LpCreatePayload) {
  const {
    tokenAddress,
    tokenSymbol,
    solAmount,
    poolAddress,
    positionType,
    strategy,
    messageId: sourceMessageId,
  } = payload;
  const liquiditySide = payload.liquiditySide; // Keep this but mark it as used

  try {
    console.log(`Creating LP position for ${tokenSymbol} with ${solAmount} SOL`);
    console.log(`Pool address: ${poolAddress}`);
    console.log(`Position type: ${positionType}, Strategy: ${strategy}`);

    // Create a dummy context object for compatibility with existing functions
    const dummyCtx = {
      from: { id: payload.chatId },
      chat: { id: payload.chatId },
      telegram: {
        editMessageText: async (
          chatId: number,
          messageId: number,
          inlineMessageId: any,
          text: string,
          extra?: any
        ) => {
          try {
            return await getBot().telegram.editMessageText(
              chatId,
              messageId,
              inlineMessageId,
              text,
              extra
            );
          } catch (error) {
            console.error('Error editing message:', error);
          }
        },
        deleteMessage: async () => true,
      },
      reply: async (text: string, extra?: any) => {
        try {
          return await getBot().telegram.sendMessage(payload.chatId, text, extra);
        } catch (error) {
          console.error('Error sending message:', error);
          return { message_id: 0 };
        }
      },
      deleteMessage: async () => true,
      answerCbQuery: async () => true,
    };

    // Import and call the actual implementation
    // For balanced position:
    if (positionType === 'balanced') {
      const { createBalancedLpPosition } = require('../../actions/manualLpCreation');
      const success = await createBalancedLpPosition(dummyCtx, sourceMessageId, {
        tokenAddress,
        tokenName: payload.tokenName,
        tokenSymbol,
        tokenDecimals: payload.tokenDecimals,
        solAmount,
        poolAddress,
        strategy,
      });
      if (!success) throw new Error('Failed to create balanced LP position');
    }
    // For one-sided position:
    else if (positionType === 'one_sided') {
      const { createOneSidedLpPosition } = require('../../actions/manualLpCreation');
      const isSolSide = liquiditySide === 'sol' ? true : false;
      const success = await createOneSidedLpPosition(dummyCtx, sourceMessageId, {
        tokenAddress,
        tokenName: payload.tokenName,
        tokenSymbol,
        tokenDecimals: payload.tokenDecimals,
        solAmount,
        poolAddress,
        isSolSide,
        strategy,
      });
      if (!success) throw new Error('Failed to create one-sided LP position');
    }

    // For now - return a result that the caller can use to update the UI
    return {
      success: true,
      tokenSymbol,
      solAmount,
      poolAddress,
      positionType,
      message: 'LP position created',
    };
  } catch (error) {
    console.error('Error in LP creation:', error);

    // Try to send an error message to the user
    try {
      await getBot().telegram.sendMessage(
        payload.chatId,
        `🔴 Error creating LP position: ${error instanceof Error ? error.message : String(error)}`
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
