import { describe, it, expect } from "vitest";
import { BollingerRSIStrategy } from "../../src/strategy/bollinger-rsi.js";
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

describe("BollingerRSIStrategy", () => {
  it("数据不足时返回 HOLD", () => {
    const strategy = new BollingerRSIStrategy();
    const bars = Array.from({ length: 10 }, (_, i) =>
      makeBar(`2024-01-${String(i + 1).padStart(2, "0")}`, 10 + i)
    );

    const result = strategy.calculate(bars);
    expect(result.signal).toBe(SignalType.HOLD);
    expect(result.reason).toContain("数据不足");
  });

  it("正常数据返回有效信号", () => {
    const strategy = new BollingerRSIStrategy({
      bbPeriod: 10,
      rsiPeriod: 7,
    });

    // 生成足够的数据（先横盘再走一个方向）
    const bars: DailyBar[] = [];
    for (let i = 0; i < 30; i++) {
      const day = String(i + 1).padStart(2, "0");
      const month = i < 28 ? "01" : "02";
      const d = i < 28 ? day : String(i - 27).padStart(2, "0");
      bars.push(makeBar(`2024-${month}-${d}`, 10 + Math.sin(i * 0.3)));
    }

    const result = strategy.calculate(bars);
    expect([SignalType.BUY, SignalType.SELL, SignalType.HOLD]).toContain(result.signal);
    expect(result.indicators).toHaveProperty("bbUpper");
    expect(result.indicators).toHaveProperty("bbLower");
    expect(result.indicators).toHaveProperty("rsi");
  });

  it("指标值合理", () => {
    const strategy = new BollingerRSIStrategy({
      bbPeriod: 10,
      rsiPeriod: 7,
    });

    const bars = Array.from({ length: 30 }, (_, i) => {
      const day = String((i % 28) + 1).padStart(2, "0");
      const month = i < 28 ? "01" : "02";
      return makeBar(`2024-${month}-${day}`, 10 + i * 0.1);
    });

    const result = strategy.calculate(bars);

    // 布林带上轨应大于下轨
    if (result.indicators.bbUpper && result.indicators.bbLower) {
      expect(result.indicators.bbUpper).toBeGreaterThan(result.indicators.bbLower);
    }

    // RSI 应在 0-100 之间
    if (result.indicators.rsi !== undefined) {
      expect(result.indicators.rsi).toBeGreaterThanOrEqual(0);
      expect(result.indicators.rsi).toBeLessThanOrEqual(100);
    }
  });
});
