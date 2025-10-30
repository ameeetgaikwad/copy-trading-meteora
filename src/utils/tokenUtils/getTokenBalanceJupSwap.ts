import { Connection, PublicKey, ParsedTransactionWithMeta } from '@solana/web3.js';

export async function getTokenReceivedForMint(
  connection: Connection,
  txSignature: string,
  recipient: PublicKey,
  mint: string // Use 'So11111111111111111111111111111111111111112' for SOL
): Promise<number> {
  const MAX_RETRIES = 3;
  const RETRY_DELAY = 1000; // 2 seconds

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
          if (key.pubkey.toBase58() === recipient.toBase58()) {
            const solDelta = (postBalances[i] - preBalances[i]) / 1e9;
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
        if (post.owner !== recipient.toBase58()) continue;
        if (post.mint !== mint) continue;

        const preAmount = pre.uiTokenAmount.uiAmount ?? 0;
        const postAmount = post.uiTokenAmount.uiAmount ?? 0;
        const delta = postAmount - preAmount;

        if (delta > 0) {
          return delta;
        }
      }

      return 0;
    } catch (error) {
      if (attempt === MAX_RETRIES - 1) {
        console.error(`Failed to get token balance after ${MAX_RETRIES} attempts:`, error);
        throw error;
      }
      console.warn(`Attempt ${attempt + 1} failed, retrying in ${RETRY_DELAY}ms...`, error);
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
    }
  }

  return 0;
}
