/**
 * Environment Configuration Module
 * Centralized configuration management with type-safe access to environment variables
 */

import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

/**
 * Validates that required environment variables are present
 * @throws Error if required variables are missing
 */
function validateRequiredEnvVars(): void {
  const required = ['BOT_TOKEN'];
  const missing = required.filter(key => !process.env[key]);
  
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

/**
 * Application Configuration
 * Type-safe access to all environment variables
 */
export class EnvironmentConfig {
  // Telegram Bot Configuration
  readonly telegram = {
    botToken: process.env.BOT_TOKEN!,
    webhookUrl: process.env.WEBHOOK_URL,
    webhookPath: process.env.TELEGRAM_WEBHOOK_PATH,
    webhookSecret: process.env.WEBHOOK_SECRET,
    webhookApiKey: process.env.WEBHOOK_API_KEY,
    useWebhook: process.env.USE_WEBHOOK === 'true',
  };

  // Solana Blockchain Configuration
  readonly blockchain = {
    solanaRpcUrl: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
    drpcRpcUrl: process.env.DRPC_RPC_URL,
    meteoraProgramId: process.env.METEORA_PROGRAM_ID,
  };

  // Database Configuration
  readonly database = {
    useSupabase: process.env.USE_SUPABASE === 'true',
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseServiceKey: process.env.SUPABASE_SERVICE_KEY,
  };

  // Security Configuration
  readonly security = {
    encryptionKey: process.env.ENCRYPTION_KEY,
    walletPrivateKey: process.env.WALLET_PRIVATE_KEY,
  };

  // External API Configuration
  readonly externalApis = {
    helius: {
      apiKey: process.env.HELIUS_API_KEY,
      webhookId: process.env.HELIUS_WEBHOOK_ID,
      useWebhook: process.env.USE_HELIUS_WEBHOOK === 'true',
    },
    jupiter: {
      apiKey: process.env.JUPITER_API_KEY,
      paidApiUrl: process.env.JUPITER_API_URL_PAID,
      freeApiUrl: process.env.JUPITER_API_URL_FREE,
    },
    quicknode: {
      apiKey: process.env.QUICKNODE_API_KEY,
    },
    solanaTracker: {
      apiKey: process.env.SOLANA_TRACKER_API_KEY,
    },
    nozomi: {
      apiKey: process.env.NOZOMI_API_KEY,
    },
  };

  // Privy Authentication Configuration
  readonly privy = {
    enabled: process.env.USE_PRIVY === 'true',
    appId: process.env.PRIVY_APP_ID,
    appSecret: process.env.PRIVY_APP_SECRET,
    authKey: process.env.PRIVY_AUTH_KEY,
    policyIds: process.env.PRIVY_POLICY_IDS,
    recipientPublicKey: process.env.PRIVY_RECIPIENT_PUBLIC_KEY,
    recipientPrivateKey: process.env.PRIVY_RECIPIENT_PRIVATE_KEY,
  };

  // Cache Configuration
  readonly cache = {
    redisUrl: process.env.REDIS_URL,
    useRedis: process.env.USE_REDIS_CACHE === 'true',
  };

  // Queue Configuration
  readonly queue = {
    bullDashboardPassword: process.env.BULL_DASHBOARD_PASSWORD || 'change-me-in-production',
  };

  // Server Configuration
  readonly server = {
    port: parseInt(process.env.PORT || '3000', 10),
    environment: process.env.NODE_ENV || 'development',
  };

  // Application Metadata
  readonly app = {
    version: process.env.npm_package_version || '1.0.0',
    policyId: process.env.POLICY_ID,
    targetTraderAddress: process.env.TARGET_TRADER_ADDRESS,
  };

  constructor() {
    validateRequiredEnvVars();
  }

  /**
   * Check if the application is running in production
   */
  get isProduction(): boolean {
    return this.server.environment === 'production';
  }

  /**
   * Check if the application is running in development
   */
  get isDevelopment(): boolean {
    return this.server.environment === 'development';
  }
}

// Export singleton instance
export const config = new EnvironmentConfig();

