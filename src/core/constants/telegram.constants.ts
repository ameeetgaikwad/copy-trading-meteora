/**
 * Telegram Bot Constants
 * Centralized constants for Telegram bot configuration
 */

/**
 * Rate limiting configuration for Telegram API
 */
export const TELEGRAM_RATE_LIMITS = {
  MESSAGE_DELAY_MS: 50, // Milliseconds between messages
  MAX_MESSAGE_LENGTH: 4096, // Maximum message length in characters
  MAX_CAPTION_LENGTH: 1024, // Maximum caption length
} as const;

/**
 * Message auto-deletion timeouts
 */
export const MESSAGE_TIMEOUTS = {
  SENSITIVE_INFO_MS: 30000, // 30 seconds for sensitive information
  GIF_ANIMATION_MS: 30000, // 30 seconds for GIF animations
  ERROR_MESSAGE_MS: 10000, // 10 seconds for error messages
} as const;

/**
 * Bot command definitions
 */
export const BOT_COMMANDS = [
  { command: 'start', description: 'Start the bot and create wallet' },
  { command: 'wallet', description: 'View your wallet details' },
  { command: 'traders', description: 'Manage traders to copy' },
  { command: 'settings', description: 'Configure copy trade settings' },
  { command: 'positions', description: 'View your current positions' },
  { command: 'referral', description: 'Get your referral code and stats' },
  { command: 'help', description: 'Show help information' },
  { command: 'cancel', description: 'Cancel current operation' },
] as const;

/**
 * Button callback action prefixes
 */
export const CALLBACK_ACTIONS = {
  WALLET: 'wallet_',
  TRADER: 'trader_',
  POSITION: 'position_',
  SETTINGS: 'settings_',
  LP: 'lp_',
  SWAP: 'swap_',
  REFERRAL: 'referral_',
  CANCEL: 'cancel_',
} as const;

