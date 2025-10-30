import { getBot } from '../../bot';
import { getPositionByAddress } from '../../services/userService';
import { getSupabaseClient } from '../../db/supabaseClient';
import { CONFIG } from '../../configs/config';

/**
 * Payload for generating and sending PnL card
 */
export interface PnlCardPayload {
  chatId: number;
  messageId?: number;
  userId: number;
  positionAddress: string;
  caption?: string;
}

/**
 * Calculate human-readable duration from timestamps
 */
function calculateDuration(createdAt: string, closedAt?: string | null): string {
  const startTime = new Date(createdAt).getTime();
  const endTime = closedAt ? new Date(closedAt).getTime() : Date.now();
  const durationMs = endTime - startTime;

  // Handle negative duration (shouldn't happen but just in case)
  if (durationMs < 0) {
    return '0s';
  }

  const days = Math.floor(durationMs / (1000 * 60 * 60 * 24));
  const hours = Math.floor((durationMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((durationMs % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((durationMs % (1000 * 60)) / 1000);

  if (days > 0) {
    return `${days}d ${hours}h`;
  } else if (hours > 0) {
    return `${hours}h ${minutes}m`;
  } else if (minutes > 0) {
    return `${minutes}m`;
  } else if (seconds > 0) {
    return `${seconds}s`;
  } else {
    // For very short durations (less than 1 second)
    return '<1s';
  }
}

/**
 * Get user's referral URL from their referral code
 */
async function getUserReferralUrl(userId: number): Promise<string> {
  try {
    // Skip if Supabase is not enabled
    if (CONFIG.USE_SUPABASE !== 'true') {
      return 'https://t.me/juicy_ag_bot';
    }

    const supabase = getSupabaseClient();
    const { data: userData, error } = await supabase
      .from('users')
      .select('referral_code')
      .eq('id', userId)
      .single();

    if (error || !userData?.referral_code) {
      console.warn(`No referral code found for user ${userId}, using default URL`);
      return 'https://t.me/juicy_ag_bot';
    }

    // Generate referral URL with the user's referral code
    return `https://t.me/juicy_ag_bot?start=${userData.referral_code}`;
  } catch (error) {
    console.error(`Error fetching referral code for user ${userId}:`, error);
    return 'https://t.me/juicy_ag_bot';
  }
}

/**
 * Handler for the PNL_CARD task
 */
export async function handlePnlCardTask(payload: PnlCardPayload) {
  const { chatId, messageId, userId, positionAddress } = payload;

  try {
    // Send initial processing message
    await sendProcessingMessage(chatId, messageId);

    // Get position data and validate
    const position = await getAndValidatePosition(positionAddress, userId);

    // Calculate PnL data
    const pnlData = calculatePnlData(position);

    // Update processing message with calculated values
    await updateProcessingMessage(chatId, messageId, pnlData);

    // Generate and send PnL card
    const result = await generateAndSendPnlCard(chatId, messageId, userId, pnlData);

    return result;
  } catch (error) {
    console.error('Error in handlePnlCard task:', error);
    await sendErrorMessage(chatId, messageId, positionAddress, error);
    
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      chatId,
      messageId,
      userId,
      positionAddress,
    };
  }
}

// Helper function to send initial processing message
async function sendProcessingMessage(chatId: number, messageId?: number): Promise<void> {
  if (!messageId) return;

  try {
    await getBot().telegram.editMessageText(
      chatId,
      messageId,
      undefined,
      `🎨 *Generating PnL Card...*\n\n` +
        `Fetching position data...\n\n` +
        `Please wait while we create your card...`,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error sending processing notification:', error);
  }
}

// Helper function to get and validate position
async function getAndValidatePosition(positionAddress: string, userId: number) {
  const position = await getPositionByAddress(positionAddress);
  
  if (!position) {
    throw new Error(`Position not found with address: ${positionAddress}`);
  }

  if (position.user_id !== userId) {
    throw new Error('Position does not belong to this user');
  }

  return position;
}

// Helper function to calculate PnL data
function calculatePnlData(position: any) {
  const deposits = position.total_value_usd || 0;
  const currentValue = position.status === 'closed' 
    ? (position.total_value_usd_closed || 0)
    : (position.total_value_usd || 0);
  
  const pnlAbs = currentValue - deposits;
  const pnlPct = deposits > 0 ? (pnlAbs / deposits) * 100 : 0;
  const poolSymbol = `${position.token0_symbol}/${position.token1_symbol}`;
  const humanDuration = calculateDuration(position.created_at, position.closed_at);

  return {
    position,
    deposits,
    currentValue,
    pnlAbs,
    pnlPct,
    poolSymbol,
    humanDuration
  };
}

// Helper function to update processing message
async function updateProcessingMessage(chatId: number, messageId: number | undefined, pnlData: any): Promise<void> {
  if (!messageId) return;

  try {
    await getBot().telegram.editMessageText(
      chatId,
      messageId,
      undefined,
      `🎨 *Generating PnL Card...*\n\n` +
        `Pool: ${pnlData.poolSymbol}\n` +
        `PnL: ${pnlData.pnlPct > 0 ? '+' : ''}${pnlData.pnlPct.toFixed(2)}% (${pnlData.pnlAbs > 0 ? '+' : ''}$${pnlData.pnlAbs.toFixed(2)})\n` +
        `Duration: ${pnlData.humanDuration}\n\n` +
        `Creating your card...`,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error updating processing notification:', error);
  }
}

// Helper function to generate and send PnL card
async function generateAndSendPnlCard(chatId: number, messageId: number | undefined, userId: number, pnlData: any) {
  // Get user's referral URL
  const referralUrl = await getUserReferralUrl(userId);

  // Prepare API payload
  const apiPayload = {
    pool_symbol: pnlData.poolSymbol,
    token0_mint: pnlData.position.token0_mint,
    token1_mint: pnlData.position.token1_mint,
    pool_address: pnlData.position.pool_address,
    pnl_abs: pnlData.pnlAbs,
    pnl_pct: pnlData.pnlPct,
    deposits: pnlData.deposits,
    human_duration: pnlData.humanDuration,
    referral_url: referralUrl,
  };

  // Generate PnL card image
  const imageBuffer = await fetchPnlCardImage(apiPayload);

  // Delete processing message
  if (messageId) {
    try {
      await getBot().telegram.deleteMessage(chatId, messageId);
    } catch (error) {
      console.error('Error deleting processing message:', error);
    }
  }

  // Send PnL card image
  const sentMessage = await getBot().telegram.sendPhoto(
    chatId,
    { source: imageBuffer },
    {
      // No caption - just the image
      // No reply markup - just the image
    }
  );

  return {
    success: true,
    messageId: sentMessage.message_id,
    chatId,
    userId,
    positionAddress: pnlData.position.position_address,
    poolSymbol: pnlData.poolSymbol,
    pnlAbs: pnlData.pnlAbs,
    pnlPct: pnlData.pnlPct,
    deposits: pnlData.deposits,
    currentValue: pnlData.currentValue,
    duration: pnlData.humanDuration,
    status: pnlData.position.status,
    referralUrl,
    imageSize: imageBuffer.length,
  };
}

// Helper function to fetch PnL card image with timeout
async function fetchPnlCardImage(apiPayload: any): Promise<Buffer> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

  try {
    const response = await fetch('https://pnl-ts.fly.dev/render', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(apiPayload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`PnL card API error: ${response.status} - ${errorText}`);
    }

    const imageBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(imageBuffer);

    if (buffer.length === 0) {
      throw new Error('Received empty image from PnL card API');
    }

    return buffer;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('PnL card API request timed out after 30 seconds');
    }
    throw error;
  }
}

// Helper function to send error message
async function sendErrorMessage(chatId: number, messageId: number | undefined, positionAddress: string, error: unknown): Promise<void> {
  try {
    const errorMessage = `🔴 *PnL Card Generation Failed*\n\n` +
      `Position: ${positionAddress.slice(0, 8)}...${positionAddress.slice(-8)}\n` +
      `Error: ${error instanceof Error ? error.message : String(error)}\n\n` +
      `Please try again later.`;

    if (messageId) {
      await getBot().telegram.editMessageText(
        chatId,
        messageId,
        undefined,
        errorMessage,
        { parse_mode: 'Markdown' }
      );
    } else {
      await getBot().telegram.sendMessage(
        chatId,
        errorMessage,
        { parse_mode: 'Markdown' }
      );
    }
  } catch (err) {
    console.error('Error sending failure notification:', err);
  }
} 