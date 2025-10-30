/**
 * Telegram Bot Type Definitions
 * Extended types for Telegraf and custom bot functionality
 */

import { Context, Telegraf } from 'telegraf';
import { Update } from 'telegraf/types';

/**
 * Extended bot context with custom session data
 */
export interface BotContext extends Context {
  session?: {
    step?: string;
    data?: Record<string, any>;
    lastCommand?: string;
    timestamp?: number;
  };
}

/**
 * User session state for multi-step flows
 */
export interface UserSessionState {
  userId: number;
  telegramId: number;
  currentFlow?: string;
  currentStep?: string;
  flowData?: Record<string, any>;
  lastInteraction: Date;
}

/**
 * Command handler function type
 */
export type CommandHandler = (ctx: BotContext) => Promise<void>;

/**
 * Callback query handler function type
 */
export type CallbackQueryHandler = (ctx: BotContext, data: string) => Promise<void>;

/**
 * Message sent status with auto-delete support
 */
export interface SentMessage {
  chatId: number;
  messageId: number;
  autoDeleteAfterMs?: number;
}

/**
 * Inline keyboard button configuration
 */
export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
  switch_inline_query?: string;
}

/**
 * Keyboard markup configuration
 */
export interface KeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

/**
 * Notification message configuration
 */
export interface NotificationConfig {
  chatId: number;
  message: string;
  parseMode?: 'Markdown' | 'HTML';
  disableWebPagePreview?: boolean;
  disableNotification?: boolean;
  replyMarkup?: KeyboardMarkup;
  autoDeleteAfterMs?: number;
}

/**
 * GIF animation message configuration
 */
export interface AnimationMessageConfig {
  chatId: number;
  animationUrl: string;
  caption?: string;
  parseMode?: 'Markdown' | 'HTML';
  autoDeleteAfterMs?: number;
}

