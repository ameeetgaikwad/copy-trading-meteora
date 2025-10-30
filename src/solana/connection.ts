import { Connection, Commitment } from '@solana/web3.js';
import { getBotConfig } from '../utils/config';
import { Helius } from 'helius-sdk';
import axios from 'axios';
import { CONFIG } from '../configs/config';

const MAINNET_FALLBACK = 'https://api.mainnet-beta.solana.com';
const CONNECTION_CONFIG = {
  confirmTransactionInitialTimeout: 60000,
  disableRetryOnRateLimit: false,
};

export function getRpcUrl(): string {
  return CONFIG.SOLANA_RPC_URL || MAINNET_FALLBACK;
}

export function getHeliusRpcUrl(): string {
  return `https://mainnet.helius-rpc.com/?api-key=${CONFIG.HELIUS_API_KEY}`;
}

export function getHeliusStakedRpcUrl(): string {
  return `https://staked.helius-rpc.com/?api-key=${CONFIG.HELIUS_API_KEY}`;
}

export function getQuickNodeRpcUrl(): string {
  return `https://rough-greatest-dust.solana-mainnet.quiknode.pro/${CONFIG.QUICKNODE_API_KEY}`;
}

export function getDrpcRpcUrl(): string {
  return CONFIG.DRPC_RPC_URL || MAINNET_FALLBACK;
}

export function getHeliusSDK(): any {
  return new Helius(CONFIG.HELIUS_API_KEY!);
}

export async function getHeliusAPI(method: string, params: any[] = []): Promise<any> {
  const response = await axios.post(
    getHeliusRpcUrl(),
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

export function getSolanaConnection(commitment: Commitment = 'confirmed'): Connection {
  return new Connection(getRpcUrl(), {
    commitment,
    ...CONNECTION_CONFIG,
  });
}

export function getQuickNodeConnection(commitment: Commitment = 'confirmed'): Connection {
  return new Connection(getQuickNodeRpcUrl(), {
    commitment,
    ...CONNECTION_CONFIG,
  });
}

export function getHeliusStakedConnection(commitment: Commitment = 'confirmed'): Connection {
  return new Connection(getHeliusStakedRpcUrl(), {
    commitment,
    ...CONNECTION_CONFIG,
  });
}

export function getHeliusConnection(commitment: Commitment = 'confirmed'): Connection {
  const config = getBotConfig();
  const apiKey = config.heliusApiKey;
  
  if (!apiKey) {
    return new Connection(getHeliusRpcUrl(), {
      commitment,
      ...CONNECTION_CONFIG,
    });
  }
  
  return new Connection(`${getRpcUrl()}?api-key=${CONFIG.HELIUS_API_KEY}`, {
    commitment,
    ...CONNECTION_CONFIG,
  });
}

export function getDrpcConnection(commitment: Commitment = 'confirmed'): Connection {
  return new Connection(getDrpcRpcUrl(), {
    commitment,
    ...CONNECTION_CONFIG,
  });
}

export const connection = getSolanaConnection(); 