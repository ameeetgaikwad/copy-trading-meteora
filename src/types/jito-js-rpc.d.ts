declare module 'jito-js-rpc' {
  export class JitoJsonRpcClient {
    constructor(url: string, auth: string);
    
    // Add methods used in the code
    getRandomTipAccount(): Promise<string>;
    sendTxn(transactions: any[], simulate?: boolean): Promise<{
      result: string;
      error?: any;
    }>;
  }
} 