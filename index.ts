import { CONFIG } from './src/configs/config';
import { Telegraf } from 'telegraf';
import { startBot } from './src/bot';
import { Server } from 'http';
import { redisClient } from './src/services/redis/redisClient';
import { TransactionQueue } from './src/services/redis/transactionQueueCompat';
import * as os from 'os';
import { startServer } from './src/server';

// Import app.ts for BullMQ initialization
import './src/app';

// Track if we're shutting down
let isShuttingDown = false;

// Startup timestamp
const startupTime = new Date();

// Generate a unique instance ID
const instanceId = `${os.hostname()}-${process.pid}-${Date.now()}`;
async function gracefulShutdown(
  server: Server | null,
  bot: Telegraf | null
): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  
  isShuttingDown = true;
  
  try {
    // Calculate uptime
    const uptime = new Date().getTime() - startupTime.getTime();
    const uptimeHours = Math.floor(uptime / (1000 * 60 * 60));
    const uptimeMinutes = Math.floor((uptime % (1000 * 60 * 60)) / (1000 * 60));
    console.log(`Server was up for ${uptimeHours}h ${uptimeMinutes}m`);
    
    // Close the HTTP server first to stop accepting new requests
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          console.log('HTTP server closed');
          resolve();
        });
      });
    }
    
    // Stop the bot to prevent new messages
    if (bot && bot.botInfo) {
      console.log('Stopping Telegram bot...');
      await bot.stop();
      console.log('Telegram bot stopped');
    }
    
    // Close Redis connection
    if (redisClient) {
      console.log('Closing Redis connection...');
      await redisClient.quit();
      console.log('Redis connection closed');
    }
    
    console.log('Graceful shutdown completed');
  } catch (error) {
    console.error('Error during graceful shutdown:', error);
  } finally {
    // Force exit after a timeout
    setTimeout(() => {
      console.log('Forcing process exit');
      process.exit(0);
    }, 5000);
  }
}

async function main(): Promise<void> {
  console.log('Starting application...');
  
  let server: Server | null = null;
  let bot: Telegraf | null = null;
  let queueProcessor: TransactionQueue | null = null;
  
  try {
    // Create Telegraf bot
    bot = new Telegraf(CONFIG.BOT_TOKEN!);
    
    // Set up process termination handlers
    process.on('SIGINT', () => gracefulShutdown(server, bot));
    process.on('SIGTERM', () => gracefulShutdown(server, bot));
    
    // Start the bot
    console.log('Initializing Telegram bot...');
    await startBot(bot);
    
    // Initialize the transaction queue processor
    console.log('Initializing transaction queue...');
    queueProcessor = TransactionQueue.getInstance();
    
    // Register instance in Redis for coordination between multiple instances
    await redisClient.setex(`instances:${instanceId}`, 3600, 'active');
    
    // Reset any locked jobs (from crashed instances)
    await queueProcessor.resetLocks();
    
    // Start processing the queue
    queueProcessor.startProcessing();
    
    // Start the server AFTER everything else is initialized
    console.log('🌐 Starting HTTP server using server.ts module...');
    const serverInstance = startServer(bot);
    server = serverInstance.server;
    
    console.log('Application startup completed successfully');
  } catch (error) {
    console.error('Error during application startup:', error);
    await gracefulShutdown(server, bot);
    process.exit(1);
  }
}

// Start the application
main().catch((error) => {
  console.error('Fatal error in main process:', error);
  process.exit(1);
});
