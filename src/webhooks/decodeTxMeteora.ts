import { BorshCoder } from '@project-serum/anchor';
import * as IDL from '../configs/idl/idl.json';

// Meteora DLMM program ID
const METEORA_PROGRAM_ID = 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo';

// Initialize the coder with Meteora IDL
//@ts-ignore
const coder = new BorshCoder(IDL);
// Strategy type enum mapping
export enum StrategyType {
  SpotOneSide = 0,
  CurveOneSide = 1,
  BidAskOneSide = 2,
  SpotBalanced = 3,
  CurveBalanced = 4,
  BidAskBalanced = 5,
  SpotImBalanced = 6,
  CurveImBalanced = 7,
  BidAskImBalanced = 8,
}

// Transaction type enum
export enum TransactionType {
  AddLiquidity = 'addLiquidity',
  RemoveLiquidity = 'removeLiquidity',
  Unknown = 'unknown',
}

// Type definitions for token balance data from Helius webhook
interface TokenAmount {
  amount: string;
  decimals: number;
  uiAmount: number;
  uiAmountString: string;
}

interface TokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId: string;
  uiTokenAmount: TokenAmount;
}

/**
 * Decode Meteora instruction data
 */
export function decodeMeteoraInstruction(data: string): any {
  try {
    // Use BorshCoder to decode the instruction
    const decoded = coder.instruction.decode(data, 'base58');
    return decoded;
  } catch (error) {
    console.error('Error decoding instruction:', error);
    return null;
  }
}

/**
 * Process Meteora transaction from Helius webhook data
 */
export async function decodeTxMeteora(tx: any): Promise<any> {
  try {
    // Extract signature
    let signature = '';
    if (tx.signature) {
      signature = tx.signature;
    } else if (tx.transaction?.signatures && tx.transaction.signatures.length > 0) {
      signature = tx.transaction.signatures[0];
    }

    if (!signature) {
      console.error('No transaction signature found in Helius webhook data');
      return null;
    }

    // Extract transaction details directly from Helius data
    const result = {
      signature,
      slot: tx.slot || 0,
      blockTime: tx.blockTime || null,
      fee: tx.fee || 0,
      status: tx.err ? 'Failed' : 'Success',
      type: TransactionType.Unknown,
    };

    // Extract transaction data directly from Helius webhook
    const transaction = tx.transaction;
    if (!transaction || !transaction.message) {
      console.error('Invalid transaction data in Helius webhook');
      return null;
    }

    // Find Meteora program instructions
    const message = transaction.message;
    let accountKeys: string[] = [];
    let instructions: any[] = [];

    // Extract account keys
    if (message.accountKeys) {
      accountKeys = message.accountKeys;
    } else if (message.staticAccountKeys) {
      accountKeys = message.staticAccountKeys;
    }

    // Extract instructions
    if (message.instructions) {
      instructions = message.instructions;
    } else {
      console.error('No instructions found in transaction');
      return result;
    }

    // Find Meteora instructions
    let meteoraInstructions: {
      index: number;
      data: string;
      programId: string;
      accounts: number[];
    }[] = [];

    instructions.forEach((ix, index) => {
      // Get the program ID for this instruction
      const programId = accountKeys[ix.programIdIndex];

      if (programId === METEORA_PROGRAM_ID) {
        meteoraInstructions.push({
          index,
          data: ix.data,
          programId,
          accounts: ix.accounts,
        });
      }
    });

    // Process Meteora instructions
    if (meteoraInstructions.length > 0) {
      // Try to decode each instruction
      for (const ix of meteoraInstructions) {
        const decoded = decodeMeteoraInstruction(ix.data);

        if (decoded) {
          // Extract instruction name and determine transaction type
          if (decoded.name.includes('addLiquidity')) {
            result.type = TransactionType.AddLiquidity;

            // Extract token mints and amounts from decoded data
            if (decoded.data && decoded.data.liquidityParameter) {
              const liquidityParam = decoded.data.liquidityParameter;

              // Get token mints from accounts
              const accounts = ix.accounts.map((idx: number) => accountKeys[idx]);
              const tokenXMint = accounts[7]; // Token X Mint
              const tokenYMint = accounts[8]; // Token Y Mint
              const liquidityProvider = accounts[9]; // User wallet

              // Extract amounts
              let tokenXAmount = '0';
              let tokenYAmount = '0';

              if (liquidityParam.amountX) {
                tokenXAmount = liquidityParam.amountX.toString();
              }

              if (liquidityParam.amountY) {
                tokenYAmount = liquidityParam.amountY.toString();
              }

              // Return decoded transaction data
              return {
                ...result,
                tokenXMint,
                tokenYMint,
                tokenXAmount,
                tokenYAmount,
                liquidityProvider,
                feePayer: liquidityProvider,
                pairAddress: accounts[1], // LB Pair address
                // Add strategy parameters if available
                ...(liquidityParam.strategyParameters && {
                  strategyParameters: liquidityParam.strategyParameters,
                }),
                ...(liquidityParam.activeId && {
                  activeId: liquidityParam.activeId,
                }),
              };
            }

            break;
          } else if (decoded.name.includes('removeLiquidity')) {
            result.type = TransactionType.RemoveLiquidity;

            // Extract token information from accounts
            const accounts = ix.accounts.map((idx: number) => accountKeys[idx]);
            const tokenXMint = accounts[7]; // Token X Mint
            const tokenYMint = accounts[8]; // Token Y Mint
            const liquidityProvider = accounts[9]; // User wallet

            // Process token balance changes to determine amounts received
            const tokenReceived: any = {};

            // Extract token balances from Helius data if available
            if (tx.meta?.postTokenBalances && tx.meta?.preTokenBalances) {
              // Find token balances for the user's accounts
              const userTokenX = accounts[3]; // User Token X Account
              const userTokenY = accounts[4]; // User Token Y Account

              // Get balance changes
              const getBalanceChange = (accountAddress: string) => {
                const preBalance = tx.meta?.preTokenBalances?.find(
                  (b: TokenBalance) => accountKeys[b.accountIndex] === accountAddress
                );

                const postBalance = tx.meta?.postTokenBalances?.find(
                  (b: TokenBalance) => accountKeys[b.accountIndex] === accountAddress
                );

                if (preBalance && postBalance) {
                  const pre =
                    Number(preBalance.uiTokenAmount.amount) /
                    Math.pow(10, preBalance.uiTokenAmount.decimals);
                  const post =
                    Number(postBalance.uiTokenAmount.amount) /
                    Math.pow(10, postBalance.uiTokenAmount.decimals);
                  return { change: post - pre, decimals: preBalance.uiTokenAmount.decimals };
                }

                return { change: 0, decimals: 0 };
              };

              // Get balance changes for X and Y tokens
              const xChange = getBalanceChange(userTokenX);
              const yChange = getBalanceChange(userTokenY);

              // Only include positive changes (tokens received)
              if (xChange.change > 0) {
                tokenReceived.tokenXAmount = xChange.change.toFixed(xChange.decimals);
              }

              if (yChange.change > 0) {
                tokenReceived.tokenYAmount = yChange.change.toFixed(yChange.decimals);
              }
            }

            // Return decoded transaction data
            return {
              ...result,
              tokenXMint,
              tokenYMint,
              liquidityProvider,
              feePayer: liquidityProvider,
              pairAddress: accounts[1], // LB Pair address
              ...tokenReceived,
              // Add any bin IDs or percentages if present in the decoded data
              ...(decoded.data?.fromBinId && { fromBinId: decoded.data.fromBinId }),
              ...(decoded.data?.toBinId && { toBinId: decoded.data.toBinId }),
              ...(decoded.data?.bpsToRemove && { bpsToRemove: decoded.data.bpsToRemove }),
            };
          }
        }
      }
    }

    // Return basic information if we couldn't decode the transaction
    return result;
  } catch (error) {
    console.error('Error in simplified decodeTxMeteora:', error);
    return null;
  }
}
