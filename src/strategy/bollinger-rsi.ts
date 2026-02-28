import { BollingerBands, RSI } from "technicalindicators";
import type { DailyBar } from "../data/fetcher.js";
import { BaseStrategy, SignalType, type SignalResult, type StrategyParams } from "./types.js";

/**
 * 布林带 + RSI 均值回归策略
 *
 * 原理：
 * - 价格触及布林带下轨 + RSI超卖 → 买入（超跌反弹）
 * - 价格触及布林带上轨 + RSI超买 → 卖出（高位回落）
 * - 适合震荡市，与双均线策略互补
 */
export class BollingerRSIStrategy extends BaseStrategy {
  readonly name = "bollinger-rsi";
  readonly minBarsRequired: number;

  private bbPeriod: number;
  private bbStd: number;
  private rsiPeriod: number;
  private rsiOversold: number;
  private rsiOverbought: number;

  constructor(params?: StrategyParams) {
    super(params);
    this.bbPeriod = params?.bbPeriod ?? 20;
    this.bbStd = params?.bbStd ?? 2.0;
    this.rsiPeriod = params?.rsiPeriod ?? 14;
    this.rsiOversold = params?.rsiOversold ?? 30;
    this.rsiOverbought = params?.rsiOverbought ?? 70;
    this.minBarsRequired = Math.max(this.bbPeriod, this.rsiPeriod) + 2;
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

    // 计算布林带
    const bb = BollingerBands.calculate({
      period: this.bbPeriod,
      values: closes,
      stdDev: this.bbStd,
    });
    const currentBB = bb[bb.length - 1];

    // 计算 RSI
    const rsiValues = RSI.calculate({
      period: this.rsiPeriod,
      values: closes,
    });
    const currentRSI = rsiValues[rsiValues.length - 1];

    const indicators = {
      price: currentPrice,
      bbUpper: round(currentBB.upper),
      bbMiddle: round(currentBB.middle),
      bbLower: round(currentBB.lower),
      rsi: round(currentRSI),
    };

    // 买入条件：价格 ≤ 下轨 且 RSI < 超卖阈值
    if (currentPrice <= currentBB.lower && currentRSI < this.rsiOversold) {
      const rsiDistance = (this.rsiOversold - currentRSI) / this.rsiOversold;
      const bbDistance = (currentBB.lower - currentPrice) / currentBB.lower;
      const confidence = Math.min((rsiDistance + bbDistance) * 2, 1);

      return {
        signal: SignalType.BUY,
        confidence,
        price: currentPrice,
        indicators,
        reason: `价格(${round(currentPrice)})触及布林下轨(${round(currentBB.lower)})，RSI(${round(currentRSI)})超卖，均值回归买入`,
      };
    }

    // 卖出条件：价格 ≥ 上轨 且 RSI > 超买阈值
    if (currentPrice >= currentBB.upper && currentRSI > this.rsiOverbought) {
      const rsiDistance = (currentRSI - this.rsiOverbought) / (100 - this.rsiOverbought);
      const bbDistance = (currentPrice - currentBB.upper) / currentBB.upper;
      const confidence = Math.min((rsiDistance + bbDistance) * 2, 1);

      return {
        signal: SignalType.SELL,
        confidence,
        price: currentPrice,
        indicators,
        reason: `价格(${round(currentPrice)})触及布林上轨(${round(currentBB.upper)})，RSI(${round(currentRSI)})超买，均值回归卖出`,
      };
    }

    // 持有
    let position = "中轨附近";
    if (currentPrice > currentBB.middle) position = "中轨上方";
    if (currentPrice < currentBB.middle) position = "中轨下方";

    return {
      signal: SignalType.HOLD,
      confidence: 0,
      price: currentPrice,
      indicators,
      reason: `价格位于布林带${position}，RSI(${round(currentRSI)})处于正常区间，继续持有观望`,
    };
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
