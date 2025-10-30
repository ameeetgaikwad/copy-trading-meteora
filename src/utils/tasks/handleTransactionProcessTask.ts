import { PublicKey } from '@solana/web3.js';
import { getBot } from '../../bot';
import { getHeliusConnection } from '../../solana/connection';

/**
 * Payload for transaction processing
 */
export interface TransactionProcessPayload {
  signature: string;
  connection: any;
}

/**
 * Handler for processing transactions from webhooks
 */
export async function handleTransactionProcessTask(payload: TransactionProcessPayload) {
  const { signature } = payload;

  try {
    console.log(`Processing transaction in queue: ${signature}`);
    const connection = getHeliusConnection();

    // Get transaction data
    const txData = await connection.getParsedTransaction(signature, {
      maxSupportedTransactionVersion: 0,
      commitment: 'confirmed',
    });

    // Do we have a valid transaction?
    if (!txData) {
      console.log(`No transaction data found for signature: ${signature}`);
      return { success: false, error: 'No transaction data found' };
    }

    // Import required functions
    const { decodeTxMeteora } = require('../../webhooks/decodeTxMeteora');
    const { getSupabaseClient } = require('../../db/supabaseClient');
    const { handleMeteoraLiquidityAction } = require('../../actions/handleMeteoraLiquidityAction');

    // Decode the Meteora transaction
    const decodedTx = await decodeTxMeteora(txData);
    if (!decodedTx) {
      console.log(`Not a Meteora transaction or couldn't decode: ${signature}`);
      return { success: false, error: 'Not a Meteora transaction' };
    }

    // Get all tracked wallets from our database
    const supabase = getSupabaseClient();
    const { data: trackedWallets, error } = await supabase
      .from('tracked_traders')
      .select('user_id, wallet_address')
      .eq('is_active', true);

    if (error) {
      console.error('Error fetching tracked wallets:', error);
      return { success: false, error: 'Error fetching tracked wallets' };
    }

    if (!trackedWallets || trackedWallets.length === 0) {
      console.log('No tracked wallets found');
      return { success: true, message: 'No tracked wallets found' };
    }

    console.log(`Found ${trackedWallets.length} tracked wallets`);

    // Check if this transaction is for any of our tracked wallets
    for (const wallet of trackedWallets) {
      if (decodedTx.walletAddress === wallet.wallet_address) {
        console.log(
          `Transaction is for tracked wallet: ${wallet.wallet_address}, user: ${wallet.user_id}`
        );

        // Get user data
        const { data: userData, error: userError } = await supabase
          .from('users')
          .select('*')
          .eq('id', wallet.user_id)
          .single();

        if (userError || !userData || !userData.wallet_address) {
          console.error(`Error fetching user data for user ${wallet.user_id}:`, userError);
          continue;
        }

        try {
          const telegramId = userData.telegram_id?.toString();
          await handleMeteoraLiquidityAction(
            connection,
            decodedTx,
            wallet.user_id,
            new PublicKey(userData.wallet_address),
            telegramId,
            getBot()
          );
        } catch (walletError) {
          console.error(`Error processing wallet for user ${wallet.user_id}:`, walletError);
        }
      }
    }

    return {
      success: true,
      signature,
      message: 'Transaction processed',
    };
  } catch (error) {
    console.error(`Error processing transaction ${signature}:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      signature,
    };
  }
}
