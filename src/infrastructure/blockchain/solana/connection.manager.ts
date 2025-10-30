/**
 * Solana Connection Manager
 * Centralized management of Solana RPC connections with different providers
 */

import { Connection, Commitment } from '@solana/web3.js';
import { config } from '../../../core/config';
import { Helius } from 'helius-sdk';

/**
 * Connection configuration
 */
const CONNECTION_CONFIG = {
  confirmTransactionInitialTimeout: 60000,
  disableRetryOnRateLimit: false,
};

/**
 * RPC Provider types
 */
export enum RpcProvider {
  DEFAULT = 'DEFAULT',
  HELIUS = 'HELIUS',
  HELIUS_STAKED = 'HELIUS_STAKED',
  QUICKNODE = 'QUICKNODE',
  DRPC = 'DRPC',
}

/**
 * Solana Connection Manager
 * Provides connections to different RPC providers
 */
export class SolanaConnectionManager {
  private static instance: SolanaConnectionManager;
  private connections: Map<string, Connection> = new Map();
  private heliusSDK: Helius | null = null;

  private constructor() {}

  /**
   * Get singleton instance
   */
  public static getInstance(): SolanaConnectionManager {
    if (!SolanaConnectionManager.instance) {
      SolanaConnectionManager.instance = new SolanaConnectionManager();
    }
    return SolanaConnectionManager.instance;
  }

  /**
   * Get RPC URL for a specific provider
   */
  private getRpcUrl(provider: RpcProvider): string {
    const { blockchain, externalApis } = config;

    switch (provider) {
      case RpcProvider.HELIUS:
        if (!externalApis.helius.apiKey) {
          throw new Error('Helius API key not configured');
        }
        return `https://mainnet.helius-rpc.com/?api-key=${externalApis.helius.apiKey}`;

      case RpcProvider.HELIUS_STAKED:
        if (!externalApis.helius.apiKey) {
          throw new Error('Helius API key not configured');
        }
        return `https://staked.helius-rpc.com/?api-key=${externalApis.helius.apiKey}`;

      case RpcProvider.QUICKNODE:
        if (!externalApis.quicknode.apiKey) {
          throw new Error('QuickNode API key not configured');
        }
        return `https://rough-greatest-dust.solana-mainnet.quiknode.pro/${externalApis.quicknode.apiKey}`;

      case RpcProvider.DRPC:
        return blockchain.drpcRpcUrl || blockchain.solanaRpcUrl;

      case RpcProvider.DEFAULT:
      default:
        return blockchain.solanaRpcUrl;
    }
  }

  /**
   * Get or create a connection for a specific provider
   */
  public getConnection(
    provider: RpcProvider = RpcProvider.DEFAULT,
    commitment: Commitment = 'confirmed'
  ): Connection {
    const key = `${provider}-${commitment}`;
    
    if (this.connections.has(key)) {
      return this.connections.get(key)!;
    }

    const rpcUrl = this.getRpcUrl(provider);
    const connection = new Connection(rpcUrl, {
      commitment,
      ...CONNECTION_CONFIG,
    });

    this.connections.set(key, connection);
    return connection;
  }

  /**
   * Get Helius SDK instance
   */
  public getHeliusSDK(): Helius {
    if (this.heliusSDK) {
      return this.heliusSDK;
    }

    const apiKey = config.externalApis.helius.apiKey;
    if (!apiKey) {
      throw new Error('Helius API key not configured');
    }

    this.heliusSDK = new Helius(apiKey);
    return this.heliusSDK;
  }

  /**
   * Make a direct Helius API call
   */
  public async callHeliusAPI(method: string, params: any[] = []): Promise<any> {
    const axios = (await import('axios')).default;
    const rpcUrl = this.getRpcUrl(RpcProvider.HELIUS);

    const response = await axios.post(
      rpcUrl,
      {
        jsonrpc: '2.0',
        id: 1,
        method,
        params,
      },
      {
        headers: { 'Content-Type': 'application/json' },
      }
    );

    return response.data;
  }

  /**
   * Clear all cached connections
   */
  public clearConnections(): void {
    this.connections.clear();
  }

  /**
   * Get connection with automatic fallback
   */
  public getConnectionWithFallback(commitment: Commitment = 'confirmed'): Connection {
    // Try preferred providers in order
    const providers = [
      RpcProvider.HELIUS_STAKED,
      RpcProvider.QUICKNODE,
      RpcProvider.DEFAULT,
    ];

    for (const provider of providers) {
      try {
        return this.getConnection(provider, commitment);
      } catch (error) {
        console.warn(`Failed to get connection from ${provider}, trying next...`);
      }
    }

    // Fallback to default
    return this.getConnection(RpcProvider.DEFAULT, commitment);
  }
}

// Export singleton instance and convenience functions
export const connectionManager = SolanaConnectionManager.getInstance();

export const getSolanaConnection = (commitment?: Commitment) =>
  connectionManager.getConnection(RpcProvider.DEFAULT, commitment);

export const getHeliusConnection = (commitment?: Commitment) =>
  connectionManager.getConnection(RpcProvider.HELIUS, commitment);

export const getHeliusStakedConnection = (commitment?: Commitment) =>
  connectionManager.getConnection(RpcProvider.HELIUS_STAKED, commitment);

export const getQuickNodeConnection = (commitment?: Commitment) =>
  connectionManager.getConnection(RpcProvider.QUICKNODE, commitment);

export const getHeliusSDK = () => connectionManager.getHeliusSDK();

export const callHeliusAPI = (method: string, params?: any[]) =>
  connectionManager.callHeliusAPI(method, params);

// Default connection export for backward compatibility
export const connection = getSolanaConnection();

