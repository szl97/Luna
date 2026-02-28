import { SMA } from "technicalindicators";
import type { DailyBar } from "../data/fetcher.js";
import { BaseStrategy, SignalType, type SignalResult, type StrategyParams } from "./types.js";

/**
 * 双均线趋势跟踪策略
 *
 * 原理：
 * - 快线（短期均线）从下方穿越慢线（长期均线）= 金叉 → 买入
 * - 快线从上方穿越慢线 = 死叉 → 卖出
 * - 最适合洛阳钼业、半导体等周期股的趋势行情
 */
export class DualMAStrategy extends BaseStrategy {
  readonly name = "dual-ma";
  readonly minBarsRequired: number;

  private fastPeriod: number;
  private slowPeriod: number;

  constructor(params?: StrategyParams) {
    super(params);
    this.fastPeriod = params?.fastPeriod ?? 10;
    this.slowPeriod = params?.slowPeriod ?? 30;
    this.minBarsRequired = this.slowPeriod + 2; // 需要额外2根K线判断交叉
  }

  calculate(bars: DailyBar[]): SignalResult {
    if (bars.length < this.minBarsRequired) {
      return {
        signal: SignalType.HOLD,
        confidence: 0,
        price: bars[bars.length - 1]?.close ?? 0,
        indicators: {},
        reason: `数据不足，至少需要 ${this.minBarsRequired} 根K线`,
      };
    }

    const closes = bars.map((b) => b.close);
    const currentPrice = closes[closes.length - 1];

    // 计算快慢均线
    const fastMA = SMA.calculate({ period: this.fastPeriod, values: closes });
    const slowMA = SMA.calculate({ period: this.slowPeriod, values: closes });

    // 对齐两条均线（慢线比快线短，取最近的值）
    const fastCurrent = fastMA[fastMA.length - 1];
    const fastPrev = fastMA[fastMA.length - 2];
    const slowCurrent = slowMA[slowMA.length - 1];
    const slowPrev = slowMA[slowMA.length - 2];

    const indicators = {
      [`MA${this.fastPeriod}`]: round(fastCurrent),
      [`MA${this.slowPeriod}`]: round(slowCurrent),
      price: currentPrice,
    };

    // 金叉判断：快线从下穿越到上
    const isGoldenCross = fastPrev <= slowPrev && fastCurrent > slowCurrent;

    // 死叉判断：快线从上穿越到下
    const isDeathCross = fastPrev >= slowPrev && fastCurrent < slowCurrent;

    // 置信度：基于两条均线的距离（相对于慢线的百分比）
    const distance = Math.abs(fastCurrent - slowCurrent) / slowCurrent;
    const confidence = Math.min(distance * 10, 1); // 距离越大越确定

    if (isGoldenCross) {
      return {
        signal: SignalType.BUY,
        confidence,
        price: currentPrice,
        indicators,
        reason: `${this.fastPeriod}日均线上穿${this.slowPeriod}日均线（金叉），快线 ${round(fastCurrent)}，慢线 ${round(slowCurrent)}`,
      };
    }

    if (isDeathCross) {
      return {
        signal: SignalType.SELL,
        confidence,
        price: currentPrice,
        indicators,
        reason: `${this.fastPeriod}日均线下穿${this.slowPeriod}日均线（死叉），快线 ${round(fastCurrent)}，慢线 ${round(slowCurrent)}`,
      };
    }

    // 无交叉信号，判断当前趋势
    const trend = fastCurrent > slowCurrent ? "多头排列" : "空头排列";
    return {
      signal: SignalType.HOLD,
      confidence: 0,
      price: currentPrice,
      indicators,
      reason: `无交叉信号，当前${trend}，快线 ${round(fastCurrent)}，慢线 ${round(slowCurrent)}`,
    };
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
