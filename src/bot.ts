import { Telegraf } from 'telegraf';
import { registerUserCommands } from './commands/mainUserCommands';
import { initSupabase } from './db/supabaseClient';
import { initNotificationService } from './services/notificationService';
import { TransactionQueue } from './services/redis/transactionQueueCompat';
import { CONFIG } from './configs/config';

// For rate limiting Telegram API requests
let lastMessageTime = Date.now();
const MESSAGE_DELAY = 50; // ms between messages
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Store bot instance globally for access from other modules
let botInstance: Telegraf | null = null;

/**
 * Get the global bot instance
 * @returns The Telegraf bot instance
 */
export function getBot(): Telegraf {
  if (!botInstance) {
    throw new Error('Bot instance not initialized. Call startBot first.');
  }
  return botInstance;
}

/**
 * Initializes and starts the Telegram bot
 * @param bot Telegraf bot instance
 */
export async function startBot(bot: Telegraf) {
  try {
    // Store bot instance globally
    botInstance = bot;

    console.log('Setting up bot commands and handlers...');

    // Initialize Supabase client only if enabled
    if (CONFIG.USE_SUPABASE === 'true') {
      initSupabase();
      console.log('Supabase client initialized');
    } else {
      console.log('Supabase is disabled, running in standalone mode');
    }

    // Initialize notification service
    initNotificationService(bot);

    // Initialize transaction queue
    await TransactionQueue.getInstance();
    console.log('Transaction queue initialized');

    // Initialize Bull queues
    console.log('Bull queues initialized');

    // Add rate-limiting middleware to prevent hitting Telegram API limits
    bot.use(async (ctx, next) => {
      // Store original methods
      const originalReply = ctx.reply;
      const originalEditMessageText = ctx.telegram.editMessageText;
      const originalReplyWithAnimation = ctx.replyWithAnimation;
      const originalReplyWithPhoto = ctx.replyWithPhoto;
      const originalReplyWithMarkdown = ctx.replyWithMarkdown;
      const originalReplyWithHTML = ctx.replyWithHTML;
      const originalDeleteMessage = ctx.deleteMessage;

      // Helper function for rate limiting
      const rateLimitedCall = async (originalMethod: Function, ...args: any[]) => {
        const now = Date.now();
        const elapsed = now - lastMessageTime;

        if (elapsed < MESSAGE_DELAY) {
          await delay(MESSAGE_DELAY - elapsed);
        }

        lastMessageTime = Date.now();
        return originalMethod.call(ctx, ...args);
      };

      // Override reply method with rate-limited version
      ctx.reply = async (text, extra) => {
        return rateLimitedCall(originalReply, text, extra);
      };

      // Override editMessageText method with rate-limited version
      ctx.telegram.editMessageText = async (chatId, messageId, inlineMessageId, text, extra) => {
        const now = Date.now();
        const elapsed = now - lastMessageTime;

        if (elapsed < MESSAGE_DELAY) {
          await delay(MESSAGE_DELAY - elapsed);
        }

        lastMessageTime = Date.now();
        return originalEditMessageText.call(
          ctx.telegram,
          chatId,
          messageId,
          inlineMessageId,
          text,
          extra
        );
      };

      // Override other message methods
      if (originalReplyWithAnimation) {
        ctx.replyWithAnimation = async (animation, extra) => {
          return rateLimitedCall(originalReplyWithAnimation, animation, extra);
        };
      }

      if (originalReplyWithPhoto) {
        ctx.replyWithPhoto = async (photo, extra) => {
          return rateLimitedCall(originalReplyWithPhoto, photo, extra);
        };
      }

      if (originalReplyWithMarkdown) {
        ctx.replyWithMarkdown = async (markdown, extra) => {
          return rateLimitedCall(originalReplyWithMarkdown, markdown, extra);
        };
      }

      if (originalReplyWithHTML) {
        ctx.replyWithHTML = async (html, extra) => {
          return rateLimitedCall(originalReplyWithHTML, html, extra);
        };
      }

      if (originalDeleteMessage) {
        ctx.deleteMessage = async messageId => {
          return rateLimitedCall(originalDeleteMessage, messageId);
        };
      }

      await next();
    });

    // Register command handlers for different user types
    registerUserCommands(bot); // Basic user commands (wallet, settings)

    // Set up bot commands menu
    await setupBotCommands(bot);

    // Set up the main menu button
    await setupMenuButton(bot);

    // Define middleware for handling errors
    bot.catch((err, ctx) => {
      console.error(`Error for ${ctx.updateType}`, err);
      ctx.reply('An error occurred while processing your request.');
    });

    console.log('Bot setup complete');

    // Start the bot in polling mode for local development
    // or leave it in webhook mode for production
    const isWebhookMode = CONFIG.USE_WEBHOOK === 'true' && CONFIG.WEBHOOK_URL;

    if (!isWebhookMode) {
      console.log('Starting bot in polling mode for local development...');
      // Start the bot without awaiting - this prevents blocking the main thread
      bot
        .launch()
        .then(() => {
          console.log('Bot is now running in polling mode');
        })
        .catch(err => {
          console.error('Error launching bot:', err);
        });
    } else {
      console.log('Bot is configured for webhook mode. Setting up webhook...');
      
      // Set up the webhook URL with Telegram
      const webhookUrl = `${CONFIG.WEBHOOK_URL}/webhook/${CONFIG.BOT_TOKEN}`;
      
      try {
        await bot.telegram.setWebhook(webhookUrl);
        console.log(`✅ Webhook set successfully: ${webhookUrl}`);
        
        // Verify webhook info
        const webhookInfo = await bot.telegram.getWebhookInfo();
        console.log('Webhook info:', {
          url: webhookInfo.url,
          has_custom_certificate: webhookInfo.has_custom_certificate,
          pending_update_count: webhookInfo.pending_update_count,
          max_connections: webhookInfo.max_connections,
        });
      } catch (error) {
        console.error('❌ Error setting webhook:', error);
        throw error;
      }
    }
  } catch (error) {
    console.error('Error initializing bot:', error);
    throw error;
  }
}

/**
 * Set up the bot commands menu
 * @param bot Telegraf bot instance
 */
async function setupBotCommands(bot: Telegraf) {
  try {
    // Commands to show in the bot's menu
    const commands = [
      { command: 'start', description: 'Start the bot and create wallet' },
      { command: 'wallet', description: 'View your wallet details' },
      { command: 'traders', description: 'Manage traders to copy' },
      { command: 'settings', description: 'Configure copy trade settings' },
      { command: 'positions', description: 'View your current positions' },
      { command: 'referral', description: 'Get your referral code and stats' },
      { command: 'help', description: 'Show help information' },
      { command: 'cancel', description: 'Cancel current operation' },
    ];

    // Set bot commands
    await bot.telegram.setMyCommands(commands);
    console.log('Bot commands menu set up successfully');
  } catch (error) {
    console.error('Error setting up bot commands:', error);
  }
}

/**
 * Set up the main menu button for the bot
 * @param bot Telegraf bot instance
 */
async function setupMenuButton(bot: Telegraf) {
  try {
    // Set the main menu button that appears at the bottom
    await bot.telegram.setChatMenuButton({
      menuButton: {
        type: 'commands',
      },
    });
    console.log('Bot menu button set up successfully');
  } catch (error) {
    console.error('Error setting up menu button:', error);
  }
}

export default { startBot };
