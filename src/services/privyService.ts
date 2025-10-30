/**
 * Privy service for wallet management and user authentication
 */
import { PrivyClient } from '@privy-io/server-auth';
import { getBotConfig } from '../utils/config';
import { VersionedTransaction } from '@solana/web3.js';
import { decryptHPKEMessage } from '../utils/decryptHPKE';

// Singleton instance
let privyClientInstance: PrivyClient | null = null;

/**
 * Get the Privy client instance, initializing it if necessary
 * @returns PrivyClient instance
 */
export function getPrivyClient(): PrivyClient {
  if (!privyClientInstance) {
    const config = getBotConfig();

    if (!config.privy.enabled) {
      throw new Error(
        'Privy is not enabled. Set USE_PRIVY=true and configure PRIVY_APP_ID and PRIVY_APP_SECRET.'
      );
    }

    const options: any = {};

    // Add wallet API authorization if available
    if (config.privy.authorizationPrivateKey) {
      options.walletApi = {
        authorizationPrivateKey: config.privy.authorizationPrivateKey,
      };
    }

    privyClientInstance = new PrivyClient(config.privy.appId, config.privy.appSecret, options);
  }

  return privyClientInstance;
}

/**
 * Verify a Privy auth token
 * @param token The token to verify
 * @returns User object if token is valid
 */
export async function verifyAuthToken(token: string) {
  const privy = getPrivyClient();
  return await privy.verifyAuthToken(token);
}

/**
 * Get a user by ID
 * @param userId Privy user ID
 * @returns User object
 */
export async function getUser(userId: string) {
  const privy = getPrivyClient();
  return await privy.getUser(userId);
}

/**
 * Create a wallet for a user using direct REST API call
 * This allows us to enforce policy IDs which is not available in the SDK
 *
 * @param userId Privy user ID
 * @param chain The blockchain (solana)
 * @param policyIds Optional policy IDs to enforce
 * @returns Created wallet
 */
export async function createWallet(chain: 'solana' = 'solana', policyIds?: string) {
  const privy = getPrivyClient();
  const config = getBotConfig();
  const policyId = config.privy.policyIds ? policyIds : null;

  try {
    // Use the REST API directly instead of the SDK for better control
    const appId = config.privy.appId;
    const appSecret = config.privy.appSecret;

    // Prepare authorization and headers
    const authString = Buffer.from(`${appId}:${appSecret}`).toString('base64');

    // Create request payload
    const payload: any = {
      chain_type: chain,
    };

    // Add policy IDs if provided
    if (policyId) {
      payload.policy_ids = [policyIds];
    }

    // Make the API request
    const response = await fetch('https://api.privy.io/v1/wallets', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authString}`,
        'privy-app-id': appId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to create wallet: ${response.status} ${errorText}`);
    }

    const wallet = await response.json();
    return wallet;
  } catch (error) {
    console.error('Error creating wallet via REST API:', error);
    // Fall back to SDK method if REST call fails
    return await privy.walletApi.createWallet({
      chainType: chain,
    });
  }
}

/**
 * Update policy IDs for an existing wallet using direct REST API call
 *
 * @param walletId The wallet ID to update
 * @param policyIds Array of policy IDs to set for the wallet
 * @returns Updated wallet information
 */
export async function updateWalletPolicyIds(walletId: string, policyIds: string[]) {
  const config = getBotConfig();
  try {
    const appId = config.privy.appId;
    const appSecret = config.privy.appSecret;

    // Prepare authorization header
    const authString = Buffer.from(`${appId}:${appSecret}`).toString('base64');

    // Create request payload
    const payload = {
      policy_ids: policyIds,
    };

    // Make the API request
    const response = await fetch(`https://api.privy.io/v1/wallets/${walletId}`, {
      method: 'PATCH',
      headers: {
        'privy-app-id': appId,
        Authorization: `Basic ${authString}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to update wallet policy IDs: ${response.status} ${errorText}`);
    }

    const updatedWallet = await response.json();
    return updatedWallet;
  } catch (error) {
    console.error(`Error updating wallet policy IDs for wallet ${walletId}:`, error);
    throw error;
  }
}

/**
 * Update policy ID for an existing wallet (convenience function for single policy)
 *
 * @param walletId The wallet ID to update
 * @param policyId Single policy ID to set for the wallet
 * @returns Updated wallet information
 */
export async function updateWalletPolicyId(walletId: string, policyId: string) {
  const config = getBotConfig();
  const policyIdEnforced = config.privy.policyIds ? config.privy.policyIds : policyId;
  return await updateWalletPolicyIds(walletId, [policyIdEnforced]);
}

/**
 * Get a user's wallet
 * @param userId Privy user ID
 * @param walletId Wallet ID
 * @returns Wallet object
 */
export async function getWallet(walletId: string) {
  const privy = getPrivyClient();
  return await privy.walletApi.getWallet({ id: walletId });
}

/**
 * Sign a transaction using Privy
 * @param userId Privy user ID
 * @param walletId Wallet ID
 * @param transaction Base64 encoded transaction
 * @returns Signed transaction (base64 encoded)
 */
export async function signTransaction(walletId: string, transaction: VersionedTransaction) {
  const privy = getPrivyClient();
  return await privy.walletApi.solana.signTransaction({ walletId, transaction });
}

/**
 * Send a transaction using Privy
 * @param userId Privy user ID
 * @param walletId Wallet ID
 * @param transaction Base64 encoded transaction
 * @param options Options for sending the transaction
 * @returns Transaction signature
 */
export async function sendTransaction(walletId: string, transaction: VersionedTransaction) {
  const privy = getPrivyClient();
  return await privy.walletApi.solana.signAndSendTransaction({
    walletId,
    caip2: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
    transaction,
  });
}

/**
 * Export a wallet's private key using HPKE encryption with a known working public key
 *
 * This provides a simpler approach than the standard exportPrivateKey function
 * by using a known working public key format.
 *
 * @param walletId Privy wallet ID to export
 * @returns Response with the encrypted private key
 */
export async function exportPrivateKey(walletId: string) {
  const config = getBotConfig();
  const appId = config.privy.appId;
  const appSecret = config.privy.appSecret;

  if (!appId || !appSecret) {
    throw new Error('Missing Privy credentials in environment variables');
  }

  // Prepare authorization and headers
  const authString = Buffer.from(`${appId}:${appSecret}`).toString('base64');

  const recipientPublicKey = config.privy.recipientPublicKey;
  const recipientPrivateKey = config.privy.recipientPrivateKey;

  if (!recipientPublicKey || !recipientPrivateKey) {
    throw new Error('Missing Privy recipient credentials in environment variables');
  }

  // Create request payload
  const payload = {
    encryption_type: 'HPKE',
    recipient_public_key: recipientPublicKey,
  };

  try {
    // Make API request
    const response = await fetch(`https://api.privy.io/v1/wallets/${walletId}/export`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authString}`,
        'privy-app-id': appId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    // Get full response text for better debugging
    const responseText = await response.text();
    const parsedResponse = JSON.parse(responseText);

    if (!response.ok) {
      throw new Error(`Failed to export wallet private key: ${response.status} - ${responseText}`);
    }

    const privateKey = await decryptHPKEMessage(
      recipientPrivateKey,
      parsedResponse.encapsulated_key,
      parsedResponse.ciphertext
    );
    try {
      return privateKey;
    } catch (parseError: unknown) {
      throw new Error(
        `Failed to parse response: ${parseError instanceof Error ? parseError.message : String(parseError)} - Raw: ${responseText}`
      );
    }
  } catch (error) {
    console.error('Error in exportPrivateKey:', error);
    throw error;
  }
}

export default {
  getPrivyClient,
  verifyAuthToken,
  getUser,
  createWallet,
  getWallet,
  signTransaction,
  sendTransaction,
  exportPrivateKey,
};
