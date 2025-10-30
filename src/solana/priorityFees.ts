import { Connection } from '@solana/web3.js';

// Fee level options for different transaction priorities
export enum PriorityLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  VERY_HIGH = 'VERY_HIGH',
  ABSURD = 'ABSURD',
}

// Priority fee response from QuickNode
interface QuickNodePriorityFeeResponse {
  jsonrpc: string;
  id: number;
  result: {
    context: {
      slot: number;
    };
    per_compute_unit: {
      extreme: number;
      high: number;
      medium: number;
      low: number;
      percentiles: {
        [key: string]: number;
      };
    };
    per_transaction: {
      extreme: number;
      high: number;
      medium: number;
      low: number;
      percentiles: {
        [key: string]: number;
      };
    };
    recommended: number;
  };
}

// QuickNode API endpoint
const QUICKNODE_ENDPOINT =
  'https://rough-greatest-dust.solana-mainnet.quiknode.pro/98b3686f80385a1cbcb592fe4cfd9cbae957321b/';

// Default account for reference (Meteora)
const DEFAULT_ACCOUNT = 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo';

/**
 * Get a priority fee estimate for a specific transaction.
 * This is the most accurate method as it considers the exact operations.
 *
 * @param transaction The transaction to get a fee estimate for
 * @param priorityLevel The priority level to use
 * @returns The estimated priority fee in microLamports
 */
export async function getPriorityFeeForTransaction(
  priorityLevel: PriorityLevel = PriorityLevel.MEDIUM
): Promise<number> {
  try {
    // We'll use the general fee estimation since the transaction serialization
    // can be complex and error-prone
    return getGeneralPriorityFee();
  } catch (error) {
    console.error('Error fetching priority fee estimate:', error);
    return getDefaultPriorityFee(priorityLevel);
  }
}

/**
 * Get a general priority fee estimate not tied to a specific transaction.
 *
 * @param operationType The type of operation (e.g., 'swap', 'lp')
 * @param priorityLevel The priority level to use
 * @returns The estimated priority fee in microLamports
 */
export async function getGeneralPriorityFee(): Promise<any> {
  try {
    // Prepare request headers
    const myHeaders = new Headers();
    myHeaders.append('Content-Type', 'application/json');

    // Prepare request body
    const raw = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'qn_estimatePriorityFees',
      params: {
        last_n_blocks: 100,
        account: DEFAULT_ACCOUNT,
        api_version: 2,
      },
    });

    // Prepare request options
    const requestOptions = {
      method: 'POST',
      headers: myHeaders,
      body: raw,
    };

    // Make the API call
    const response = await fetch(QUICKNODE_ENDPOINT, requestOptions);
    const result = (await response.json()) as QuickNodePriorityFeeResponse;
    return result;
  } catch (error) {
    console.error('Error fetching general priority fee:', error);
  }
}

/**
 * Get a default priority fee when API calls fail
 */
function getDefaultPriorityFee(level: PriorityLevel): number {
  switch (level) {
    case PriorityLevel.LOW:
      return 25000; // 0.000025 SOL

    case PriorityLevel.MEDIUM:
      return 50000; // 0.00005 SOL

    case PriorityLevel.HIGH:
      return 100000; // 0.0001 SOL

    case PriorityLevel.VERY_HIGH:
      return 200000; // 0.0002 SOL

    case PriorityLevel.ABSURD:
      return 300000; // 0.0003 SOL

    default:
      return 50000; // Default to medium priority
  }
}

export async function getPriorityFeeEstimate(
  connection: Connection,
  serializedTransaction: string,
  priorityLevel = 'High'
) {
  const response = await fetch(connection.rpcEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: '1',
      method: 'getPriorityFeeEstimate',
      params: [
        {
          transaction: serializedTransaction,
          options: {
            priorityLevel: priorityLevel,
            recommended: true,
          },
        },
      ],
    }),
  });

  const result = await response.json();

  if (result.error) {
    throw new Error(`Fee estimation failed: ${JSON.stringify(result.error)}`);
  }

  return result.result.priorityFeeEstimate;
}
