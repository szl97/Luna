import { logger } from "../logger.js";
import type { Notifier } from "./notifier.js";

/**
 * Telegram Bot 通知
 */
export class TelegramNotifier implements Notifier {
  readonly name = "telegram";
  private botToken: string;
  private chatId: string;

  constructor(botToken: string, chatId: string) {
    this.botToken = botToken;
    this.chatId = chatId;
  }

  async send(title: string, body: string): Promise<void> {
    const url = `https://api.telegram.org/bot${this.botToken}/sendMessage`;
    const text = `*${escapeMarkdown(title)}*\n\n${escapeMarkdown(body)}`;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: this.chatId,
          text,
          parse_mode: "MarkdownV2",
        }),
      });

      if (!response.ok) {
        const errBody = await response.text();
        throw new Error(`HTTP ${response.status}: ${errBody}`);
      }

      logger.info("Telegram 通知发送成功");
    } catch (err) {
      logger.error(`Telegram 通知发送失败: ${err}`);
      throw err;
    }
  }
}

/** 转义 Telegram MarkdownV2 特殊字符 */
function escapeMarkdown(text: string): string {
  return text.replace(/[_*\[\]()~`>#+\-=|{}.!]/g, "\\$&");
}
