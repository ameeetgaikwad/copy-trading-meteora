import { Context, Markup } from 'telegraf';
import { handleWalletCommand } from './walletCommands';
import { showSettings } from './settingsCommands';
import { showTrackedTraders, startStepByStepTraderAddition } from './traderCommands';
import { showUserPositions } from './positionalCommands';
import { startManualLPCreation } from './lpCommands';
import { fetchSolanaBalanceKit } from '../../utils/tokenUtils/tokenDetails';
import { getSolPrice } from '../../utils/tokenUtils/tokenPrices';
import { getOrCreateUser, getTrackedTraders, getUserPositions } from '../../services/userService';
import { retryTelegramOperation } from '../mainUserCommands';
import { Message } from 'telegraf/types';
import { handleReferralCommand } from './referralCommands';

// Store arrays of meme GIFs
const cryingMemeGifs = [
  'https://media.giphy.com/media/d2lcHJTG5Tscg/giphy.gif', // Michael Jordan crying
  'https://media.giphy.com/media/L95W4wv8nnb9K/giphy.gif', // Baby crying
  'https://media.giphy.com/media/10tIjpzIu8fe0/giphy.gif', // Dawson's Creek crying
  'https://media.giphy.com/media/OPU6wzx8JrHna/giphy.gif', // Girl crying into pillow
  'https://media.giphy.com/media/2rtQMJvhzOnRe/giphy.gif', // Tobey Maguire crying
];

const happyMemeGifs = [
  'https://media.giphy.com/media/LdOyjZ7io5Msw/giphy.gif', // Happy dancing
  'https://media.giphy.com/media/5GoVLqeAOo6PK/giphy.gif', // Excited kid
  'https://media.giphy.com/media/11sBLVxNs7v6WA/giphy.gif', // Money falling
  'https://media.giphy.com/media/3o6UB5RrlQuMfZp82Y/giphy.gif', // Money dance
  'https://media.giphy.com/media/YJjvTqoRFgZaM/giphy.gif', // Thumbs up
];

/**
 * Generate a mock transaction hash for simulated transactions
 * @returns A random transaction hash
 */
export function generateMockTxHash(): string {
  // Generate a random 64-character hex string (Solana tx signature format)
  return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

/**
 * Send a random happy meme GIF
 * @param ctx Telegram context
 * @param message Optional caption for the GIF
 */
export async function sendRandomHappyMemeGif(ctx: Context, message?: string): Promise<void> {
  try {
    const gif = happyMemeGifs[Math.floor(Math.random() * happyMemeGifs.length)];
    if (message) {
      await ctx.replyWithAnimation(gif, { caption: message });
    } else {
      await ctx.replyWithAnimation(gif);
    }
  } catch (error) {
    console.error('Error sending happy meme gif:', error);
    if (message) {
      await ctx.reply(message); // Fallback to just the message if GIF fails
    }
  }
}

/**
 * Send a random crying meme GIF
 * @param ctx Telegram context
 * @param message Optional caption for the GIF
 */
export async function sendRandomCryingMemeGif(ctx: Context, message?: string): Promise<void> {
  try {
    const gif = cryingMemeGifs[Math.floor(Math.random() * cryingMemeGifs.length)];
    if (message) {
      await ctx.replyWithAnimation(gif, { caption: message });
    } else {
      await ctx.replyWithAnimation(gif);
    }
  } catch (error) {
    console.error('Error sending crying meme gif:', error);
    if (message) {
      await ctx.reply(message); // Fallback to just the message if GIF fails
    }
  }
}

/**
 * Format a number with commas and proper decimal places
 * @param num Number to format
 * @param digits Number of decimal digits (default: 2)
 * @returns Formatted number string
 */
export function formatNumber(num: number, digits = 2): string {
  if (num === undefined || num === null) return '0';

  // For very small numbers
  if (num < 0.01 && num > 0) {
    return '< 0.01';
  }

  // Regular formatting with commas
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(num);
}

/**
 * Show the main menu
 * @param ctx Telegram context
 */
export async function showMainMenu(ctx: Context, loadingMessage?: Message): Promise<void> {
  const user = await getOrCreateUser(ctx);
  const walletAddress = user.wallet_address;
  const traders = await getTrackedTraders(user.id);
  const positions = await getUserPositions(user.id);

  const { balance } = await fetchSolanaBalanceKit(walletAddress);
  const solPrice = await getSolPrice();
  const solscanUrl = `https://solscan.io/account/${walletAddress}`;

  const message = `
*🧃 Juicy: Your Gateway to Solana LPs*

*💰 SOL Price:* \`$${solPrice}\`

*💳 Your Wallet*
      ↳ \`${walletAddress}\` [🅴](${solscanUrl})
      ↳ *Balance:* \`${balance} SOL\`
      ↳ *Active Positions:* \`${positions.length}\`
      ↳ *Traders Copying:* \`${traders.length}\`

[Telegram](https://t.me/juicy_ag) | [Twitter](https://x.com/juicy_ag) | [Website](https://docs.juicy.ag)
`;

  const keyboard = Markup.inlineKeyboard([
    [
      Markup.button.callback('✨ Buy & Sell', 'buy_sell'),
      Markup.button.callback('📊 My Positions', 'show_positions'),
    ],
    [Markup.button.callback('🚀 Start Copying LP', 'start_copying')],
    [
      Markup.button.callback('🧑‍💼 Copied Traders', 'show_traders'),
      Markup.button.callback('💳 Wallet', 'show_wallet'),
    ],
    [Markup.button.callback('🌊 Open LP Position', 'create_lp')],
    [
      Markup.button.callback('ℹ️ Help', 'help'),
      Markup.button.callback('📘 Tutorials', 'tutorials'),
      Markup.button.callback('🧢 Referral', 'show_referrals'),
    ],
    [
      Markup.button.callback('🛠️ Settings', 'show_settings'),
      Markup.button.callback('❌ Close', 'close'),
    ],
  ]);
  await ctx.telegram.editMessageText(ctx.chat!.id, loadingMessage.message_id, undefined, message, {
    parse_mode: 'Markdown',
    ...keyboard,
    link_preview_options: { is_disabled: true },
  });
  return;
}

/**
 * Register main menu button handlers
 * @param bot Telegraf bot instance
 */

export function registerMainMenuButtons(bot: any): void {
  // Main menu button
  bot.action('main_menu', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage().catch(() => {}); // Delete current message if possible
      await showMainMenu(ctx);
    } catch (error) {
      console.error('Error showing main menu:', error);
      await ctx.answerCbQuery('Error showing menu');
    }
  });
  bot.action('buy_sell', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    await ctx.reply('Paste token contract to begin buy & sell ↔️');
  });

  bot.action('close', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
  });

  // Show wallet button
  bot.action('show_wallet', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    // Call the actual wallet command handler
    await handleWalletCommand(ctx);
  });

  bot.action('help', async (ctx: Context) => {
    try {
      const helpText =
        `🧃 *Juicy: Help Commands*\n\n` +
        `*Basic Commands:*\n` +
        `/start - Create account and wallet\n` +
        `/wallet - View your wallet details\n` +
        `/traders - Manage traders to copy lp\n` +
        `/positions - View your current positions\n` +
        `/settings - Configure settings\n` +
        `/open - Manually create LP position\n` +
        `/help - Show this help message\n\n` +
        `*Support:*\n` +
        `For assistance, contact `; // Escape underscore with backslash in Markdown

      await retryTelegramOperation(async () => {
        await ctx.reply(helpText, { parse_mode: 'Markdown' });
      });
    } catch (error) {
      console.error('Error showing help:', error);
      // Try again with HTML formatting as a fallback
      try {
        const helpTextHtml =
          `🧃<b>Juicy: Help Commands </b>\n\n` +
          `<b>Basic Commands:</b>\n` +
          `/start - Create account and wallet\n` +
          `/wallet - View your wallet details\n` +
          `/traders - Manage traders to copy lp\n` +
          `/positions - View your current positions\n` +
          `/settings - Configure settings\n` +
          `/help - Show this help message\n\n` +
          `<b>Support:</b>\n` +
          `For assistance, contact `;

        await ctx.reply(helpTextHtml, { parse_mode: 'HTML' });
      } catch (htmlError) {
        // As a last resort, send without parse mode
        await ctx.reply('Error displaying help. Please try again later.');
      }
    }
  });

  // Show settings button
  bot.action('show_settings', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    await showSettings(ctx);
  });

  // Show traders button
  bot.action('show_traders', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    await showTrackedTraders(ctx);
  });

  // Show positions button
  bot.action('show_positions', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    await showUserPositions(ctx);
  });

  // Create LP button
  bot.action('create_lp', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    await startManualLPCreation(ctx);
  });

  bot.action('start_copying', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage().catch(() => {});
      await startStepByStepTraderAddition(ctx);
    } catch (error) {
      console.error('Error starting trader addition:', error);
      await ctx.answerCbQuery('Error processing your request');
    }
  });

  bot.action('show_referrals', async (ctx: Context) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    await handleReferralCommand(ctx);
  });

  bot.action('tutorials', async (ctx: Context) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage().catch(() => {});

      const gitbookUrl = 'https://docs.juicy.ag';
      const messageText = 'Dive deeper into Juicy! 📘 Explore our comprehensive tutorials and documentation here:';

      const keyboard = Markup.inlineKeyboard([
        Markup.button.url('Learn More', gitbookUrl)
      ]);

      await ctx.reply(messageText, { ...keyboard, link_preview_options: { is_disabled: true }, parse_mode: 'Markdown' });
    } catch (error) {
      console.error('Error handling tutorials button:', error);
      await ctx.reply('An error occurred while trying to open the tutorials. Please try again later.');
    }
  });
}
