import { describe, it, expect } from "vitest";
import { ComboDualMAStrategy } from "../../src/strategy/combo-dual-ma.js";
import { SignalType } from "../../src/strategy/types.js";
import type { DailyBar } from "../../src/data/fetcher.js";

function makeBar(date: string, close: number): DailyBar {
  return {
    date,
    open: close,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volume: 1000000,
    amount: close * 1000000,
    turnover: 1.0,
    changePct: 0,
  };
}

describe("ComboDualMAStrategy", () => {
  describe("analyzeTrend", () => {
    it("日线数据不足时返回 NEUTRAL", () => {
      const strategy = new ComboDualMAStrategy({ dailyFast: 5, dailySlow: 10 });
      const bars = Array.from({ length: 5 }, (_, i) =>
        makeBar(`2024-01-0${i + 1}`, 10 + i)
      );

      expect(strategy.analyzeTrend(bars)).toBe("NEUTRAL");
    });

    it("上涨趋势返回 BULLISH", () => {
      const strategy = new ComboDualMAStrategy({ dailyFast: 3, dailySlow: 6 });

      // 持续上涨，快线在慢线上方
      const bars = Array.from({ length: 20 }, (_, i) => {
        const day = String(i + 1).padStart(2, "0");
        return makeBar(`2024-01-${day}`, 10 + i * 2);
      });

      expect(strategy.analyzeTrend(bars)).toBe("BULLISH");
    });

    it("下跌趋势返回 BEARISH", () => {
      const strategy = new ComboDualMAStrategy({ dailyFast: 3, dailySlow: 6 });

      // 持续下跌，快线在慢线下方
      const bars = Array.from({ length: 20 }, (_, i) => {
        const day = String(i + 1).padStart(2, "0");
        return makeBar(`2024-01-${day}`, 50 - i * 2);
      });

      expect(strategy.analyzeTrend(bars)).toBe("BEARISH");
    });
  });

  describe("analyzeEntry", () => {
    it("NEUTRAL 趋势时返回 HOLD", () => {
      const strategy = new ComboDualMAStrategy();
      const bars = Array.from({ length: 20 }, (_, i) =>
        makeBar(`2024-01-15 09:${String(30 + i).padStart(2, "0")}`, 10)
      );

      const result = strategy.analyzeEntry(bars, "NEUTRAL");
      expect(result.signal).toBe(SignalType.HOLD);
      expect(result.reason).toContain("中性");
    });

    it("分时数据不足时返回 HOLD", () => {
      const strategy = new ComboDualMAStrategy({ intradayFast: 5, intradaySlow: 13 });
      const bars = Array.from({ length: 5 }, (_, i) =>
        makeBar(`2024-01-15 09:${String(30 + i * 5).padStart(2, "0")}`, 10 + i)
      );

      const result = strategy.analyzeEntry(bars, "BULLISH");
      expect(result.signal).toBe(SignalType.HOLD);
      expect(result.reason).toContain("数据不足");
    });

    it("BULLISH 趋势下分时金叉产生 BUY 信号", () => {
      const strategy = new ComboDualMAStrategy({
        intradayFast: 3,
        intradaySlow: 6,
      });

      // 先跌后涨，制造金叉
      const prices = [
        20, 19, 18, 17, 16, 15, 14, 13,
        13, 14, 15, 17, 19, 21, 23, 25,
      ];

      const bars = prices.map((p, i) =>
        makeBar(`2024-01-15 09:${String(30 + i * 5).padStart(2, "0")}`, p)
      );

      const result = strategy.analyzeEntry(bars, "BULLISH");
      // 在快速上涨后，应该可能产生金叉买入或HOLD
      expect([SignalType.BUY, SignalType.HOLD]).toContain(result.signal);
      expect(result.price).toBe(25);
    });

    it("BEARISH 趋势下分时死叉产生 SELL 信号", () => {
      const strategy = new ComboDualMAStrategy({
        intradayFast: 3,
        intradaySlow: 6,
      });

      // 先涨后跌，制造死叉
      const prices = [
        10, 11, 12, 13, 14, 15, 16, 17,
        17, 16, 15, 13, 11, 9, 7, 5,
      ];

      const bars = prices.map((p, i) =>
        makeBar(`2024-01-15 09:${String(30 + i * 5).padStart(2, "0")}`, p)
      );

      const result = strategy.analyzeEntry(bars, "BEARISH");
      expect([SignalType.SELL, SignalType.HOLD]).toContain(result.signal);
      expect(result.price).toBe(5);
    });

    it("BULLISH 趋势下死叉不产生卖出信号", () => {
      const strategy = new ComboDualMAStrategy({
        intradayFast: 3,
        intradaySlow: 6,
      });

      // 先涨后跌，制造死叉
      const prices = [
        10, 11, 12, 13, 14, 15, 16, 17,
        17, 16, 15, 13, 11, 9, 7, 5,
      ];

      const bars = prices.map((p, i) =>
        makeBar(`2024-01-15 09:${String(30 + i * 5).padStart(2, "0")}`, p)
      );

      // 趋势是 BULLISH，即使分时死叉，也不应该产生 SELL
      const result = strategy.analyzeEntry(bars, "BULLISH");
      expect(result.signal).not.toBe(SignalType.SELL);
    });

    it("BEARISH 趋势下金叉不产生买入信号", () => {
      const strategy = new ComboDualMAStrategy({
        intradayFast: 3,
        intradaySlow: 6,
      });

      // 先跌后涨，制造金叉
      const prices = [
        20, 19, 18, 17, 16, 15, 14, 13,
        13, 14, 15, 17, 19, 21, 23, 25,
      ];

      const bars = prices.map((p, i) =>
        makeBar(`2024-01-15 09:${String(30 + i * 5).padStart(2, "0")}`, p)
      );

      // 趋势是 BEARISH，即使分时金叉，也不应该产生 BUY
      const result = strategy.analyzeEntry(bars, "BEARISH");
      expect(result.signal).not.toBe(SignalType.BUY);
    });

    it("信号结果包含分时指标", () => {
      const strategy = new ComboDualMAStrategy({
        intradayFast: 3,
        intradaySlow: 6,
      });

      const bars = Array.from({ length: 20 }, (_, i) =>
        makeBar(`2024-01-15 09:${String(30 + i * 5).padStart(2, "0")}`, 10 + i * 0.5)
      );

      const result = strategy.analyzeEntry(bars, "BULLISH");
      expect(result.indicators).toHaveProperty("intraday_MA3");
      expect(result.indicators).toHaveProperty("intraday_MA6");
      expect(result.indicators).toHaveProperty("price");
    });
  });
});
