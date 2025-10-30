import {
  Connection,
  Transaction,
  PublicKey,
  Keypair,
  TransactionMessage,
  VersionedTransaction,
  TransactionInstruction,
  ComputeBudgetProgram,
  SystemProgram,
} from '@solana/web3.js';
import {
  getHeliusConnection,
  getHeliusStakedConnection,
} from './connection';
import { signTransaction } from '../services/privyService';
import {
  getPrivyWalletIdFromAddress,
  getTradeSettingsByWalletAddress,
} from '../services/userService';
import { CONFIG } from '../configs/config';
// import { JitoJsonRpcClient } from 'jito-js-rpc';

const ENDPOINTS = [
  'http://pit1.nozomi.temporal.xyz/?c=',
  'http://ewr1.nozomi.temporal.xyz/?c=',
  'http://ams1.nozomi.temporal.xyz/?c=',
  'http://fra2.nozomi.temporal.xyz/?c=',
];

const TIP_ADDRESSES = [
  'TEMPaMeCRFAS9EKF53Jd6KpHxgL47uWLcpFArU1Fanq',
  'noz3jAjPiHuBPqiSPkkugaJDkJscPuRhYnSpbi8UvC4',
  'noz3str9KXfpKknefHji8L1mPgimezaiUyCHYMDv1GE',
  'noz6uoYCDijhu1V7cutCpwxNiSovEwLdRHPwmgCGDNo',
  'noz9EPNcT7WH6Sou3sr3GGjHQYVkN3DNirpbvDkv9YJ',
  'nozc5yT15LazbLTFVZzoNZCwjh3yUtW86LoUyqsBu4L',
  'nozFrhfnNGoyqwVuwPAW4aaGqempx4PU6g6D9CJMv7Z',
  'nozievPk7HyK1Rqy1MPJwVQ7qQg2QoJGyP71oeDwbsu',
  'noznbgwYnBLDHu8wcQVCEw6kDrXkPdKkydGJGNXGvL7',
  'nozNVWs5N8mgzuD3qigrCG2UoKxZttxzZ85pvAQVrbP',
  'nozpEGbwx4BcGp6pvEdAh1JoC2CQGZdU6HbNP1v2p6P',
  'nozrhjhkCr3zXT3BiT4WCodYCUFeQvcdUkM7MqhKqge',
  'nozrwQtWhEdrA6W8dkbt9gnUaMs52PdAv5byipnadq3',
  'nozUacTVWub3cL4mJmGCYjKZTnE9RbdY5AP46iQgbPJ',
  'nozWCyTPppJjRuw2fpzDhhWbW355fzosWSzrrMYB1Qk',
  'nozWNju6dY353eMkMqURqwQEoM3SFgEKC6psLCSfUne',
  'nozxNBgWohjR75vdspfxR5H9ceC7XXH99xpxhVGt3Bb',
];

const MAX_RETRIES = 3;
const MIN_TIP_AMOUNT = 1_000_000;
const POLL_TIMEOUT = 10000;
const INITIAL_DELAY = 1000;

async function pollTransactionStatus(
  connection: Connection,
  signature: string,
  timeout: number = POLL_TIMEOUT
): Promise<boolean> {
  const startTime = Date.now();
  while (Date.now() - startTime < timeout) {
    const status = await connection.getSignatureStatus(signature);
    if (status?.value && !status.value.err) return true;
    if (status?.value?.err) {
      console.log('Transaction failed with error:', status.value.err);
      return false;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return false;
}

function getRandomEndpoint(): string {
  return ENDPOINTS[Math.floor(Math.random() * ENDPOINTS.length)] + CONFIG.NOZOMI_API_KEY;
}

function getRandomTipAddress(): PublicKey {
  return new PublicKey(TIP_ADDRESSES[Math.floor(Math.random() * TIP_ADDRESSES.length)]);
}

export function extractAccountKeys(transaction: Transaction): string[] {
  const accountKeys: string[] = [];
  for (const ix of transaction.instructions) {
    for (const key of ix.keys) {
      const pubkeyStr = key.pubkey.toString();
      if (!accountKeys.includes(pubkeyStr)) {
        accountKeys.push(pubkeyStr);
      }
    }
  }
  return accountKeys;
}

function compileInstructions(transaction: Transaction): TransactionInstruction[] {
  return transaction.instructions.map(
    i =>
      new TransactionInstruction({
        keys: i.keys.map(k => ({
          pubkey: new PublicKey(k.pubkey),
          isSigner: k.isSigner,
          isWritable: k.isWritable,
        })),
        programId: new PublicKey(i.programId),
        data: typeof i.data === 'string' ? Buffer.from(i.data, 'base64') : Buffer.from(i.data),
      })
  );
}

async function addNozomiTip(userWallet: PublicKey, instructions: TransactionInstruction[]): Promise<void> {
  const tipInstruction = SystemProgram.transfer({
    fromPubkey: userWallet,
    toPubkey: getRandomTipAddress(),
    lamports: MIN_TIP_AMOUNT,
  });
  instructions.push(tipInstruction);
}

async function addPriorityFee(instructions: TransactionInstruction[]): Promise<void> {
  const priorityFeeIx = ComputeBudgetProgram.setComputeUnitPrice({
    microLamports: 200000,
  });
  instructions.push(priorityFeeIx);
}

async function createVersionedTransaction(
  transaction: Transaction,
  userWallet: PublicKey,
  keyPairSigners?: Keypair
): Promise<VersionedTransaction> {
  const connection = getHeliusConnection();
  const { blockhash } = await connection.getLatestBlockhash();
  const compiledInstructions = compileInstructions(transaction);

  const tradeSettings = await getTradeSettingsByWalletAddress(userWallet.toString());
  const isFastRpc = tradeSettings.is_fast_rpc || false;

  if (isFastRpc && CONFIG.NOZOMI_API_KEY) {
    await addNozomiTip(userWallet, compiledInstructions);
  } else {
    await addPriorityFee(compiledInstructions);
  }

  const messageV0 = new TransactionMessage({
    payerKey: userWallet,
    recentBlockhash: blockhash,
    instructions: compiledInstructions,
  }).compileToV0Message();

  const versionedTx = new VersionedTransaction(messageV0);
  if (keyPairSigners) {
    versionedTx.sign([keyPairSigners]);
  }

  return versionedTx;
}

async function sendTransactionWithRetry(
  serializedTx: Uint8Array,
  isFastRpc: boolean,
  broadcastCallback?: (signature: string) => Promise<void>
): Promise<string | null> {
  const connection = getHeliusConnection();
  const nozomiConnection = new Connection(getRandomEndpoint());
  const heliusStakedConnection = getHeliusStakedConnection();

  let attempt = 0;
  let delay = INITIAL_DELAY;
  let txid: string | null = null;

  while (attempt < MAX_RETRIES) {
    try {
      if (!txid) {
        const targetConnection = isFastRpc ? nozomiConnection : heliusStakedConnection;
        txid = await targetConnection.sendRawTransaction(serializedTx, {
          skipPreflight: true,
          maxRetries: 0,
        });

        if (broadcastCallback && typeof broadcastCallback === 'function') {
          await broadcastCallback(txid);
        }
      }

      const confirmed = await pollTransactionStatus(connection, txid, POLL_TIMEOUT);
      if (confirmed) return txid;

      console.warn(`⏳ TX not confirmed (attempt ${attempt + 1}). Retrying confirmation...`);
    } catch (err) {
      console.warn(`❌ TX send failed (attempt ${attempt + 1}):${(err as Error).message}`);
      txid = null;
    }

    await new Promise(res => setTimeout(res, delay));
    delay *= 2;
    attempt++;
  }

  return null;
}

export async function sendTransactionCentral(
  transaction: Transaction,
  userWallet: PublicKey,
  broadcastCallback?: (signature: string) => Promise<void>,
  keyPairSigners?: Keypair
): Promise<{ signature: string | null }> {
  try {
    const versionedTx = await createVersionedTransaction(transaction, userWallet, keyPairSigners);
    const privyId = await getPrivyWalletIdFromAddress(userWallet.toString());
    const { signedTransaction } = await signTransaction(privyId!, versionedTx);
    const serializedTx = signedTransaction.serialize();

    const tradeSettings = await getTradeSettingsByWalletAddress(userWallet.toString());
    const isFastRpc = tradeSettings.is_fast_rpc || false;

    const signature = await sendTransactionWithRetry(serializedTx, isFastRpc, broadcastCallback);
    return { signature };
  } catch (centralSendError) {
    console.warn('Central send failed:', centralSendError);
    return { signature: null };
  }
}

export async function sendJupiterTransaction(
  transactionWithTip: VersionedTransaction,
  userWallet: PublicKey,
  isFastRpc: boolean,
  broadcastCallback?: (signature: string) => Promise<void>
): Promise<{ signature: string | null }> {
  try {
    const privyId = await getPrivyWalletIdFromAddress(userWallet.toString());
    const { signedTransaction } = await signTransaction(privyId!, transactionWithTip);
    const serializedTx = signedTransaction.serialize();

    const signature = await sendTransactionWithRetry(serializedTx, isFastRpc, broadcastCallback);
    return { signature };
  } catch (jupiterSendError) {
    console.warn('Jupiter send failed:', jupiterSendError);
    return { signature: null };
  }
}
