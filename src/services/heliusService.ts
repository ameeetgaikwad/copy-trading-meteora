/**
 * Service for managing Helius webhook registrations
 */
import { Helius } from 'helius-sdk';
import { getBotConfig } from '../utils/config';
import axios from 'axios';
import { CONFIG } from '../configs/config';

// Cache for webhook ID to avoid fetching it repeatedly
let webhookIdCache: string | null = null;

/**
 * Sleep function for delays in retry logic
 * @param ms Milliseconds to sleep
 * @returns Promise that resolves after the delay
 */
const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Makes an API call with retry logic for rate limits
 * @param apiCall Function that makes the API call
 * @param maxRetries Maximum number of retry attempts
 * @param initialDelay Initial delay in ms
 * @returns API response
 */
async function callWithRetry<T>(
  apiCall: () => Promise<T>,
  maxRetries = 5,
  initialDelay = 1000
): Promise<T> {
  let retries = 0;
  let delay = initialDelay;

  while (true) {
    try {
      return await apiCall();
    } catch (error: any) {
      // Check if it's a rate limit error
      const isRateLimit =
        error.response?.data?.error?.message === 'rate limit exceeded' ||
        error.message?.includes('rate limit');

      // If not a rate limit error or we've used all retries, throw
      if (!isRateLimit || retries >= maxRetries) {
        throw error;
      }

      // Increment retry counter and calculate next delay
      retries++;

      // Wait before retrying
      await sleep(delay);

      // Exponential backoff - double the delay for next time
      delay *= 2;
    }
  }
}

/**
 * Get the configured Helius instance
 * @returns Helius SDK instance
 */
function getHeliusClient(): Helius {
  const config = getBotConfig();

  if (!config.heliusApiKey) {
    throw new Error('Helius API key is not configured');
  }

  return new Helius(config.heliusApiKey);
}

/**
 * Get the webhook ID for our application
 * @returns The webhook ID from environment variable
 */
async function getWebhookId(): Promise<string> {
  // Return cached ID if available
  if (webhookIdCache) {
    return webhookIdCache;
  }

  // Using the correct webhook ID that we know works
  const webhookId = CONFIG.HELIUS_WEBHOOK_ID || 'null';

  // Log for debugging
  console.log(`Using Helius webhook ID: ${webhookId}`);

  try {
    // Validate that the webhook ID is valid by trying to fetch it
    const helius = getHeliusClient();
    await callWithRetry(() =>
      helius.getWebhookByID(webhookId).catch((error): null => {
        console.error(`Error validating webhook ID ${webhookId}:`, error);
        return null;
      })
    );
  } catch (error) {
    // Log but don't throw - we'll use the ID from env even if validation fails
    console.error(`Error checking webhook ${webhookId}:`, error);
  }

  // Cache the ID
  webhookIdCache = webhookId;
  return webhookId;
}

/**
 * Add an address to be tracked by the Helius webhook
 * @param address Solana address to track
 * @returns Success status
 */
export async function addAddressToWebhook(address: string): Promise<boolean> {
  if (!address || address.trim() === '') {
    console.error('Invalid address provided to addAddressToWebhook');
    return false;
  }

  try {
    console.log(`Adding address to Helius webhook: ${address}`);
    const apiKey = CONFIG.WEBHOOK_API_KEY as string;
    const url = 'https://stream-and-parse-meteora-dlmm-transactions.fly.dev/address';
    const response = await axios.post(
      url,
      { address: address },
      {
        headers: {
          accept: '*/*',
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
        },
      }
    );

    if (response.status === 200) {
      return true;
    } else {
      return false;
    }
  } catch (error) {
    console.error(`Error adding address to webhook: ${address}`, error);
    return false;
  }
}

/**
 * Remove an address from being tracked by the Helius webhook
 * @param address Solana address to stop tracking
 * @returns Success status
 */
export async function removeAddressFromWebhook(address: string): Promise<boolean> {
  if (!address || address.trim() === '') {
    console.error('Invalid address provided to removeAddressFromWebhook');
    return false;
  }

  try {
    const apiKey = CONFIG.WEBHOOK_API_KEY as string;
    const url = `https://stream-and-parse-meteora-dlmm-transactions.fly.dev/address/${address}`;
    const response = await axios.delete(url, {
      headers: {
        accept: '*/*',
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
      },
    });

    if (response.status === 200) {
      return true;
    } else {
      return false;
    }
  } catch (error) {
    console.error(`Error removing address from webhook: ${address}`, error);
    return false;
  }
}

/**
 * Get all addresses currently being tracked by the webhook
 * @returns Array of tracked addresses
 */
export async function getTrackedAddresses(): Promise<string[]> {
  try {
    const webhookId = await getWebhookId();
    const apiKey = CONFIG.HELIUS_API_KEY as string;

    // Get webhook data with retry logic
    const response = await callWithRetry(() =>
      axios.get(`https://api.helius.xyz/v0/webhooks/${webhookId}?api-key=${apiKey}`)
    );

    return response.data.accountAddresses || [];
  } catch (error) {
    console.error('Error getting tracked addresses:', error);
    return [];
  }
}

/**
 * Logs all existing Helius webhooks for debugging
 * @returns Array of webhooks
 */
export async function logAllWebhooks(): Promise<any[]> {
  try {
    const helius = getHeliusClient();

    const webhooks = await callWithRetry(() => helius.getAllWebhooks());

    return webhooks;
  } catch (error) {
    console.error('Error fetching Helius webhooks:', error);
    return [];
  }
}

export default {
  addAddressToWebhook,
  removeAddressFromWebhook,
  getTrackedAddresses,
  logAllWebhooks,
};
