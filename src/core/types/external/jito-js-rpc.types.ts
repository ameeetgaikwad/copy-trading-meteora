/**
 * Jito JS RPC Type Definitions
 * Type definitions for jito-js-rpc module
 */

declare module 'jito-js-rpc' {
  export class JitoJsonRpcClient {
    constructor(url: string, auth: string);
    
    /**
     * Get a random tip account for MEV bundles
     */
    getRandomTipAccount(): Promise<string>;
    
    /**
     * Send transactions to Jito
     * @param transactions Array of serialized transactions
     * @param simulate Whether to simulate the transaction
     */
    sendTxn(
      transactions: any[], 
      simulate?: boolean
    ): Promise<{
      result: string;
      error?: any;
    }>;
  }
}

