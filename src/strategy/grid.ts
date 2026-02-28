import type { DailyBar } from "../data/fetcher.js";
import { BaseStrategy, SignalType, type SignalResult, type StrategyParams } from "./types.js";

/**
 * 网格交易策略
 *
 * 原理：
 * - 在预设的价格区间内均分网格
 * - 价格每跌破一条网格线，买入一份
 * - 价格每涨过一条网格线，卖出一份
 * - 适合在已知的价格区间内震荡的股票
 *
 * 注意：这是有状态策略，通过 indicators 中的 lastGridIndex 跟踪当前网格位置
 */
export class GridStrategy extends BaseStrategy {
  readonly name = "grid";
  readonly minBarsRequired = 2;

  private upperPrice: number;
  private lowerPrice: number;
  private gridCount: number;
  private gridLines: number[];
  private lastGridIndex: number = -1; // -1 表示未初始化

  constructor(params?: StrategyParams) {
    super(params);
    this.upperPrice = params?.upperPrice ?? 0;
    this.lowerPrice = params?.lowerPrice ?? 0;
    this.gridCount = params?.gridCount ?? 10;

    // 生成网格线（从低到高）
    this.gridLines = [];
    if (this.upperPrice > 0 && this.lowerPrice > 0) {
      const step = (this.upperPrice - this.lowerPrice) / this.gridCount;
      for (let i = 0; i <= this.gridCount; i++) {
        this.gridLines.push(round(this.lowerPrice + step * i));
      }
    }
  }

  calculate(bars: DailyBar[]): SignalResult {
    const currentPrice = bars[bars.length - 1]?.close ?? 0;

    if (this.gridLines.length === 0) {
      return {
        signal: SignalType.HOLD,
        confidence: 0,
        price: currentPrice,
        indicators: {},
        reason: "网格参数未设置（需要 upperPrice 和 lowerPrice）",
      };
    }

    // 找到当前价格所在的网格索引
    const currentGridIndex = this.findGridIndex(currentPrice);

    const indicators = {
      price: currentPrice,
      gridIndex: currentGridIndex,
      lastGridIndex: this.lastGridIndex,
      upperPrice: this.upperPrice,
      lowerPrice: this.lowerPrice,
      gridCount: this.gridCount,
    };

    // 首次运行，初始化网格位置
    if (this.lastGridIndex === -1) {
      this.lastGridIndex = currentGridIndex;
      return {
        signal: SignalType.HOLD,
        confidence: 0,
        price: currentPrice,
        indicators,
        reason: `网格初始化，当前价格 ${round(currentPrice)} 位于第 ${currentGridIndex} 格`,
      };
    }

    // 价格跌破下一条网格线 → 买入
    if (currentGridIndex < this.lastGridIndex) {
      const gridsCrossed = this.lastGridIndex - currentGridIndex;
      const confidence = Math.min(gridsCrossed / this.gridCount, 1);
      this.lastGridIndex = currentGridIndex;

      return {
        signal: SignalType.BUY,
        confidence,
        price: currentPrice,
        indicators,
        reason: `价格 ${round(currentPrice)} 下穿 ${gridsCrossed} 条网格线（从第${this.lastGridIndex + gridsCrossed}格到第${currentGridIndex}格），触发买入`,
      };
    }

    // 价格涨过上一条网格线 → 卖出
    if (currentGridIndex > this.lastGridIndex) {
      const gridsCrossed = currentGridIndex - this.lastGridIndex;
      const confidence = Math.min(gridsCrossed / this.gridCount, 1);
      this.lastGridIndex = currentGridIndex;

      return {
        signal: SignalType.SELL,
        confidence,
        price: currentPrice,
        indicators,
        reason: `价格 ${round(currentPrice)} 上穿 ${gridsCrossed} 条网格线（从第${this.lastGridIndex - gridsCrossed}格到第${currentGridIndex}格），触发卖出`,
      };
    }

    // 在同一网格内
    return {
      signal: SignalType.HOLD,
      confidence: 0,
      price: currentPrice,
      indicators,
      reason: `价格 ${round(currentPrice)} 仍在第 ${currentGridIndex} 格内，无交易信号`,
    };
  }

  /** 找到价格所在的网格索引 */
  private findGridIndex(price: number): number {
    if (price <= this.gridLines[0]) return 0;
    if (price >= this.gridLines[this.gridLines.length - 1])
      return this.gridLines.length - 1;

    for (let i = 0; i < this.gridLines.length - 1; i++) {
      if (price >= this.gridLines[i] && price < this.gridLines[i + 1]) {
        return i;
      }
    }
    return this.gridLines.length - 1;
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
