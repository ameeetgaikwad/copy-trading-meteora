/**
 * Referral commands for the bot
 */
import { Context, Markup } from 'telegraf';
import { Update } from 'telegraf/typings/core/types/typegram';
import { getUserByTelegramId } from '../../db/userDb';
import * as referralService from '../../services/referralService';

/**
 * Handle the referral command to show user's referral code and stats
 * @param ctx Telegram context
 */
export async function handleReferralCommand(ctx: Context): Promise<void> {
  try {
    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    // Get the user data
    const user = await getUserByTelegramId(telegramId);
    if (!user) {
      await ctx.reply('❌ User not found. Please use /start to set up your account.');
      return;
    }

    // If user doesn't have a referral code yet, generate one
    let referralCode = user.referral_code;
    if (!referralCode) {
      referralCode = await referralService.assignReferralCode(user.id);
      if (!referralCode) {
        throw new Error('Failed to generate referral code');
      }
    }

    // Get referral stats
    const referrals = await referralService.getUserReferrals(user.id);
    const referralCount = referrals ? referrals.length : 0;
    const remainingUses = Math.max(0, 5 - referralCount);

    // Calculate total LP volume from all referrals
    let totalVolume = 0;
    if (referrals) {
      totalVolume = referrals.reduce((sum, ref) => sum + (ref.total_lp_volume || 0), 0);
    }

    // Create the referral link
    const botUsername = ctx.botInfo?.username || 'met_copy_bot';
    const referralLink = `https://t.me/${botUsername}?start=${referralCode}`;

    // Create message with referral info

    const message = `🧢 *Referral Program*

Rewards coming soon — past invites will count too.
_You’ll earn based on the LP volume your referrals generate._

🔗 *Your Code*: \`${referralCode}\`
👥 *Invited*: ${referralCount} users
🎯 *Uses left*: ${remainingUses}
💧 *Total LP Volume*: $${totalVolume.toFixed(2)}

📨 *Invite friends*:
\`${referralLink}\`
You can invite up to 5 people. Only their activity will count for rewards.`;

    const chatMessage =
      `\n\n Juicy🧃 — Your Smoothest way to LP on Solana\n` +
      `Join now: ${referralLink}\n\n` +
      `💰 Your LP helps me earn rewards — let’s get juicy together!`;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.switchToChat('📤 Share Referral', chatMessage)],
      [Markup.button.callback('🔙 Back to Menu', 'main_menu')],
    ]);

    // Then send the full message with buttons
    await ctx.reply(message, {
      parse_mode: 'Markdown',
      ...keyboard,
    });
  } catch (error) {
    console.error('Error handling referral command:', error);
    await ctx.reply('🔴 Error retrieving your referral information. Please try again later.');
  }
}

/**
 * Register referral command button handlers
 * @param bot Telegraf bot instance
 */
export function registerReferralButtons(bot: any): void {
  // View referrals button
  bot.action('view_referrals', async (ctx: Context<Update>) => {
    try {
      await ctx.answerCbQuery();
      await showUserReferrals(ctx);
    } catch (error) {
      console.error('Error showing referrals:', error);
      await ctx.answerCbQuery('Error retrieving referrals');
    }
  });

  // Back to referrals button
  bot.action('show_referrals', async (ctx: Context<Update>) => {
    try {
      await ctx.answerCbQuery();
      await ctx.deleteMessage().catch(() => {});
      await handleReferralCommand(ctx);
    } catch (error) {
      console.error('Error returning to referrals:', error);
      await ctx.answerCbQuery('Error showing referrals');
    }
  });
}

/**
 * Show the list of users referred by the current user
 * @param ctx Telegram context
 */
async function showUserReferrals(ctx: Context): Promise<void> {
  try {
    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    // Get user data
    const user = await getUserByTelegramId(telegramId);
    if (!user || !user.id) {
      await ctx.reply('❌ User not found. Please use /start to set up your account.');
      return;
    }

    // Get referrals
    const referrals = await referralService.getUserReferrals(user.id);

    if (!referrals || referrals.length === 0) {
      await ctx.reply(
        "You haven't referred any users yet. Share your referral code to start inviting!",
        {
          reply_markup: Markup.inlineKeyboard([
            [Markup.button.callback('🔙 Back to Referrals', 'show_referrals')],
          ]).reply_markup,
        }
      );
      return;
    }

    // Build message with referral list
    let message = `👥 *Your Referrals (${referrals.length})*\n\n`;

    referrals.forEach((referral, index) => {
      const username = referral.referred?.username
        ? `@${referral.referred.username}`
        : `${referral.referred?.first_name || 'User'} ${referral.referred?.last_name || ''}`.trim();

      const lpVolume = referral.total_lp_volume || 0;
      const date = new Date(referral.created_at).toLocaleDateString();

      message += `${index + 1}. ${username}\n`;
      message += `   • Joined: ${date}\n`;
      message += `   • LP Volume: ${lpVolume.toFixed(2)} SOL\n\n`;
    });

    await ctx.reply(message, {
      parse_mode: 'Markdown',
      reply_markup: Markup.inlineKeyboard([
        [Markup.button.callback('🔙 Back to Referrals', 'show_referrals')],
      ]).reply_markup,
    });
  } catch (error) {
    console.error('Error showing user referrals:', error);
    await ctx.reply('🔴 Error retrieving your referrals. Please try again later.');
  }
}
