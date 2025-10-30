/**
 * Express server for handling webhook endpoints
 */
import express from 'express';
import bodyParser from 'body-parser';
import cors from 'cors';
import helmet from 'helmet';
import { Telegraf } from 'telegraf';
import { Server } from 'http';
import { exec } from 'child_process';
import setupRoutes from './routes';
import app from './app'; // Import the BullMQ app (Express instance)
import http from 'http';
import axios from 'axios';
import { CONFIG } from './configs/config';

// Server configuration
const PORT = parseInt(CONFIG.PORT || '3000');

// Nozomi endpoints for heartbeat
const endpoints = [
  'http://pit1.nozomi.temporal.xyz/ping',
  'http://ewr1.nozomi.temporal.xyz/ping',
  'http://ams1.nozomi.temporal.xyz/ping',
  'http://fra2.nozomi.temporal.xyz/ping',
];

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function heartbeatLoop() {
  console.log('❤️ HEARTBEAT: Starting keep-alive loop...');
  while (true) {
    for (const endpoint of endpoints) {
      const url = `${endpoint}`;
      try {
        await axios.get(url);
        console.log(`❤️ HEARTBEAT: Pinged ${url}`);
      } catch (error: any) {
        console.error(`❌ HEARTBEAT: Failed to ping ${url}`, error.message);
      }
    }

    console.log('⏳ HEARTBEAT: Sleeping for 60 seconds...');
    await sleep(60000);
  }
}

/**
 * Initialize the Express server for handling webhooks
 * @param bot Telegram bot instance to pass to handlers
 * @returns Object containing Express app and HTTP server instances
 */
export function startServer(bot: Telegraf): { app: express.Application; server: Server } {
  // Use the app imported from app.ts that already has BullMQ dashboard set up
  console.log('🚀 SERVER INIT: Starting server initialization...');

  // Basic security and parsing middleware
  console.log('🔒 SERVER SETUP: Configuring middleware...');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
        },
      },
    })
  );
  app.use(cors());
  app.use(bodyParser.json({ limit: '10mb' }));

  // Set up routes from routes.ts
  console.log('🛣️ SERVER SETUP: Setting up routes...');
  setupRoutes(app, bot);

  // Start HTTP server
  console.log(`🔌 SERVER START: Attempting to start server on port ${PORT}...`);
  try {
    let server: Server = http.createServer(app).listen(PORT, '0.0.0.0', () => {
      console.log('');
      console.log('============================================================');
      console.log(`✅ SERVER RUNNING: API server listening on http://0.0.0.0:${PORT}`);
      console.log(`✅ HEALTH CHECK: Available at http://0.0.0.0:${PORT}/health`);
      console.log(`✅ BULLMQ DASHBOARD: Available at http://0.0.0.0:${PORT}/admin/queues`);
      console.log('============================================================');
      console.log('');

      // 🔁 Start the heartbeat loop in background
        heartbeatLoop().catch(err => {
          console.error('🔥 HEARTBEAT LOOP CRASHED:', err);
        });
    });

    server.on('error', (error: any) => {
      if (error.code === 'EADDRINUSE') {
        console.error(
          `❌ ERROR: Port ${PORT} is already in use. Please stop any other servers or use a different port.`
        );
        process.exit(1);
      } else {
        console.error('❌ SERVER ERROR:', error.message);
        process.exit(1);
      }
    });

    return { app, server };
  } catch (error) {
    console.error('❌ CRITICAL SERVER ERROR:', error);
    process.exit(1);
    throw error; // Satisfies TS return type even if unreachable
  }
}

/**
 * Stop an HTTP server running on a specific port
 * @param port Port to check and stop
 */
export async function stopServerOnPort(port: number): Promise<boolean> {
  return new Promise(resolve => {
    // Validate port number to prevent command injection
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      console.error(`Invalid port number: ${port}`);
      resolve(false);
      return;
    }

    // Use safer command with validated port
    const command = `lsof -i:${port} -t`;
    exec(command, { timeout: 5000 }, (error, stdout) => {
      if (error || !stdout) {
        console.log(`No process found on port ${port}`);
        resolve(false);
        return;
      }

      const pids = stdout.trim().split('\n');
      pids.forEach(pid => {
        try {
          const pidNum = parseInt(pid.trim());
          if (Number.isInteger(pidNum) && pidNum > 0) {
            process.kill(pidNum, 'SIGTERM');
            console.log(`Stopped process ${pidNum} on port ${port}`);
          }
        } catch (e) {
          console.error(`Failed to stop process ${pid}:`, e);
        }
      });

      resolve(true);
    });
  });
}

export default { startServer, stopServerOnPort };
