import { Request, Response } from 'express';
import { Telegraf } from 'telegraf';
import { getSupabaseClient } from '../db/supabaseClient';
import { Connection } from '@solana/web3.js';
import { ParsedTransactionWithMeta } from '@solana/web3.js';

// Import direct token support
// import { decodeTxMeteora } from './decodeTxMeteora';

// Import the transaction queue instead of worker pool
import { TransactionQueue } from '../services/redis/transactionQueueCompat';
import { shortenAddressWithLink, shortenTxHashWithLink } from '../utils/format';
import { getHeliusConnection } from '../solana/connection';
import { PublicKey } from '@solana/web3.js';
import { fetchTokenPrices } from '../utils/tokenUtils/tokenPrices';
import { CONFIG } from '../configs/config';

// interface HeliusTransaction {
//   description: string;
//   type: string;
//   source: string;
//   fee: number;
//   feePayer: string;
//   signature: string;
//   slot: number;
//   timestamp: number;
//   nativeTransfer: {
//     fromUserAccount: string;
//     toUserAccount: string;
//     amount: number;
//   }[];
//   tokenTransfers: {
//     fromUserAccount: string;
//     toUserAccount: string;
//     fromTokenAccount: string;
//     toTokenAccount: string;
//     tokenAmount: number;
//     mint: string;
//     tokenStandard: string;
//   }[];
//   accountData: {
//     account: string;
//     program: string;
//     parsed: any;
//     nftEvents: any[];
//   }[];
//   events: {
//     source: string;
//     type: string;
//     amount: number;
//     fee: number;
//     feePayer: string;
//     signature: string;
//     slot: number;
//     timestamp: number;
//     instructions: any[];
//   }[];
//   // New fields from actual webhook payload
//   transaction?: {
//     signatures: string[];
//     message: {
//       accountKeys: any[];
//       instructions: any[];
//       header?: {
//         numReadonlySignedAccounts: number;
//         numReadonlyUnsignedAccounts: number;
//         numRequiredSignatures: number;
//       };
//       recentBlockhash?: string;
//       addressTableLookups?: any[];
//     };
//   };
//   meta?: {
//     err: any;
//     fee: number;
//     innerInstructions: any[];
//     logMessages: string[];
//     postBalances: number[];
//     postTokenBalances: {
//       accountIndex: number;
//       mint: string;
//       owner: string;
//       programId: string;
//       uiTokenAmount: {
//         amount: string;
//         decimals: number;
//         uiAmount: number;
//         uiAmountString: string;
//         symbol?: string;
//       };
//     }[];
//     preBalances: number[];
//     preTokenBalances: {
//       accountIndex: number;
//       mint: string;
//       owner: string;
//       programId: string;
//       uiTokenAmount: {
//         amount: string;
//         decimals: number;
//         uiAmount: number;
//         uiAmountString: string;
//         symbol?: string;
//       };
//     }[];
//   };
//   blockTime?: number;
//   webhookID?: string;
//   id?: string;
// }

async function processHeliusTransactions(transactions: any, bot: Telegraf): Promise<void> {
  // Get transaction queue instance
  const txQueue = TransactionQueue.getInstance();

  try {
    // const decodedTx = await decodeTxMeteora(tx);
    const { transaction: decodedTx } = transactions;
    if (!decodedTx) {
    }

    if (decodedTx.type === 'addLiquidity' || decodedTx.type === 'removeLiquidity') {
      const tokenXMint = decodedTx.tokenXMint || decodedTx.token1Mint;
      const tokenYMint = decodedTx.tokenYMint || decodedTx.token2Mint;
      const userAddress = decodedTx.feePayer || decodedTx.liquidityProvider;

      // Validate token mints before proceeding
      if (!tokenXMint || !tokenYMint || !userAddress) {
        console.error('Invalid transaction data - missing mint addresses or user address:', {
          tokenXMint,
          tokenYMint,
          userAddress,
        });
      }

      // Fetch token prices
      let tokenPrices;
      let solPrice = 0;
      try {
        if (
          tokenXMint !== 'So11111111111111111111111111111111111111112' ||
          tokenYMint !== 'So11111111111111111111111111111111111111112'
        ) {
          const validTokens = [
            tokenXMint,
            tokenYMint,
            'So11111111111111111111111111111111111111112',
          ].filter(addr => addr && typeof addr === 'string' && addr.trim() !== '');

          tokenPrices = await fetchTokenPrices(validTokens);
          solPrice = tokenPrices['So11111111111111111111111111111111111111112'].price || 0;
        } else {
          tokenPrices = await fetchTokenPrices([tokenXMint, tokenYMint]);
          solPrice = tokenPrices['So11111111111111111111111111111111111111112'].price || 0;
        }
      } catch (priceError) {
        console.error('Error fetching token prices:', priceError);
        tokenPrices = {};
        solPrice = 0;
      }

      // Prepare transaction data with token information
      const tokenXInfo = tokenPrices ? tokenPrices[tokenXMint] : undefined;
      const tokenYInfo = tokenPrices ? tokenPrices[tokenYMint] : undefined;

      decodedTx.tokenXSymbol = tokenXInfo?.symbol;
      decodedTx.tokenYSymbol = tokenYInfo?.symbol;
      decodedTx.tokenXDecimals = tokenXInfo?.decimals;
      decodedTx.tokenYDecimals = tokenYInfo?.decimals;
      decodedTx.tokenXPrice = tokenXInfo?.price;
      decodedTx.tokenYPrice = tokenYInfo?.price;
      decodedTx.solPrice = solPrice;
      // Process for all followers using the transaction queue
      await processForFollowers(userAddress, decodedTx, bot, txQueue);
    }
  } catch (error) {
    console.error(`Error processing transaction :`, error);
  }
}

/**
 * Process a Meteora action for all followers of a trader
 */
async function processForFollowers(
  traderAddress: string,
  decodedTx: any,
  bot: Telegraf,
  txQueue: TransactionQueue
): Promise<void> {
  try {
    if (CONFIG.USE_SUPABASE !== 'true') {
      return;
    }

    const supabase = getSupabaseClient();

    // Get all followers of this trader
    const { data, error } = await supabase
      .from('tracked_traders')
      .select('*, users!inner(id, telegram_id)')
      .eq('address', traderAddress)
      .eq('is_active', true);

    if (error) {
      console.error('Error getting users following trader:', error);
      return;
    }

    if (!data || data.length === 0) {
      return;
    }

    // Process for all followers, not just the first one
    for (const follower of data) {
      const userId = follower.users.id;
      const telegramId = follower.users.telegram_id;
      const maxLpAmount = follower.max_lp_amount;
      const traderName = follower.name;
      let modifiedTx = { ...decodedTx };

      // Apply max LP amount if applicable
      if (maxLpAmount && decodedTx.type === 'addLiquidity') {
        let solPrice = decodedTx.solPrice;
        const maxLpAmountUSD = maxLpAmount * solPrice;

        modifiedTx = {
          ...decodedTx,
          maxLpAmount,
          maxLpAmountUSD,
        };
      }

      // Add to queue with better logging
      const jobId = await txQueue.addToQueue(userId, 'LIQUIDITY_ACTION', {
        decodedTx: modifiedTx,
        traderAddress,
        telegramId,
        userId,
        txSignature: decodedTx.signature,
        originalPositionAddress: decodedTx.positionAddress || null,
        traderName: traderName || 'Unknown Trader',
      });

      // Set up notification for when the job completes
      await txQueue.onJobUpdate(jobId, async job => {
        if (job.status === 'completed' && job.result?.txSignature) {
          if (typeof job.result.txSignature !== 'string' || job.result.txSignature.length < 40) {
            console.error(`Invalid transaction signature received: ${job.result.txSignature}`);
            return;
          }

          await sendCompletionNotification(
            bot,
            telegramId,
            job.result.txSignature,
            modifiedTx,
            traderName,
            traderAddress,
            job.payload?.userId
          );
        } else if (job.status === 'failed') {
          console.error(`Job ${jobId} failed:`, job.error);
        }
      });
    }
  } catch (error) {
    console.error('Error processing Meteora action for followers:', error);
  }
}

/**
 * Send notification when a transaction is complete
 */
export async function sendCompletionNotification(
  bot: Telegraf,
  telegramId: string,
  txSignature: string,
  decodedTx: any,
  traderName: string,
  traderAddress: string,
  userId?: string
): Promise<void> {
  try {
    // Validate inputs to prevent errors
    if (!bot || !telegramId || !txSignature || !decodedTx) {
      console.error('Missing required parameters for notification', {
        hasTelegramId: !!telegramId,
        hasTxSignature: !!txSignature,
        hasDecodedTx: !!decodedTx,
      });
      return;
    }

    const tokenXSymbol = decodedTx.tokenXSymbol || 'Token X';
    const tokenYSymbol = decodedTx.tokenYSymbol || 'Token Y';
    const actionType = decodedTx.type === 'addLiquidity' ? 'Added Liquidity' : 'Removed Liquidity';

    // Construct message based on transaction type
    let amountText = '';
    if (decodedTx.type === 'addLiquidity' && decodedTx.tokenXDecimals && decodedTx.tokenYDecimals) {
      if (userId) {
        try {
          const { getOrCreateUser } = require('../services/userService');
          const user = await getOrCreateUser({ from: { id: parseInt(telegramId) } });
          
          if (user?.wallet_address) {
            const userAmounts = await getUserLiquidityAmountsFromTx(
              txSignature,
              user.wallet_address,
              decodedTx.tokenXMint || '',
              decodedTx.tokenYMint || ''
            );

            if (userAmounts) {
              amountText = `${userAmounts.tokenXAmount.toFixed(3)} ${tokenXSymbol}, ${userAmounts.tokenYAmount.toFixed(3)} ${tokenYSymbol}`;
            } else {
              // Fallback to trader amounts if user amounts can't be retrieved
              const tokenXAmount = decodedTx.tokenXAmount / 10 ** decodedTx.tokenXDecimals;
              const tokenYAmount = decodedTx.tokenYAmount / 10 ** decodedTx.tokenYDecimals;
              amountText = `${tokenXAmount.toFixed(3)} ${tokenXSymbol}, ${tokenYAmount.toFixed(3)} ${tokenYSymbol}`;
            }
          }
        } catch (error) {
          console.error('Error fetching user amounts, using fallback:', error);
          const tokenXAmount = decodedTx.tokenXAmount / 10 ** decodedTx.tokenXDecimals;
          const tokenYAmount = decodedTx.tokenYAmount / 10 ** decodedTx.tokenYDecimals;
          amountText = `${tokenXAmount.toFixed(3)} ${tokenXSymbol}, ${tokenYAmount.toFixed(3)} ${tokenYSymbol}`;
        }
      } else {
        const tokenXAmount = decodedTx.tokenXAmount / 10 ** decodedTx.tokenXDecimals;
        const tokenYAmount = decodedTx.tokenYAmount / 10 ** decodedTx.tokenYDecimals;
        amountText = `${tokenXAmount.toFixed(3)} ${tokenXSymbol}, ${tokenYAmount.toFixed(3)} ${tokenYSymbol}`;
      }
    }

    let strategyType = 'Spot';
    if (decodedTx?.strategy) {
      const lower = Object.keys(decodedTx.strategy.strategyType)[0];
      if (lower?.includes('spot')) {
        strategyType = 'Spot';
      } else if (lower?.includes('bidask')) {
        strategyType = 'BidAsk';
      } else if (lower?.includes('curve')) {
        strategyType = 'Curve';
      }
    }

    // Build token exploration links
    const tokenXMint = decodedTx.tokenXMint || '';
    const dexscreenerLink = tokenXMint ? `https://dexscreener.com/solana/${tokenXMint}` : '#';
    const gmgnLink = tokenXMint ? `https://gmgn.ai/sol/token/${tokenXMint}` : '#';
    const birdeyeLink = tokenXMint ? `https://birdeye.so/token/${tokenXMint}` : '#';

    // Format the transaction info
    const txInfo = `🔗 *Tx:* ${shortenTxHashWithLink(txSignature)}`;

    // Build the notification message
    let message = '';
    if (decodedTx.type === 'addLiquidity') {
      message = `
🤖 *LP Added* — Copied from *${traderName}*
      
🔁 *Action:* ${actionType}
🧪 *Strategy:* ${strategyType}
🔁 *Pair:* ${tokenXSymbol}-${tokenYSymbol}
💰 *Amount:* ${amountText}
      
👤 *Trader:* ${traderName} (${shortenAddressWithLink(traderAddress)})  
${txInfo}
      
[DEXSCREENER](${dexscreenerLink}) • [GMGN](${gmgnLink}) • [BIRDEYE](${birdeyeLink})
      `;
    } else {
      message = `
🤖 *LP Removed* — Copied from *${traderName}*
      
📈 *Action:* ${actionType}
🔁 *Pair:* ${tokenXSymbol}-${tokenYSymbol}
💰 *Amount:* ${decodedTx.bpsToRemove / 100 == 100 ? '100% Removed & Closed Position' : `${decodedTx.bpsToRemove / 100}%`} Removed
      
👤 *Trader:* ${traderName} (${shortenAddressWithLink(traderAddress)}) 
${txInfo}
      
[DEXSCREENER](${dexscreenerLink}) • [GMGN](${gmgnLink}) • [BIRDEYE](${birdeyeLink})
      `;
    }

    // Add transaction link button
    const inlineKeyboard = {
      inline_keyboard: [
        [{ text: '🔍 View Transaction', url: `https://solscan.io/tx/${txSignature}` }],
      ],
    };

    // Send notification to user
    bot.telegram
      .sendMessage(telegramId, message, {
        parse_mode: 'Markdown',
        link_preview_options: { is_disabled: true },
        reply_markup: inlineKeyboard,
      })
      .then(() => {})
      .catch(err => {
        console.error(`Error sending notification to user ${telegramId}:`, err);
        // Try sending a simplified message as fallback
        try {
          const simpleMessage = `Transaction completed: ${actionType} for ${tokenXSymbol}-${tokenYSymbol}. View at https://solscan.io/tx/${txSignature}`;
          bot.telegram
            .sendMessage(telegramId, simpleMessage)
            .catch(e => console.error('Even simplified message failed:', e));
        } catch (e) {
          console.error('Failed to send even the simplified message:', e);
        }
      });
  } catch (error) {
    console.error('Error in sendCompletionNotification:', error);
    // Try a final desperate fallback
    try {
      bot.telegram
        .sendMessage(telegramId, `Transaction completed: ${txSignature}`)
        .catch(e => console.error('Final fallback notification failed:', e));
    } catch (e) {
      console.error('All notification attempts failed:', e);
    }
  }
}

async function getTokenSentForMint(
  connection: Connection,
  txSignature: string,
  sender: PublicKey,
  mint: string // Use 'So11111111111111111111111111111111111111112' for SOL
): Promise<number> {
  const MAX_RETRIES = 3;
  const RETRY_DELAY = 1000; // 1 second

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const txDetails: ParsedTransactionWithMeta | null = await connection.getParsedTransaction(
        txSignature,
        {
          commitment: 'confirmed',
          maxSupportedTransactionVersion: 0,
        }
      );

      if (!txDetails || !txDetails.meta || !txDetails.transaction.message.accountKeys) {
        if (attempt === MAX_RETRIES - 1) {
          throw new Error('Transaction not found or missing metadata after all retries.');
        }
        console.warn(`Attempt ${attempt + 1}: Transaction metadata not yet available, retrying in ${RETRY_DELAY}ms...`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
        continue;
      }

      // === Native SOL ===
      if (mint === 'So11111111111111111111111111111111111111112') {
        const { preBalances, postBalances } = txDetails.meta;
        const accountKeys = txDetails.transaction.message.accountKeys;

        for (let i = 0; i < accountKeys.length; i++) {
          const key = accountKeys[i];
          if (key.pubkey.toBase58() === sender.toBase58()) {
            const solDelta = (preBalances[i] - postBalances[i]) / 1e9; // Note: pre - post for sent amount
            return solDelta > 0 ? solDelta : 0;
          }
        }

        return 0;
      }

      // === SPL Token ===
      const { preTokenBalances, postTokenBalances } = txDetails.meta;
      if (!postTokenBalances || !preTokenBalances) return 0;

      for (let i = 0; i < postTokenBalances.length; i++) {
        const pre = preTokenBalances[i];
        const post = postTokenBalances[i];

        if (!pre || !post) continue;
        if (post.owner !== sender.toBase58()) continue;
        if (post.mint !== mint) continue;

        const preAmount = pre.uiTokenAmount.uiAmount ?? 0;
        const postAmount = post.uiTokenAmount.uiAmount ?? 0;
        const delta = preAmount - postAmount; // Note: pre - post for sent amount

        if (delta > 0) {
          return delta;
        }
      }

      return 0;
    } catch (error) {
      if (attempt === MAX_RETRIES - 1) {
        console.error(`Failed to get token sent amount after ${MAX_RETRIES} attempts:`, error);
        throw error;
      }
      console.warn(`Attempt ${attempt + 1} failed, retrying in ${RETRY_DELAY}ms...`, error);
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
    }
  }

  return 0;
}

async function getUserLiquidityAmountsFromTx(
  txSignature: string,
  userWallet: string,
  tokenXMint: string,
  tokenYMint: string
): Promise<{ tokenXAmount: number; tokenYAmount: number } | null> {
  try {
    const connection = getHeliusConnection();
    const userPublicKey = new PublicKey(userWallet);
    const REFUNDABLE_RENT_FEE = 0.05704; // SOL refundable rent fee to exclude

    // Use the new function to get token amounts sent (for liquidity provision)
    const [tokenXAmount, tokenYAmount] = await Promise.all([
      getTokenSentForMint(connection, txSignature, userPublicKey, tokenXMint),
      getTokenSentForMint(connection, txSignature, userPublicKey, tokenYMint)
    ]);

    // Adjust amounts to exclude refundable rent fee for SOL transactions
    let adjustedTokenXAmount = tokenXAmount;
    let adjustedTokenYAmount = tokenYAmount;

    // If tokenX is SOL (wrapped SOL mint), subtract the rent fee
    if (tokenXMint === 'So11111111111111111111111111111111111111112' && tokenXAmount > REFUNDABLE_RENT_FEE) {
      adjustedTokenXAmount = Math.max(0, tokenXAmount - REFUNDABLE_RENT_FEE);
    }

    // If tokenY is SOL (wrapped SOL mint), subtract the rent fee
    if (tokenYMint === 'So11111111111111111111111111111111111111112' && tokenYAmount > REFUNDABLE_RENT_FEE) {
      adjustedTokenYAmount = Math.max(0, tokenYAmount - REFUNDABLE_RENT_FEE);
    }

    return { tokenXAmount: adjustedTokenXAmount, tokenYAmount: adjustedTokenYAmount };
  } catch (error) {
    console.error('Error fetching user liquidity amounts from transaction:', error);
    return null;
  }
}

export async function handleHeliusWebhook(
  req: Request,
  res: Response,
  bot: Telegraf
): Promise<void> {
  try {
    if (req.headers['x-webhook-token'] !== CONFIG.WEBHOOK_SECRET) {
      console.warn('Invalid webhook token');
      res.status(401).send('Unauthorized');
      return;
    }
    if (!req.body) {
      console.error('Invalid webhook payload');
      res.status(400).send('Invalid payload');
      return;
    }

    // Send response immediately to avoid timeout
    res.status(200).send('Received');

    // Process transactions asynchronously
    processHeliusTransactions(req.body, bot).catch(error => {
      console.error('Error processing Helius webhook:', error);
    });
  } catch (error) {
    console.error('Error in Helius webhook handler:', error);
    res.status(500).send('Internal server error');
  }
}

export function generateHeliusWebhookUrl(
  webhookUrl: string,
  addresses: string[],
  apiKey: string
): string {
  const accountAddresses = addresses.join(',');
  const encodedWebhookUrl = encodeURIComponent(webhookUrl);

  return (
    `https://api.helius.xyz/v0/webhooks?api-key=${apiKey}&` +
    `webhook_url=${encodedWebhookUrl}&` +
    `account_addresses=${accountAddresses}&` +
    `transaction_types=ANY`
  );
}

export default {
  handleHeliusWebhook,
  generateHeliusWebhookUrl,
};
