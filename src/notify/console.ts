import type { Notifier } from "./notifier.js";

/**
 * 控制台通知（兜底方案）
 */
export class ConsoleNotifier implements Notifier {
  readonly name = "console";

  async send(title: string, body: string): Promise<void> {
    const divider = "─".repeat(50);
    console.log();
    console.log(divider);
    console.log(`  🔔 ${title}`);
    console.log(divider);
    for (const line of body.split("\n")) {
      console.log(`  ${line}`);
    }
    console.log(divider);
    console.log();
  }
}
