/**
 * Main Application Entry Point
 * Bootstraps and starts the entire application with proper lifecycle management
 */

import { Telegraf } from 'telegraf';
import { config } from './core/config';
import { lifecycleManager } from './application/lifecycle.manager';

/**
 * Main application bootstrap function
 */
async function bootstrap(): Promise<void> {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('           🥤 JUICY TELEGRAM BOT - Starting...           ');
  console.log('═══════════════════════════════════════════════════════════');
  console.log('');

  try {
    // Initialize Telegram bot
    const bot = new Telegraf(config.telegram.botToken);
    console.log('✅ Telegram bot instance created');

    // TODO: Initialize bot commands and handlers
    // await initializeBotHandlers(bot);

    // TODO: Initialize HTTP server
    // const server = await startHttpServer(bot);

    // TODO: Initialize Redis and queue system
    // const redisClient = await initializeRedis();
    // const queueProcessor = await initializeQueueProcessor();

    // Register components with lifecycle manager
    lifecycleManager.registerComponents({
      bot,
      // server,
      // redisClient,
      // queueProcessor,
    });

    // Register lifecycle events
    lifecycleManager.registerEvents({
      onBeforeStart: async () => {
        console.log('🔧 Performing pre-start checks...');
        // Add any pre-start initialization here
      },
      onAfterStart: async () => {
        console.log('');
        console.log('═══════════════════════════════════════════════════════════');
        console.log('           ✅ Application Started Successfully            ');
        console.log('═══════════════════════════════════════════════════════════');
        console.log('');
      },
      onBeforeShutdown: async () => {
        console.log('🔧 Cleaning up resources...');
        // Add cleanup logic here
      },
      onAfterShutdown: async () => {
        console.log('');
        console.log('═══════════════════════════════════════════════════════════');
        console.log('          👋 Application Shutdown Complete                ');
        console.log('═══════════════════════════════════════════════════════════');
      },
    });

    // Start the application
    await lifecycleManager.start();

    // Start bot (polling or webhook mode)
    if (config.telegram.useWebhook) {
      console.log('🌐 Starting in webhook mode...');
      // TODO: Setup webhook
    } else {
      console.log('🔄 Starting in polling mode...');
      await bot.launch();
      console.log('✅ Bot polling started');
    }
  } catch (error) {
    console.error('');
    console.error('═══════════════════════════════════════════════════════════');
    console.error('          ❌ FATAL ERROR - Application Crashed            ');
    console.error('═══════════════════════════════════════════════════════════');
    console.error('');
    console.error('Error details:', error);
    console.error('');
    
    await lifecycleManager.shutdown();
    process.exit(1);
  }
}

// Start the application
bootstrap().catch((error) => {
  console.error('Fatal error in bootstrap:', error);
  process.exit(1);
});

