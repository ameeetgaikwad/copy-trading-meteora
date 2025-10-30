import express from 'express';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import basicAuth from 'express-basic-auth';
import { Queue } from 'bullmq';

// Import the BullMQ queues from queueTasks
import { getQueues, shutdownQueue } from './utils/tasks/queueTasks';
import { CONFIG } from './configs/config';

// Create Express app
const app = express();

console.log('Initializing BullMQ task queue system...');

// Set up Bull Board monitoring UI
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath('/admin/queues');

// Get the actual Queue instances from queueTasks
const queues = getQueues();

// Ensure strong dashboard password is set
const dashboardPassword = CONFIG.BULL_DASHBOARD_PASSWORD;
if (!dashboardPassword || dashboardPassword === 'admin' || dashboardPassword.length < 8) {
  console.error(
    '❌ SECURITY WARNING: BULL_DASHBOARD_PASSWORD must be set to a strong password (minimum 8 characters)'
  );
  process.exit(1);
}

// Create queue monitor with actual Queue objects
createBullBoard({
  queues: Object.values(queues).map(queue => new BullMQAdapter(queue as Queue)),
  serverAdapter,
  options: {
    uiConfig: {
      boardTitle: 'Juicy Bot Task Dashboard',
      boardLogo: {
        path: 'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@7.0.2/img/apple/64/1f9c3.png',
        width: '30px',
        height: '30px',
      },
    },
  },
});

// Add basic authentication for the dashboard
app.use(
  '/admin/queues',
  basicAuth({
    users: { admin: dashboardPassword },
    challenge: true,
    realm: 'Juicy Bot Dashboard',
  }),
  serverAdapter.getRouter()
);

// Add shutdown handler
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully...');
  await shutdownQueue();
  // other shutdown logic
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully...');
  await shutdownQueue();
  // other shutdown logic
  process.exit(0);
});

// Export the app for use in other modules
export default app;
