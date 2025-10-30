import {
  PublicKey,
  VersionedTransaction,
  TransactionMessage,
  TransactionInstruction,
  AddressLookupTableAccount,
  // SystemProgram,
  ComputeBudgetProgram,
  SystemProgram,
} from '@solana/web3.js';
import axios from 'axios';
// import { JitoJsonRpcClient } from 'jito-js-rpc';
import { sendJupiterTransaction } from '../solana/transaction';
import { getTradeSettingsByWalletAddress } from '../services/userService';
import { getHeliusConnection, getHeliusSDK } from '../solana/connection';
import { CONFIG } from '../configs/config';

// Jupiter API base URL (paid API)
const JUPITER_API_BASE = 'https://api.jup.ag/swap/v1';

// Get Jupiter API key from environment variables
const JUPITER_API_KEY = CONFIG.JUPITER_API_KEY || '';

// Default axios headers for Jupiter API
const jupiterHeaders = {
  'Content-Type': 'application/json',
  'x-api-key': JUPITER_API_KEY,
};

/**
 * Interface for swap parameters
 */
interface SwapParams {
  inputToken: string; // Input token mint address
  outputToken: string; // Output token mint address
  amount: number; // Amount of input token (in native units)
  slippageBps: number; // Slippage in basis points (1% = 100 bps)
  wallet: PublicKey;
  priorityFee?: number;
  usingHelius?: boolean; // Optional priority fee in microlamports
  broadcastCallback?: (signature: string) => Promise<void>; // Callback for when the transaction is broadcast
}

/**
 * Interface for quote parameters sent to Jupiter API
 */
interface QuoteParams {
  inputMint: string;
  outputMint: string;
  amount: string;
  slippageBps: number;
  platformFeeBps?: number;
  onlyDirectRoutes?: boolean;
  asLegacyTransaction?: boolean;
}

/**
 * Interface for the swap result
 */
interface SwapResult {
  success: boolean;
  transactionSignature?: string;
  outputAmount?: string;
  inputAmount?: string;
  error?: string;
  feePaid?: number;
  performanceMetrics?: {
    broadcastTime?: number;
    confirmationTime?: number;
    totalTime?: number;
  };
}

/**
 * Get a swap quote from Jupiter
 * @param params Quote parameters
 * @returns Quote response from Jupiter
 */
async function getJupiterQuote(params: QuoteParams): Promise<any> {
  try {
    const queryParams = new URLSearchParams({
      inputMint: params.inputMint,
      outputMint: params.outputMint,
      amount: params.amount,
      slippageBps: params.slippageBps.toString(),
    });

    if (params.onlyDirectRoutes) {
      queryParams.append('onlyDirectRoutes', 'true');
    }

    const response = await axios.get(`${JUPITER_API_BASE}/quote?${queryParams}`, {
      headers: jupiterHeaders,
    });
    return response.data;
  } catch (error) {
    console.error('Error getting Jupiter quote:', error);
    throw error;
  }
}
function getUniqueAccountKeys(instructions: TransactionInstruction[]): PublicKey[] {
  const keySet = new Set<string>();

  instructions.forEach((ix) => {
    ix.keys.forEach((key) => {
      keySet.add(key.pubkey.toString());
    });
    keySet.add(ix.programId.toString());
  });

  return [...keySet].map((keyStr) => new PublicKey(keyStr));
}

/**
 * Execute a token swap using Jupiter
 * @param params Swap parameters
 * @returns Result of the swap operation
 */
export async function swapWithJupiter(params: SwapParams): Promise<SwapResult> {
  try {
    const tipAddresses = [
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
    const quoteResponse = await getJupiterQuote({
      inputMint: params.inputToken,
      outputMint: params.outputToken,
      amount: params.amount.toString(),
      slippageBps: params.slippageBps,
      platformFeeBps: 0, // No platform fee
      onlyDirectRoutes: true,
      asLegacyTransaction: false,
    });

    const connection = getHeliusConnection();
    const instructions = await (
      await fetch('https://lite-api.jup.ag/swap/v1/swap-instructions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          quoteResponse,
          userPublicKey: params.wallet,
        }),
      })
    ).json();

    if (instructions.error) {
      throw new Error('Failed to get swap instructions: ' + instructions.error);
    }

    const {
      setupInstructions, // Setup missing ATA for the users.
      swapInstruction: swapInstructionPayload, // The actual swap instruction.
      cleanupInstruction, // Unwrap the SOL if `wrapAndUnwrapSol = true`.
      addressLookupTableAddresses, // The lookup table addresses that you can use if you are using versioned transaction.
    } = instructions;

    const deserializeInstruction = (instruction: any) => {
      return new TransactionInstruction({
        programId: new PublicKey(instruction.programId),
        keys: instruction.accounts.map((key: any) => ({
          pubkey: new PublicKey(key.pubkey),
          isSigner: key.isSigner,
          isWritable: key.isWritable,
        })),
        data: Buffer.from(instruction.data, 'base64'),
      });
    };

    const getAddressLookupTableAccounts = async (
      keys: string[]
    ): Promise<AddressLookupTableAccount[]> => {
      const addressLookupTableAccountInfos = await connection.getMultipleAccountsInfo(
        keys.map(key => new PublicKey(key))
      );

      return addressLookupTableAccountInfos.reduce((acc, accountInfo, index) => {
        const addressLookupTableAddress = keys[index];
        if (accountInfo) {
          const addressLookupTableAccount = new AddressLookupTableAccount({
            key: new PublicKey(addressLookupTableAddress),
            state: AddressLookupTableAccount.deserialize(accountInfo.data),
          });
          acc.push(addressLookupTableAccount);
        }

        return acc;
      }, new Array<AddressLookupTableAccount>());
    };

    const addressLookupTableAccounts: AddressLookupTableAccount[] = [];

    addressLookupTableAccounts.push(
      ...(await getAddressLookupTableAccounts(addressLookupTableAddresses))
    );

    let messageV0WithTip;
    const blockhash = (await connection.getLatestBlockhash()).blockhash;

    const tradeSettings = await getTradeSettingsByWalletAddress(params.wallet.toString());
    const isFastRpc = tradeSettings.is_fast_rpc || false;
    if (isFastRpc) {
      const NOZOMI_TIP = new PublicKey(
        tipAddresses[Math.floor(Math.random() * tipAddresses.length)]
      );
      const MIN_TIP_AMOUNT = 1_000_000;
      const nizomiTip = SystemProgram.transfer({
        fromPubkey: params.wallet,
        toPubkey: NOZOMI_TIP,
        lamports: MIN_TIP_AMOUNT,
      });
      messageV0WithTip = new TransactionMessage({
        payerKey: params.wallet,
        recentBlockhash: blockhash,
        instructions: [
          nizomiTip,
          ...setupInstructions.map(deserializeInstruction),
          deserializeInstruction(swapInstructionPayload),
          deserializeInstruction(cleanupInstruction),
        ],
      }).compileToV0Message(addressLookupTableAccounts);
    } else {
      const helius = getHeliusSDK();
      const allInstructions = [
        ...setupInstructions.map(deserializeInstruction),
        deserializeInstruction(swapInstructionPayload),
        deserializeInstruction(cleanupInstruction),
      ];
      
      const accountKeys = getUniqueAccountKeys(allInstructions);
      const response = await helius.rpc.getPriorityFeeEstimate({
        accountKeys: accountKeys.length > 0 ? accountKeys.map(key => key.toString()) : ['LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo'],
        options: {
          recommended: true,
        },
      });
      console.log(accountKeys.map(key => key.toString()));
      const recommendedCUPrice = response.priorityFeeEstimate;
      const scaledFee = Math.floor(recommendedCUPrice * 2);

      const priorityFeeIx = ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: scaledFee,
      });
      messageV0WithTip = new TransactionMessage({
        payerKey: params.wallet,
        recentBlockhash: blockhash,
        instructions: [
          priorityFeeIx,
          ...setupInstructions.map(deserializeInstruction),
          deserializeInstruction(swapInstructionPayload),
          deserializeInstruction(cleanupInstruction),
        ],
      }).compileToV0Message(addressLookupTableAccounts);
    }

    const vTxWithTip = new VersionedTransaction(messageV0WithTip);
    const base64TxWithTip = Buffer.from(vTxWithTip.serialize()).toString('base64');

    const transactionBuffer = Buffer.from(base64TxWithTip, 'base64');
    const transaction = VersionedTransaction.deserialize(transactionBuffer);

    const { signature } = await sendJupiterTransaction(
      transaction,
      params.wallet,
      isFastRpc,
      params.broadcastCallback
    );

    return {
      success: true,
      transactionSignature: signature!,
      inputAmount: quoteResponse.inputAmount,
      outputAmount: quoteResponse.outAmount,
    };
  } catch (error: any) {
    console.error('Error executing Jupiter swap:', error);

    // Handle and format error for better user feedback
    let errorMessage = 'Unknown error during swap';

    if (error.response && error.response.data) {
      errorMessage = `API Error: ${JSON.stringify(error.response.data)}`;
    } else if (error.message) {
      errorMessage = error.message;
    }

    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Get the price impact for a swap (as a percentage)
 * @param inputAmount Amount of input token
 * @param inputTokenPrice Price of input token in USD
 * @param outputAmount Amount of output token
 * @param outputTokenPrice Price of output token in USD
 * @returns Price impact as a percentage
 */
export function calculatePriceImpact(
  inputAmount: number,
  inputTokenPrice: number,
  outputAmount: number,
  outputTokenPrice: number
): number {
  const inputValueUsd = inputAmount * inputTokenPrice;
  const outputValueUsd = outputAmount * outputTokenPrice;

  if (inputValueUsd === 0) return 0;

  const priceImpact = ((inputValueUsd - outputValueUsd) / inputValueUsd) * 100;
  return Math.max(0, priceImpact); // Ensure we don't return negative values
}

/**
 * Get a quote without executing the swap
 * @param params Swap parameters
 * @returns Quote information if successful
 */
export async function getSwapQuote(
  params: Omit<SwapParams, 'wallet' | 'connection'>
): Promise<any> {
  try {
    console.log(
      `Getting swap quote: ${params.amount} of ${params.inputToken} to ${params.outputToken}`
    );

    // Use the paid API with headers
    const response = await axios.get(`${JUPITER_API_BASE}/quote`, {
      params: {
        inputMint: params.inputToken,
        outputMint: params.outputToken,
        amount: params.amount.toString(),
        slippageBps: params.slippageBps.toString(),
      },
      headers: jupiterHeaders,
    });

    const quoteResponse = response.data;

    // Make sure priceImpactPct is a number or default to 0
    let priceImpactPct = 0;
    if (quoteResponse.priceImpactPct !== undefined) {
      // Convert to number if it's a string
      priceImpactPct =
        typeof quoteResponse.priceImpactPct === 'string'
          ? parseFloat(quoteResponse.priceImpactPct)
          : Number(quoteResponse.priceImpactPct);

      // If NaN after conversion, default to 0
      if (isNaN(priceImpactPct)) priceImpactPct = 0;
    }

    return {
      success: true,
      inputAmount: quoteResponse.inAmount || quoteResponse.inputAmount,
      outputAmount: quoteResponse.outAmount || quoteResponse.outputAmount,
      routes: quoteResponse.routePlan || quoteResponse.routes,
      priceImpactPct: priceImpactPct,
      otherAmountThreshold: quoteResponse.otherAmountThreshold,
    };
  } catch (error: any) {
    console.error('Error getting swap quote:', error);
    let errorMessage = 'Unknown error getting quote';

    if (error.response && error.response.data) {
      errorMessage = `API Error: ${JSON.stringify(error.response.data)}`;
    } else if (error.message) {
      errorMessage = error.message;
    }

    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Get all routes for a swap
 * @param params Swap parameters
 * @returns Available routes for the swap
 */
export async function getSwapRoutes(
  params: Omit<SwapParams, 'wallet' | 'connection'>
): Promise<any> {
  try {
    const routesResponse = await axios.get(`${JUPITER_API_BASE}/quote/routes`, {
      params: {
        inputMint: params.inputToken,
        outputMint: params.outputToken,
        amount: params.amount.toString(),
        slippageBps: params.slippageBps.toString(),
      },
      headers: jupiterHeaders,
    });

    return {
      success: true,
      routes: routesResponse.data.routes,
    };
  } catch (error: any) {
    console.error('Error getting swap routes:', error);
    return {
      success: false,
      error: error.message || 'Unknown error getting routes',
    };
  }
}

export default {
  swapWithJupiter,
  getSwapQuote,
  getSwapRoutes,
  calculatePriceImpact,
};
