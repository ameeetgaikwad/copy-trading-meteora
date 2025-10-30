/**
 * Helius SDK Type Definitions
 * Type definitions for helius-sdk module
 */

declare module 'helius-sdk' {
  export type TransactionType = 
    | 'ANY' 
    | 'SWAP' 
    | 'NFT_MINT' 
    | 'NFT_SALE' 
    | 'NFT_LIST' 
    | 'NFT_CANCEL_LIST' 
    | string;
  
  export type WebhookType = 'enhanced' | 'raw' | string;
  
  export interface Webhook {
    id: string;
    webhookURL: string;
    transactionTypes: TransactionType[];
    accountAddresses: string[];
    webhookType: WebhookType;
    authHeader?: Record<string, string>;
    txnStatus?: 'all' | 'success' | 'fail';
  }
  
  export interface CreateWebhookOptions {
    webhookURL: string;
    transactionTypes: TransactionType[];
    accountAddresses: string[];
    webhookType?: WebhookType;
    authHeader?: Record<string, string>;
    txnStatus?: 'all' | 'success' | 'fail';
  }

  export class Helius {
    constructor(apiKey: string);
    
    getAllWebhooks(): Promise<Webhook[]>;
    getWebhookByID(webhookId: string): Promise<Webhook>;
    createWebhook(options: CreateWebhookOptions): Promise<Webhook>;
    appendAddressesToWebhook(webhookId: string, addresses: string[]): Promise<Webhook>;
    removeAddressesFromWebhook(webhookId: string, addresses: string[]): Promise<Webhook>;
    deleteWebhook(webhookId: string): Promise<{ success: boolean }>;
  }
  
  export const Address: Record<string, string>;
}

