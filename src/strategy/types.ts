import type { DailyBar } from "../data/fetcher.js";

/** 信号类型 */
export enum SignalType {
  BUY = "BUY",
  SELL = "SELL",
  HOLD = "HOLD",
}

/** 策略信号结果 */
export interface SignalResult {
  signal: SignalType;
  confidence: number;                    // 0-1 置信度
  price: number;                         // 当前价格
  indicators: Record<string, number>;    // 指标值快照
  reason: string;                        // 中文说明
}

/** 策略参数类型 */
export type StrategyParams = Record<string, number>;

/** 策略抽象基类 */
export abstract class BaseStrategy {
  /** 策略名称 */
  abstract readonly name: string;

  /** 策略所需的最小K线数量 */
  abstract readonly minBarsRequired: number;

  /** 策略参数 */
  protected params: StrategyParams;

  constructor(params?: StrategyParams) {
    this.params = params ?? {};
  }

  /**
   * 计算当前信号
   * @param bars 按日期升序排列的K线数据
   */
  abstract calculate(bars: DailyBar[]): SignalResult;

  /** 获取参数描述（用于回测报告） */
  getParamsDescription(): string {
    return Object.entries(this.params)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
  }
}

/** 趋势方向 */
export type TrendDirection = "BULLISH" | "BEARISH" | "NEUTRAL";

/** 组合策略抽象基类：日线定方向 + 分时线择时 */
export abstract class ComboStrategy {
  abstract readonly name: string;
  abstract readonly minDailyBarsRequired: number;
  abstract readonly minIntradayBarsRequired: number;

  protected params: StrategyParams;

  constructor(params?: StrategyParams) {
    this.params = params ?? {};
  }

  /** 用日线数据分析趋势方向 */
  abstract analyzeTrend(dailyBars: DailyBar[]): TrendDirection;

  /** 用分时数据+趋势方向产生入场信号 */
  abstract analyzeEntry(intradayBars: DailyBar[], trend: TrendDirection): SignalResult;

  getParamsDescription(): string {
    return Object.entries(this.params)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
  }
}
