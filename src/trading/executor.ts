import { eq, and, gte, sql } from "drizzle-orm";
import { getDb } from "../data/db.js";
import { signalLog, position } from "../data/schema.js";
import { loadBarsFromDb, loadIntradayBarsFromDb } from "../data/updater.js";
import { createStrategy, createComboStrategy } from "../strategy/registry.js";
import { SignalType, type SignalResult } from "../strategy/types.js";
import type { Broker, OrderResult } from "./broker.js";
import { calculateBuyQuantity, calculateSellQuantity, type RiskConfig } from "./risk.js";
import type { Notifier } from "../notify/notifier.js";
import { logger } from "../logger.js";
import type { StockConfig } from "../config.js";

/** 执行结果 */
export interface ExecutionResult {
  symbol: string;
  signal: SignalResult;
  order?: OrderResult;
  skipped: boolean;
  reason: string;
}

/**
 * 交易执行编排器
 * 信号 → 风控检查 → 计算下单数量 → Broker执行 → 记录信号 → 发送通知
 */
export class TradeExecutor {
  private broker: Broker;
  private notifiers: Notifier[];
  private riskConfig: Partial<RiskConfig>;
  private mode: "paper" | "notify_only";

  constructor(
    broker: Broker,
    notifiers: Notifier[],
    riskConfig?: Partial<RiskConfig>,
    mode: "paper" | "notify_only" = "paper"
  ) {
    this.broker = broker;
    this.notifiers = notifiers;
    this.riskConfig = riskConfig ?? {};
    this.mode = mode;
  }

  /**
   * 对单只股票执行策略并交易
   */
  async executeForStock(stockConfig: StockConfig): Promise<ExecutionResult> {
    const { symbol, name, strategy: strategyName, params } = stockConfig;
    logger.info(`开始处理 ${name}(${symbol})，策略: ${strategyName}`);

    // 1. 加载K线数据
    const bars = await loadBarsFromDb(symbol);
    if (bars.length === 0) {
      return {
        symbol,
        signal: { signal: SignalType.HOLD, confidence: 0, price: 0, indicators: {}, reason: "无数据" },
        skipped: true,
        reason: "无历史数据，请先运行 luna update",
      };
    }

    // 2. 运行策略
    const strategy = createStrategy(strategyName, params);
    const signal = strategy.calculate(bars);

    logger.info(
      `${name}(${symbol}): 信号=${signal.signal}, 置信度=${signal.confidence.toFixed(2)}, 原因: ${signal.reason}`
    );

    // 3. 记录信号到数据库
    const db = getDb();
    await db.insert(signalLog).values({
      symbol,
      date: bars[bars.length - 1].date,
      strategy: strategyName,
      signal: signal.signal,
      confidence: signal.confidence,
      price: signal.price,
      indicators: signal.indicators,
      reason: signal.reason,
      executed: false,
    });

    // 4. 仅通知模式
    if (this.mode === "notify_only") {
      if (signal.signal !== SignalType.HOLD) {
        await this.sendNotification(symbol, name, signal);
      }
      return { symbol, signal, skipped: true, reason: "notify_only 模式，仅发送通知" };
    }

    // 5. HOLD 信号不交易
    if (signal.signal === SignalType.HOLD) {
      return { symbol, signal, skipped: true, reason: signal.reason };
    }

    // 6. 风控检查 + 计算下单数量
    const accountInfo = await this.broker.getAccount();
    const positions = await this.broker.getPositions();
    let quantity: number;

    if (signal.signal === SignalType.BUY) {
      quantity = calculateBuyQuantity(
        symbol,
        signal.price,
        accountInfo,
        positions,
        this.riskConfig
      );
    } else {
      quantity = calculateSellQuantity(symbol, positions);
    }

    if (quantity === 0) {
      return { symbol, signal, skipped: true, reason: "风控限制或无持仓" };
    }

    // 7. 执行交易
    let order: OrderResult;
    if (signal.signal === SignalType.BUY) {
      order = await this.broker.buy(symbol, signal.price, quantity);
    } else {
      order = await this.broker.sell(symbol, signal.price, quantity);
    }

    // 8. 发送通知
    await this.sendNotification(symbol, name, signal, order);

    return { symbol, signal, order, skipped: false, reason: order.message };
  }

  /**
   * 批量执行所有股票的策略
   */
  async executeAll(stocks: StockConfig[]): Promise<ExecutionResult[]> {
    const results: ExecutionResult[] = [];
    for (const stock of stocks) {
      try {
        const result = await this.executeForStock(stock);
        results.push(result);
      } catch (err) {
        logger.error(`${stock.name}(${stock.symbol}) 执行失败: ${err}`);
        results.push({
          symbol: stock.symbol,
          signal: { signal: SignalType.HOLD, confidence: 0, price: 0, indicators: {}, reason: "执行异常" },
          skipped: true,
          reason: `执行异常: ${err}`,
        });
      }
    }
    return results;
  }

  /**
   * 盘中执行：日线定方向 + 分时择时
   */
  async executeIntradayForStock(stockConfig: StockConfig): Promise<ExecutionResult> {
    const { symbol, name, intraday } = stockConfig;
    if (!intraday?.enabled || !intraday.strategy) {
      return {
        symbol,
        signal: { signal: SignalType.HOLD, confidence: 0, price: 0, indicators: {}, reason: "未开启盘中策略" },
        skipped: true,
        reason: "未开启盘中策略",
      };
    }

    const strategyName = intraday.strategy;
    const klt = intraday.klt ?? 5;
    logger.info(`[盘中] ${name}(${symbol})，组合策略: ${strategyName}, klt=${klt}`);

    // 1. 加载日线数据 → 分析趋势
    const dailyBars = await loadBarsFromDb(symbol);
    if (dailyBars.length === 0) {
      return {
        symbol,
        signal: { signal: SignalType.HOLD, confidence: 0, price: 0, indicators: {}, reason: "无日线数据" },
        skipped: true,
        reason: "无日线数据，请先运行 luna update",
      };
    }

    const combo = createComboStrategy(strategyName, intraday.params);
    const trend = combo.analyzeTrend(dailyBars);
    logger.info(`[盘中] ${name}(${symbol}): 日线趋势=${trend}`);

    // 2. 加载分时数据 → 分析入场
    const intradayBars = await loadIntradayBarsFromDb(symbol, klt, 5);
    if (intradayBars.length === 0) {
      return {
        symbol,
        signal: { signal: SignalType.HOLD, confidence: 0, price: 0, indicators: {}, reason: "无分时数据" },
        skipped: true,
        reason: "无分时数据，请先运行 luna update --intraday",
      };
    }

    const signal = combo.analyzeEntry(intradayBars, trend);
    logger.info(
      `[盘中] ${name}(${symbol}): 信号=${signal.signal}, 原因: ${signal.reason}`
    );

    // 3. 信号去重：查询当日是否已有同方向信号被执行
    if (signal.signal !== SignalType.HOLD) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const db = getDb();
      const existingSignals = await db
        .select()
        .from(signalLog)
        .where(
          and(
            eq(signalLog.symbol, symbol),
            eq(signalLog.signal, signal.signal),
            eq(signalLog.executed, true),
            gte(signalLog.date, todayStr)
          )
        );

      if (existingSignals.length > 0) {
        logger.info(`[盘中] ${name}(${symbol}): 当日已有${signal.signal}信号被执行，跳过`);
        return { symbol, signal, skipped: true, reason: `当日已执行过${signal.signal}信号` };
      }
    }

    // 4. 记录信号
    const db = getDb();
    const today = new Date().toISOString().slice(0, 10);
    await db.insert(signalLog).values({
      symbol,
      date: today,
      strategy: strategyName,
      signal: signal.signal,
      confidence: signal.confidence,
      price: signal.price,
      indicators: signal.indicators,
      reason: signal.reason,
      executed: false,
    });

    // 5. 仅通知模式
    if (this.mode === "notify_only") {
      if (signal.signal !== SignalType.HOLD) {
        await this.sendNotification(symbol, name, signal);
      }
      return { symbol, signal, skipped: true, reason: "notify_only 模式" };
    }

    // 6. HOLD 不交易
    if (signal.signal === SignalType.HOLD) {
      return { symbol, signal, skipped: true, reason: signal.reason };
    }

    // 7. 风控 + 计算下单数量
    const accountInfo = await this.broker.getAccount();
    const positions = await this.broker.getPositions();
    let quantity: number;

    if (signal.signal === SignalType.BUY) {
      quantity = calculateBuyQuantity(symbol, signal.price, accountInfo, positions, this.riskConfig);
    } else {
      quantity = calculateSellQuantity(symbol, positions);
    }

    if (quantity === 0) {
      return { symbol, signal, skipped: true, reason: "风控限制或无持仓" };
    }

    // 8. 执行交易
    let order: OrderResult;
    if (signal.signal === SignalType.BUY) {
      order = await this.broker.buy(symbol, signal.price, quantity);
    } else {
      order = await this.broker.sell(symbol, signal.price, quantity);
    }

    // 标记信号已执行
    // (update the latest signal log entry for today)
    await db.execute(
      sql`UPDATE signal_log SET executed = true WHERE symbol = ${symbol} AND date = ${today} AND strategy = ${strategyName} AND signal = ${signal.signal} ORDER BY id DESC LIMIT 1`
    );

    // 9. 发送通知
    await this.sendNotification(symbol, name, signal, order);

    return { symbol, signal, order, skipped: false, reason: order.message };
  }

  /** 发送通知 */
  private async sendNotification(
    symbol: string,
    name: string,
    signal: SignalResult,
    order?: OrderResult
  ): Promise<void> {
    const directionText = signal.signal === SignalType.BUY ? "买入" : "卖出";
    let title = `Luna ${directionText}信号: ${name}(${symbol})`;
    let body = `信号: ${signal.signal}\n`;
    body += `价格: ¥${signal.price}\n`;
    body += `原因: ${signal.reason}\n`;
    body += `置信度: ${(signal.confidence * 100).toFixed(0)}%\n`;

    if (order) {
      body += `\n--- 交易结果 ---\n`;
      body += `状态: ${order.success ? "成功" : "失败"}\n`;
      body += `数量: ${order.quantity}股\n`;
      body += `金额: ¥${order.amount.toFixed(2)}\n`;
      body += `佣金: ¥${order.commission.toFixed(2)}\n`;
      if (order.stampTax > 0) body += `印花税: ¥${order.stampTax.toFixed(2)}\n`;
      body += `备注: ${order.message}\n`;
    }

    for (const notifier of this.notifiers) {
      try {
        await notifier.send(title, body);
      } catch (err) {
        logger.error(`通知发送失败 (${notifier.name}): ${err}`);
      }
    }
  }
}
