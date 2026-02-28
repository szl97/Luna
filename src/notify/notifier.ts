import type { NotifyChannelConfig } from "../config.js";
import { ConsoleNotifier } from "./console.js";
import { WechatNotifier } from "./wechat.js";
import { TelegramNotifier } from "./telegram.js";

/** 通知接口 */
export interface Notifier {
  readonly name: string;
  send(title: string, body: string): Promise<void>;
}

/**
 * 根据配置创建通知器列表
 */
export function createNotifiers(channels: NotifyChannelConfig[]): Notifier[] {
  const notifiers: Notifier[] = [];

  for (const ch of channels) {
    switch (ch.type) {
      case "console":
        notifiers.push(new ConsoleNotifier());
        break;
      case "wechat":
        if (ch.sendkey) {
          notifiers.push(new WechatNotifier(ch.sendkey));
        }
        break;
      case "telegram":
        if (ch.botToken && ch.chatId) {
          notifiers.push(new TelegramNotifier(ch.botToken, ch.chatId));
        }
        break;
    }
  }

  // 至少保留一个控制台通知
  if (notifiers.length === 0) {
    notifiers.push(new ConsoleNotifier());
  }

  return notifiers;
}
