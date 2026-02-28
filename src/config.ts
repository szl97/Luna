import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";

/** 盘中策略配置 */
export interface IntradayConfig {
  enabled: boolean;
  strategy: string;       // "combo-dual-ma"
  klt: number;            // 5
  params?: Record<string, number>;
}

/** 股票配置 */
export interface StockConfig {
  symbol: string;
  name: string;
  strategy: string;
  params?: Record<string, number>;
  intraday?: IntradayConfig;
}

/** 通知渠道配置 */
export interface NotifyChannelConfig {
  type: "console" | "wechat" | "telegram";
  sendkey?: string;
  botToken?: string;
  chatId?: string;
}

/** 完整配置类型 */
export interface LunaConfig {
  stocks: StockConfig[];
  data: {
    historyYears: number;
    adjust: string;
  };
  database: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
  backtest: {
    initialCash: number;
    commissionRate: number;
    stampTaxRate: number;
    slippage: number;
  };
  trading: {
    mode: "paper" | "notify_only";
    risk: {
      maxPositionPct: number;
      maxTotalPositionPct: number;
    };
  };
  notify: {
    channels: NotifyChannelConfig[];
  };
  scheduler: {
    strategyRunTime: string;
    timezone: string;
    intraday?: {
      enabled: boolean;
      intervalMinutes: number;
    };
  };
}

/** 默认配置值 */
const defaults: LunaConfig = {
  stocks: [],
  data: { historyYears: 3, adjust: "qfq" },
  database: {
    host: "localhost",
    port: 5432,
    user: "luna",
    password: "luna",
    database: "luna",
  },
  backtest: {
    initialCash: 100000,
    commissionRate: 0.0003,
    stampTaxRate: 0.001,
    slippage: 0.002,
  },
  trading: {
    mode: "paper",
    risk: { maxPositionPct: 0.25, maxTotalPositionPct: 0.8 },
  },
  notify: { channels: [{ type: "console" }] },
  scheduler: { strategyRunTime: "15:30", timezone: "Asia/Shanghai" },
};

/**
 * 加载配置文件
 * 优先读取 config/config.yaml，找不到则返回默认配置
 */
export function loadConfig(): LunaConfig {
  const configPath = path.resolve(process.cwd(), "config", "config.yaml");

  if (!fs.existsSync(configPath)) {
    // 如果没有配置文件，尝试加载示例配置
    const examplePath = path.resolve(
      process.cwd(),
      "config",
      "config.example.yaml"
    );
    if (fs.existsSync(examplePath)) {
      const raw = fs.readFileSync(examplePath, "utf-8");
      return mergeConfig(defaults, parse(raw));
    }
    return defaults;
  }

  const raw = fs.readFileSync(configPath, "utf-8");
  return mergeConfig(defaults, parse(raw));
}

/** 深度合并配置（用户配置覆盖默认值） */
function mergeConfig(base: LunaConfig, override: Partial<LunaConfig>): LunaConfig {
  return {
    stocks: override.stocks ?? base.stocks,
    data: { ...base.data, ...override.data },
    database: { ...base.database, ...override.database },
    backtest: { ...base.backtest, ...override.backtest },
    trading: {
      mode: override.trading?.mode ?? base.trading.mode,
      risk: { ...base.trading.risk, ...override.trading?.risk },
    },
    notify: {
      channels: override.notify?.channels ?? base.notify.channels,
    },
    scheduler: {
      ...base.scheduler,
      ...override.scheduler,
      intraday: override.scheduler?.intraday ?? base.scheduler.intraday,
    },
  };
}
