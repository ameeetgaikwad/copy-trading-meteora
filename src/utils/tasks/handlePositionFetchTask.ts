import { PublicKey } from '@solana/web3.js';
import { getBot } from '../../bot';
import { storePositionData, clearUserPositionData } from '../tasks/queueTasks';
import { getPositionsWithCustomWallet } from '../../solana/meteora';

/**
 * Payload for position fetching task handler
 */
export interface PositionFetchPayload {
  chatId: number;
  userId: number;
  userWallet: string;
  includeHistory?: boolean;
  filterStatus?: 'open' | 'closed' | 'all';
}
export function formatPositionsMarkdownV1(positions: any[]): string {
  const shortAddr = (addr: string) => (addr.length > 4 ? `…${addr.slice(-4)}` : addr);
  const formatTvl = (val?: number) => (val && val > 0 ? `$${val.toFixed(2)}` : '$0.00');

  // Helper to pad a string to a fixed width
  const pad = (str: string, len: number): string =>
    str.length >= len ? str : str + ' '.repeat(len - str.length);

  // Format each line with fixed-width fields
  const formatLine = (p: any): string => {
    const name = pad(p.poolName, 16);
    const tvl = pad(formatTvl(p.totalValueUsd), 7);
    const addr = shortAddr(p.positionAddress);
    return `• ${name} · ${tvl} · ${addr}`;
  };

  const manual = positions.filter(p => p.positionType === 'manual');
  const copied = positions.filter(p => p.positionType !== 'manual');

  const manualText = manual.length
    ? '```\n' + manual.map(formatLine).join('\n') + '\n```'
    : '```\n' +
      formatLine({ poolName: 'None', positionAddress: 'None', totalValueUsd: 0 }) +
      '\n```';

  const copiedText = copied.length
    ? '```\n' + copied.map(formatLine).join('\n') + '\n```'
    : '```\n' +
      formatLine({ poolName: 'None', positionAddress: 'None', totalValueUsd: 0 }) +
      '\n```';

  return (
    `📊 *Your LP Positions* \n\n` +
    `🔨  *Manual* (${manual.length})\n${manualText}\n` +
    `🤖  *Copied* (${copied.length})\n${copiedText}\n` +
    `Tap any pair for details—or to close that position.`
  );
}

export async function handlePositionFetchTask(payload: PositionFetchPayload) {
  const { chatId, userId, userWallet } = payload;

  const bot = getBot();
  if (!bot) {
    console.error('Bot instance not found');
    return;
  }

  const loadingMsg = await bot.telegram.sendMessage(chatId, '⏳ Fetching your LP positions...');

  try {
    if (typeof global.positionDataMapping === 'undefined') {
      global.positionDataMapping = new Map<string, any>();
    }

    await clearUserPositionData(userId);

    const positions = await getPositionsWithCustomWallet(new PublicKey(userWallet));
    console.log(`Fetched ${positions.length} position(s)`);

    // Generate Markdown v1 LP summary
    const markdownMessage = formatPositionsMarkdownV1(positions);
    // Prepare inline buttons for each position
    const { Markup } = require('telegraf');
    const positionButtons = [];
    let positionIdCounter = 0;

    for (const position of positions) {
      const positionId = `pos_${positionIdCounter++}`;
      await storePositionData(userId, positionId, position);

      const buttonLabel = `${position.poolName} · …${position.positionAddress.slice(-4)}`;
      positionButtons.push([Markup.button.callback(buttonLabel, `view_position_${positionId}`)]);
    }

    // Add common buttons
    positionButtons.push([Markup.button.callback('↩️ Back to Menu', 'main_menu')]);

    // Edit the original loading message
    await bot.telegram.editMessageText(chatId, loadingMsg.message_id, undefined, markdownMessage, {
      parse_mode: 'Markdown',
      link_preview_options: { is_disabled: true },
      ...Markup.inlineKeyboard(positionButtons),
    });
  } catch (error) {
    console.error('Error fetching LP positions:', error);

    await bot.telegram.editMessageText(
      chatId,
      loadingMsg.message_id,
      undefined,
      '🔴 Error fetching positions. Please try again later.',
      { parse_mode: 'Markdown' }
    );
  }
}

// Make sure we have access to the global position data mapping
declare global {
  var positionDataMapping: Map<string, any>;
}
