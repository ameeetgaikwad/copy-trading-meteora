import { Express, Request, Response } from 'express';
import { Telegraf } from 'telegraf';
import { handleHeliusWebhook } from './webhooks/heliusWebhook';
import { processWebhook } from './webhooks/handleWebhook';
import { CONFIG } from './configs/config';

/**
 * Set up Express application routes
 * @param app Express application
 * @param bot Telegram bot instance
 */
export default function setupRoutes(app: Express, bot: Telegraf): void {
  // Health check endpoint
  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Only set up webhook endpoints if webhook mode is enabled
  const isWebhookMode = CONFIG.USE_WEBHOOK === 'true' && CONFIG.WEBHOOK_URL;

  if (isWebhookMode) {
    console.log('Setting up webhook routes...');

    // Telegram webhook endpoint
    app.post('/webhook/:token', (req: Request, res: Response) => {
      // Simple auth check to prevent unauthorized access
      if (req.params.token !== CONFIG.BOT_TOKEN) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      // Process the webhook update
      processWebhook(req.body, bot)
        .then(() => {
          res.status(200).send('OK');
        })
        .catch(error => {
          console.error('Error processing webhook:', error);
          res.status(500).json({ error: 'Internal server error' });
        });
    });
  } else {
    console.log('Webhook mode is disabled. Bot will run in polling mode.');
  }

  // Helius webhook endpoint for Solana transactions (always active)
  app.post('/webhooks/helius-solana', (req: Request, res: Response) => {
    handleHeliusWebhook(req, res, bot);
  });

  // Root endpoint with basic info
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      name: 'Juicy- Your LP Copy Trading Bot',
      version: CONFIG.npm_package_version || '1.0.0',
      status: 'running',
      mode: isWebhookMode ? 'webhook' : 'polling',
    });
  });

  // 404 handler for undefined routes
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });
}
