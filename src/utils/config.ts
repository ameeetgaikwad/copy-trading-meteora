/**
 * Configuration validator and manager for the bot
 */

// Add database configuration for multi-user support
interface DatabaseConfig {
  uri: string;
  enabled: boolean;
}

// Add Supabase configuration
interface SupabaseConfig {
  url: string;
  serviceKey: string;
  enabled: boolean;
}

// Add Privy configuration
interface PrivyConfig {
  appId: string;
  appSecret: string;
  authorizationPrivateKey?: string;
  policyIds?: string;
  recipientPublicKey?: string;
  recipientPrivateKey?: string;
  enabled: boolean;
}

// Configuration settings for the bot
export interface BotConfig {
  telegramToken: string;
  solanaRpcUrl: string;
  meteoraProgramId: string;
  adminChatId?: string;
  database: DatabaseConfig;
  supabase: SupabaseConfig;
  privy: PrivyConfig;
  defaultTargetTrader?: string;
  useHeliusWebhook: boolean;
  heliusApiKey?: string;
}

/**
 * Validates the configuration from environment variables
 * @returns {boolean} True if configuration is valid
 */
export function validateConfig(): boolean {
  // For development mode, skip strict validation
  if (process.env.NODE_ENV === 'development') {
    console.log('Running in development mode - skipping strict validation');
    const requiredEnvVars = ['BOT_TOKEN', 'SOLANA_RPC_URL', 'METEORA_PROGRAM_ID'];

    const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

    if (missingVars.length > 0) {
      console.error('Missing critical environment variables:', missingVars.join(', '));
      return false;
    }

    // Add placeholder values for required variables that are missing
    if (!process.env.TARGET_TRADER_ADDRESS) {
      process.env.TARGET_TRADER_ADDRESS = 'development_placeholder_value';
    }

    return true;
  }

  // Normal validation for production
  const requiredEnvVars = ['BOT_TOKEN', 'SOLANA_RPC_URL', 'METEORA_PROGRAM_ID'];

  // If Supabase is enabled, check required vars
  if (process.env.USE_SUPABASE === 'true') {
    requiredEnvVars.push('SUPABASE_URL');
    requiredEnvVars.push('SUPABASE_SERVICE_KEY');
  } else if (process.env.MULTI_USER_MODE === 'true') {
    // Database is required for multi-user mode with MongoDB
    requiredEnvVars.push('DATABASE_URI');
  }

  // If Privy is enabled, check required vars
  if (process.env.USE_PRIVY === 'true') {
    requiredEnvVars.push('PRIVY_APP_ID');
    requiredEnvVars.push('PRIVY_APP_SECRET');
    requiredEnvVars.push('PRIVY_AUTH_KEY');
    requiredEnvVars.push('PRIVY_POLICY_IDS');
    requiredEnvVars.push('PRIVY_RECIPIENT_PUBLIC_KEY');
    requiredEnvVars.push('PRIVY_RECIPIENT_PRIVATE_KEY');
  }

  const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

  if (missingVars.length > 0) {
    console.error('Missing required environment variables:', missingVars.join(', '));
    return false;
  }

  return true;
}

/**
 * Get the bot configuration from environment variables
 * @returns {BotConfig} Bot configuration
 */
export function getBotConfig(): BotConfig {
  return {
    telegramToken: process.env.BOT_TOKEN as string,
    solanaRpcUrl: process.env.SOLANA_RPC_URL as string,
    meteoraProgramId: process.env.METEORA_PROGRAM_ID as string,
    database: {
      uri: process.env.DATABASE_URI || '',
      enabled: Boolean(process.env.DATABASE_URI),
    },
    supabase: {
      url: process.env.SUPABASE_URL || '',
      serviceKey: process.env.SUPABASE_SERVICE_KEY || '',
      enabled: process.env.USE_SUPABASE === 'true',
    },
    privy: {
      appId: process.env.PRIVY_APP_ID || '',
      appSecret: process.env.PRIVY_APP_SECRET || '',
      authorizationPrivateKey: process.env.PRIVY_AUTH_KEY,
      policyIds: process.env.PRIVY_POLICY_IDS,
      enabled: process.env.USE_PRIVY === 'true',
      recipientPublicKey: process.env.PRIVY_RECIPIENT_PUBLIC_KEY,
      recipientPrivateKey: process.env.PRIVY_RECIPIENT_PRIVATE_KEY,
    },
    defaultTargetTrader: process.env.TARGET_TRADER_ADDRESS,
    useHeliusWebhook: process.env.USE_HELIUS_WEBHOOK === 'true',
    heliusApiKey: process.env.HELIUS_API_KEY,
  };
}

export default { validateConfig, getBotConfig };
