import { SMA } from "technicalindicators";
import type { DailyBar } from "../data/fetcher.js";
import {
  ComboStrategy,
  SignalType,
  type SignalResult,
  type StrategyParams,
  type TrendDirection,
} from "./types.js";

/**
 * 组合双均线策略：日线定方向 + 5分钟线择时
 *
 * - analyzeTrend: 日线快慢均线判断趋势 → 快线在慢线上方=BULLISH，下方=BEARISH
 * - analyzeEntry: 分时快慢均线金叉/死叉 → BULLISH时只看金叉买入，BEARISH时只看死叉卖出
 */
export class ComboDualMAStrategy extends ComboStrategy {
  readonly name = "combo-dual-ma";
  readonly minDailyBarsRequired: number;
  readonly minIntradayBarsRequired: number;

  private dailyFast: number;
  private dailySlow: number;
  private intradayFast: number;
  private intradaySlow: number;

  constructor(params?: StrategyParams) {
    super(params);
    this.dailyFast = params?.dailyFast ?? 10;
    this.dailySlow = params?.dailySlow ?? 30;
    this.intradayFast = params?.intradayFast ?? 5;
    this.intradaySlow = params?.intradaySlow ?? 13;
    this.minDailyBarsRequired = this.dailySlow + 2;
    this.minIntradayBarsRequired = this.intradaySlow + 2;
  }

  analyzeTrend(dailyBars: DailyBar[]): TrendDirection {
    if (dailyBars.length < this.minDailyBarsRequired) {
      return "NEUTRAL";
    }

    const closes = dailyBars.map((b) => b.close);
    const fastMA = SMA.calculate({ period: this.dailyFast, values: closes });
    const slowMA = SMA.calculate({ period: this.dailySlow, values: closes });

    const fastCurrent = fastMA[fastMA.length - 1];
    const slowCurrent = slowMA[slowMA.length - 1];

    if (fastCurrent > slowCurrent) return "BULLISH";
    if (fastCurrent < slowCurrent) return "BEARISH";
    return "NEUTRAL";
  }

  analyzeEntry(intradayBars: DailyBar[], trend: TrendDirection): SignalResult {
    const currentPrice = intradayBars[intradayBars.length - 1]?.close ?? 0;

    if (trend === "NEUTRAL") {
      return {
        signal: SignalType.HOLD,
        confidence: 0,
        price: currentPrice,
        indicators: {},
        reason: "日线趋势中性，不操作",
      };
    }

    if (intradayBars.length < this.minIntradayBarsRequired) {
      return {
        signal: SignalType.HOLD,
        confidence: 0,
        price: currentPrice,
        indicators: {},
        reason: `分时数据不足，至少需要 ${this.minIntradayBarsRequired} 根K线`,
      };
    }

    const closes = intradayBars.map((b) => b.close);
    const fastMA = SMA.calculate({ period: this.intradayFast, values: closes });
    const slowMA = SMA.calculate({ period: this.intradaySlow, values: closes });

    const fastCurrent = fastMA[fastMA.length - 1];
    const fastPrev = fastMA[fastMA.length - 2];
    const slowCurrent = slowMA[slowMA.length - 1];
    const slowPrev = slowMA[slowMA.length - 2];

    const indicators = {
      [`intraday_MA${this.intradayFast}`]: round(fastCurrent),
      [`intraday_MA${this.intradaySlow}`]: round(slowCurrent),
      price: currentPrice,
    };

    const isGoldenCross = fastPrev <= slowPrev && fastCurrent > slowCurrent;
    const isDeathCross = fastPrev >= slowPrev && fastCurrent < slowCurrent;
    const distance = Math.abs(fastCurrent - slowCurrent) / slowCurrent;
    const confidence = Math.min(distance * 10, 1);

    // BULLISH趋势下只做买入（金叉）
    if (trend === "BULLISH" && isGoldenCross) {
      return {
        signal: SignalType.BUY,
        confidence,
        price: currentPrice,
        indicators,
        reason: `日线多头趋势，分时${this.intradayFast}/${this.intradaySlow}均线金叉，择时买入`,
      };
    }

    // BEARISH趋势下只做卖出（死叉）
    if (trend === "BEARISH" && isDeathCross) {
      return {
        signal: SignalType.SELL,
        confidence,
        price: currentPrice,
        indicators,
        reason: `日线空头趋势，分时${this.intradayFast}/${this.intradaySlow}均线死叉，择时卖出`,
      };
    }

    return {
      signal: SignalType.HOLD,
      confidence: 0,
      price: currentPrice,
      indicators,
      reason: `日线趋势${trend === "BULLISH" ? "多头" : "空头"}，分时无匹配信号`,
    };
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
