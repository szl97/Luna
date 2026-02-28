import type { DailyBar } from "../data/fetcher.js";
import { type BaseStrategy, type ComboStrategy, SignalType } from "../strategy/types.js";
import {
  DEFAULT_COMMISSION_RATE,
  MIN_COMMISSION,
  STAMP_TAX_RATE,
  DEFAULT_SLIPPAGE,
  LOT_SIZE,
} from "../constants.js";
import { logger } from "../logger.js";
import { calculateMetrics } from "./metrics.js";

/** 回测配置 */
export interface BacktestConfig {
  initialCash: number;
  commissionRate: number;
  stampTaxRate: number;
  slippage: number;
}

/** 交易记录 */
export interface TradeRecord {
  date: string;
  direction: "BUY" | "SELL";
  price: number;        // 成交价（含滑点）
  quantity: number;
  amount: number;        // 成交金额
  commission: number;
  stampTax: number;
  reason: string;
  cashAfter: number;
  positionAfter: number;
}

/** 回测结果 */
export interface BacktestResult {
  totalReturn: number;
  annualReturn: number;
  maxDrawdown: number;
  sharpeRatio: number;
  winRate: number;
  totalTrades: number;
  profitFactor: number;
  finalValue: number;
  trades: TradeRecord[];
  equityCurve: { date: string; value: number }[];
  startDate: string;
  endDate: string;
  tradingDays: number;
}

const DEFAULT_CONFIG: BacktestConfig = {
  initialCash: 100000,
  commissionRate: DEFAULT_COMMISSION_RATE,
  stampTaxRate: STAMP_TAX_RATE,
  slippage: DEFAULT_SLIPPAGE,
};

/**
 * 回测引擎
 */
export class BacktestEngine {
  private config: BacktestConfig;

  constructor(config?: Partial<BacktestConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * 执行回测
   * @param bars 按日期升序排列的日线数据
   * @param strategy 策略实例
   */
  run(bars: DailyBar[], strategy: BaseStrategy): BacktestResult {
    const { initialCash, commissionRate, stampTaxRate, slippage } = this.config;

    let cash = initialCash;
    let positionQty = 0;           // 持仓股数
    let positionCost = 0;          // 持仓成本
    const trades: TradeRecord[] = [];
    const equityCurve: { date: string; value: number }[] = [];

    logger.info(
      `回测开始: 策略=${strategy.name}(${strategy.getParamsDescription()}), ` +
      `初始资金=${initialCash}, K线数量=${bars.length}`
    );

    // 从策略所需最小K线数开始遍历
    const startIdx = strategy.minBarsRequired;

    for (let i = startIdx; i < bars.length; i++) {
      const currentBar = bars[i];
      const historyBars = bars.slice(0, i + 1); // 到当前日期的所有K线

      // 计算策略信号
      const signal = strategy.calculate(historyBars);

      if (signal.signal === SignalType.BUY && positionQty === 0) {
        // 买入逻辑
        const buyPrice = currentBar.close * (1 + slippage);  // 滑点加价
        const maxQty = Math.floor(cash / buyPrice / LOT_SIZE) * LOT_SIZE;

        if (maxQty >= LOT_SIZE) {
          const amount = buyPrice * maxQty;
          const commission = Math.max(amount * commissionRate, MIN_COMMISSION);

          if (cash >= amount + commission) {
            cash -= amount + commission;
            positionQty = maxQty;
            positionCost = buyPrice;

            trades.push({
              date: currentBar.date,
              direction: "BUY",
              price: round(buyPrice),
              quantity: maxQty,
              amount: round(amount),
              commission: round(commission),
              stampTax: 0,
              reason: signal.reason,
              cashAfter: round(cash),
              positionAfter: positionQty,
            });
          }
        }
      } else if (signal.signal === SignalType.SELL && positionQty > 0) {
        // 卖出逻辑
        const sellPrice = currentBar.close * (1 - slippage);  // 滑点减价
        const amount = sellPrice * positionQty;
        const commission = Math.max(amount * commissionRate, MIN_COMMISSION);
        const stampTax = amount * stampTaxRate;

        cash += amount - commission - stampTax;

        trades.push({
          date: currentBar.date,
          direction: "SELL",
          price: round(sellPrice),
          quantity: positionQty,
          amount: round(amount),
          commission: round(commission),
          stampTax: round(stampTax),
          reason: signal.reason,
          cashAfter: round(cash),
          positionAfter: 0,
        });

        positionQty = 0;
        positionCost = 0;
      }

      // 记录资金曲线
      const totalValue = cash + positionQty * currentBar.close;
      equityCurve.push({ date: currentBar.date, value: round(totalValue) });
    }

    // 如果回测结束时还有持仓，按最后一天收盘价计算
    const finalBar = bars[bars.length - 1];
    const finalValue = cash + positionQty * finalBar.close;

    // 计算各项指标
    const metrics = calculateMetrics(
      initialCash,
      finalValue,
      equityCurve.map((e) => e.value),
      trades,
      bars[startIdx].date,
      finalBar.date
    );

    const result: BacktestResult = {
      ...metrics,
      finalValue: round(finalValue),
      trades,
      equityCurve,
      startDate: bars[startIdx].date,
      endDate: finalBar.date,
      tradingDays: bars.length - startIdx,
    };

    logger.info(
      `回测完成: 总收益=${(result.totalReturn * 100).toFixed(2)}%, ` +
      `最大回撤=${(result.maxDrawdown * 100).toFixed(2)}%, ` +
      `交易次数=${result.totalTrades}`
    );

    return result;
  }

  /**
   * 组合策略回测：日线定方向 + 分时择时
   * @param dailyBars 按日期升序排列的日线数据
   * @param intradayBars 按时间升序排列的分时K线数据（date 格式 "YYYY-MM-DD HH:mm"）
   * @param strategy 组合策略实例
   */
  runCombo(
    dailyBars: DailyBar[],
    intradayBars: DailyBar[],
    strategy: ComboStrategy
  ): BacktestResult {
    const { initialCash, commissionRate, stampTaxRate, slippage } = this.config;

    let cash = initialCash;
    let positionQty = 0;
    let positionCost = 0;
    const trades: TradeRecord[] = [];
    const equityCurve: { date: string; value: number }[] = [];

    logger.info(
      `组合回测开始: 策略=${strategy.name}(${strategy.getParamsDescription()}), ` +
      `初始资金=${initialCash}, 日线=${dailyBars.length}, 分时=${intradayBars.length}`
    );

    // 将分时K线按日期分组
    const intradayByDate = new Map<string, DailyBar[]>();
    for (const bar of intradayBars) {
      const dateKey = bar.date.slice(0, 10);
      let group = intradayByDate.get(dateKey);
      if (!group) {
        group = [];
        intradayByDate.set(dateKey, group);
      }
      group.push(bar);
    }

    // 收集所有分时K线用于累积上下文
    const accIntradayBars: DailyBar[] = [];

    const startIdx = strategy.minDailyBarsRequired;

    for (let i = startIdx; i < dailyBars.length; i++) {
      const currentDailyBar = dailyBars[i];
      const dailySlice = dailyBars.slice(0, i + 1);

      // 日线分析趋势
      const trend = strategy.analyzeTrend(dailySlice);

      // 当天的分时K线
      const dateKey = currentDailyBar.date.slice(0, 10);
      const todayBars = intradayByDate.get(dateKey);

      if (todayBars && todayBars.length > 0) {
        // 盘中去重：每天同方向信号只执行一次
        let boughtToday = false;
        let soldToday = false;

        // 内层遍历当天分时K线
        for (const intradayBar of todayBars) {
          accIntradayBars.push(intradayBar);

          // 分时数据不足时跳过
          if (accIntradayBars.length < strategy.minIntradayBarsRequired) {
            continue;
          }

          const signal = strategy.analyzeEntry(accIntradayBars, trend);

          if (signal.signal === SignalType.BUY && positionQty === 0 && !boughtToday) {
            // 买入逻辑（与 run() 一致）
            const buyPrice = intradayBar.close * (1 + slippage);
            const maxQty = Math.floor(cash / buyPrice / LOT_SIZE) * LOT_SIZE;

            if (maxQty >= LOT_SIZE) {
              const amount = buyPrice * maxQty;
              const commission = Math.max(amount * commissionRate, MIN_COMMISSION);

              if (cash >= amount + commission) {
                cash -= amount + commission;
                positionQty = maxQty;
                positionCost = buyPrice;
                boughtToday = true;

                trades.push({
                  date: intradayBar.date,
                  direction: "BUY",
                  price: round(buyPrice),
                  quantity: maxQty,
                  amount: round(amount),
                  commission: round(commission),
                  stampTax: 0,
                  reason: signal.reason,
                  cashAfter: round(cash),
                  positionAfter: positionQty,
                });
              }
            }
          } else if (signal.signal === SignalType.SELL && positionQty > 0 && !soldToday) {
            // 卖出逻辑（与 run() 一致）
            const sellPrice = intradayBar.close * (1 - slippage);
            const amount = sellPrice * positionQty;
            const commission = Math.max(amount * commissionRate, MIN_COMMISSION);
            const stampTax = amount * stampTaxRate;

            cash += amount - commission - stampTax;
            soldToday = true;

            trades.push({
              date: intradayBar.date,
              direction: "SELL",
              price: round(sellPrice),
              quantity: positionQty,
              amount: round(amount),
              commission: round(commission),
              stampTax: round(stampTax),
              reason: signal.reason,
              cashAfter: round(cash),
              positionAfter: 0,
            });

            positionQty = 0;
            positionCost = 0;
          }
        }

        // 每天记一个资金曲线点（当天最后一根分时K线的净值）
        const lastBar = todayBars[todayBars.length - 1];
        const totalValue = cash + positionQty * lastBar.close;
        equityCurve.push({ date: dateKey, value: round(totalValue) });
      } else {
        // 当天无分时数据，用日线收盘价记资金曲线
        const totalValue = cash + positionQty * currentDailyBar.close;
        equityCurve.push({ date: dateKey, value: round(totalValue) });
      }
    }

    // 最终净值
    const finalBar = dailyBars[dailyBars.length - 1];
    const finalValue = cash + positionQty * finalBar.close;

    const metrics = calculateMetrics(
      initialCash,
      finalValue,
      equityCurve.map((e) => e.value),
      trades,
      dailyBars[startIdx].date,
      finalBar.date
    );

    const result: BacktestResult = {
      ...metrics,
      finalValue: round(finalValue),
      trades,
      equityCurve,
      startDate: dailyBars[startIdx].date,
      endDate: finalBar.date,
      tradingDays: dailyBars.length - startIdx,
    };

    logger.info(
      `组合回测完成: 总收益=${(result.totalReturn * 100).toFixed(2)}%, ` +
      `最大回撤=${(result.maxDrawdown * 100).toFixed(2)}%, ` +
      `交易次数=${result.totalTrades}`
    );

    return result;
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
