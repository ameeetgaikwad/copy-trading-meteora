/**
 * Application Lifecycle Manager
 * Manages the startup and shutdown of the application
 */

import { Server } from 'http';
import { Telegraf } from 'telegraf';
import { config } from '../core/config';

/**
 * Application lifecycle events
 */
export interface LifecycleEvents {
  onBeforeStart?: () => Promise<void>;
  onAfterStart?: () => Promise<void>;
  onBeforeShutdown?: () => Promise<void>;
  onAfterShutdown?: () => Promise<void>;
}

/**
 * Application components that need lifecycle management
 */
export interface ManagedComponents {
  server?: Server;
  bot?: Telegraf;
  redisClient?: any;
  queueProcessor?: any;
}

/**
 * Application Lifecycle Manager
 * Handles graceful startup and shutdown
 */
export class ApplicationLifecycleManager {
  private static instance: ApplicationLifecycleManager;
  private isShuttingDown = false;
  private components: ManagedComponents = {};
  private events: LifecycleEvents = {};
  private startupTime: Date = new Date();

  private constructor() {}

  /**
   * Get singleton instance
   */
  public static getInstance(): ApplicationLifecycleManager {
    if (!ApplicationLifecycleManager.instance) {
      ApplicationLifecycleManager.instance = new ApplicationLifecycleManager();
    }
    return ApplicationLifecycleManager.instance;
  }

  /**
   * Register components for lifecycle management
   */
  public registerComponents(components: ManagedComponents): void {
    this.components = { ...this.components, ...components };
  }

  /**
   * Register lifecycle event handlers
   */
  public registerEvents(events: LifecycleEvents): void {
    this.events = { ...this.events, ...events };
  }

  /**
   * Start the application
   */
  public async start(): Promise<void> {
    try {
      console.log('🚀 Starting application...');
      console.log(`Environment: ${config.isProduction ? 'Production' : 'Development'}`);

      // Execute before start hook
      if (this.events.onBeforeStart) {
        await this.events.onBeforeStart();
      }

      // Setup signal handlers
      this.setupSignalHandlers();

      // Record startup time
      this.startupTime = new Date();

      // Execute after start hook
      if (this.events.onAfterStart) {
        await this.events.onAfterStart();
      }

      console.log('✅ Application started successfully');
    } catch (error) {
      console.error('❌ Failed to start application:', error);
      await this.shutdown();
      process.exit(1);
    }
  }

  /**
   * Gracefully shutdown the application
   */
  public async shutdown(): Promise<void> {
    if (this.isShuttingDown) {
      return;
    }

    this.isShuttingDown = true;

    try {
      console.log('🛑 Initiating graceful shutdown...');

      // Calculate and log uptime
      this.logUptime();

      // Execute before shutdown hook
      if (this.events.onBeforeShutdown) {
        await this.events.onBeforeShutdown();
      }

      // Stop accepting new requests (HTTP server)
      if (this.components.server) {
        await this.shutdownServer();
      }

      // Stop the bot
      if (this.components.bot) {
        await this.shutdownBot();
      }

      // Close Redis connection
      if (this.components.redisClient) {
        await this.shutdownRedis();
      }

      // Execute after shutdown hook
      if (this.events.onAfterShutdown) {
        await this.events.onAfterShutdown();
      }

      console.log('✅ Graceful shutdown completed');
    } catch (error) {
      console.error('❌ Error during shutdown:', error);
    } finally {
      // Force exit after timeout
      setTimeout(() => {
        console.log('⚠️  Forcing process exit');
        process.exit(0);
      }, 5000);
    }
  }

  /**
   * Setup signal handlers for graceful shutdown
   */
  private setupSignalHandlers(): void {
    process.on('SIGINT', () => {
      console.log('\n📨 Received SIGINT signal');
      this.shutdown();
    });

    process.on('SIGTERM', () => {
      console.log('\n📨 Received SIGTERM signal');
      this.shutdown();
    });

    process.on('uncaughtException', (error) => {
      console.error('❌ Uncaught Exception:', error);
      this.shutdown();
    });

    process.on('unhandledRejection', (reason, promise) => {
      console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
      this.shutdown();
    });
  }

  /**
   * Shutdown HTTP server
   */
  private async shutdownServer(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.components.server) {
        resolve();
        return;
      }

      console.log('🌐 Closing HTTP server...');
      this.components.server.close(() => {
        console.log('✅ HTTP server closed');
        resolve();
      });
    });
  }

  /**
   * Shutdown Telegram bot
   */
  private async shutdownBot(): Promise<void> {
    if (!this.components.bot) {
      return;
    }

    try {
      console.log('🤖 Stopping Telegram bot...');
      await this.components.bot.stop();
      console.log('✅ Telegram bot stopped');
    } catch (error) {
      console.error('❌ Error stopping bot:', error);
    }
  }

  /**
   * Shutdown Redis connection
   */
  private async shutdownRedis(): Promise<void> {
    if (!this.components.redisClient) {
      return;
    }

    try {
      console.log('🔴 Closing Redis connection...');
      await this.components.redisClient.quit();
      console.log('✅ Redis connection closed');
    } catch (error) {
      console.error('❌ Error closing Redis:', error);
    }
  }

  /**
   * Log application uptime
   */
  private logUptime(): void {
    const uptime = new Date().getTime() - this.startupTime.getTime();
    const uptimeHours = Math.floor(uptime / (1000 * 60 * 60));
    const uptimeMinutes = Math.floor((uptime % (1000 * 60 * 60)) / (1000 * 60));
    const uptimeSeconds = Math.floor((uptime % (1000 * 60)) / 1000);

    console.log(
      `⏱️  Uptime: ${uptimeHours}h ${uptimeMinutes}m ${uptimeSeconds}s`
    );
  }

  /**
   * Get application uptime in milliseconds
   */
  public getUptimeMs(): number {
    return new Date().getTime() - this.startupTime.getTime();
  }

  /**
   * Check if application is shutting down
   */
  public isShutdownInProgress(): boolean {
    return this.isShuttingDown;
  }
}

// Export singleton instance
export const lifecycleManager = ApplicationLifecycleManager.getInstance();

