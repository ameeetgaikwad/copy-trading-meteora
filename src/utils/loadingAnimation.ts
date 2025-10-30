/**
 * Minimal progress indicator utility for Telegram
 *
 * Shows a simple clock emoji with text message, no animations or updates
 */

import { Context } from 'telegraf';
import { Message } from 'telegraf/types';

// List of operations that are currently running (using message IDs as keys)
const activeOperations = new Map<string, LoadingAnimation>();

export class LoadingAnimation {
  private ctx: Context;
  private message!: Message;
  private text: string;
  private chatId?: number;
  private key: string = '';
  private statusEmoji: string = '⏳';

  constructor(ctx: Context, text: string) {
    this.ctx = ctx;
    this.text = text;
    this.chatId = ctx.chat?.id;

    // If we have a chat ID, we might need to cancel previous operations
    if (this.chatId) {
      const existingOps = [...activeOperations.values()].filter(op => op.chatId === this.chatId);

      // Cancel all existing operations for this chat
      existingOps.forEach(op => {
        if (op !== this) {
          op.stop().catch(err => console.error('Error stopping previous operation:', err));
        }
      });
    }
  }

  async start(): Promise<void> {
    try {
      // Send initial message using rate-limited safe reply
      this.message = await this.ctx.reply(`${this.statusEmoji} ${this.text}`);

      // Register this animation
      if (this.message) {
        this.key = `${this.message.chat.id}_${this.message.message_id}`;
        activeOperations.set(this.key, this);
      }
    } catch (error) {
      console.error('Error starting progress indicator:', error);
    }
  }

  async stop(completeText?: string): Promise<void> {
    try {
      if (this.key) {
        activeOperations.delete(this.key);
      }

      if (completeText && this.message) {
        // Replace the loading message with the completion message
        try {
          await this.ctx.telegram.editMessageText(
            this.message.chat.id,
            this.message.message_id,
            undefined,
            completeText,
            { parse_mode: 'Markdown' }
          );
        } catch (error) {
          // If edit fails (e.g., due to identical message), send a new message
          console.warn('Error editing message:', error);
          await this.ctx.reply(completeText, { parse_mode: 'Markdown' });
        }
      }
    } catch (error) {
      console.error('Error stopping progress indicator:', error);
    }
  }
}
