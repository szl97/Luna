import { logger } from "../logger.js";
import type { Notifier } from "./notifier.js";

/**
 * Server酱微信推送
 * https://sct.ftqq.com/
 */
export class WechatNotifier implements Notifier {
  readonly name = "wechat";
  private sendkey: string;

  constructor(sendkey: string) {
    this.sendkey = sendkey;
  }

  async send(title: string, body: string): Promise<void> {
    const url = `https://sctapi.ftqq.com/${this.sendkey}.send`;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          desp: body.replace(/\n/g, "\n\n"), // Server酱使用 Markdown，需要双换行
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      if (result.code !== 0) {
        throw new Error(result.message || "发送失败");
      }

      logger.info("Server酱微信推送成功");
    } catch (err) {
      logger.error(`Server酱推送失败: ${err}`);
      throw err;
    }
  }
}
