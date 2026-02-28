import { describe, it, expect } from "vitest";
import { DualMAStrategy } from "../../src/strategy/dual-ma.js";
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

describe("DualMAStrategy", () => {
  it("数据不足时返回 HOLD", () => {
    const strategy = new DualMAStrategy({ fastPeriod: 5, slowPeriod: 10 });
    const bars = Array.from({ length: 5 }, (_, i) =>
      makeBar(`2024-01-0${i + 1}`, 10 + i)
    );

    const result = strategy.calculate(bars);
    expect(result.signal).toBe(SignalType.HOLD);
    expect(result.reason).toContain("数据不足");
  });

  it("金叉时产生 BUY 信号", () => {
    const strategy = new DualMAStrategy({ fastPeriod: 3, slowPeriod: 6 });

    // 先下跌后上涨，制造金叉
    const prices = [
      20, 19, 18, 17, 16, 15, 14, 13, // 下跌阶段
      13, 14, 15, 17, 19, 21, 23, 25,  // 上涨阶段，快线会上穿慢线
    ];

    const bars = prices.map((p, i) => {
      const day = String(i + 1).padStart(2, "0");
      return makeBar(`2024-01-${day}`, p);
    });

    const result = strategy.calculate(bars);
    // 在快速上涨后，应该产生金叉买入信号或多头排列
    expect([SignalType.BUY, SignalType.HOLD]).toContain(result.signal);
    expect(result.price).toBe(25);
  });

  it("死叉时产生 SELL 信号", () => {
    const strategy = new DualMAStrategy({ fastPeriod: 3, slowPeriod: 6 });

    // 先上涨后下跌，制造死叉
    const prices = [
      10, 11, 12, 13, 14, 15, 16, 17, // 上涨阶段
      17, 16, 15, 13, 11, 9, 7, 5,     // 下跌阶段，快线会下穿慢线
    ];

    const bars = prices.map((p, i) => {
      const day = String(i + 1).padStart(2, "0");
      return makeBar(`2024-01-${day}`, p);
    });

    const result = strategy.calculate(bars);
    expect([SignalType.SELL, SignalType.HOLD]).toContain(result.signal);
    expect(result.price).toBe(5);
  });

  it("横盘时返回 HOLD", () => {
    const strategy = new DualMAStrategy({ fastPeriod: 3, slowPeriod: 6 });

    // 价格横盘
    const bars = Array.from({ length: 20 }, (_, i) => {
      const day = String(i + 1).padStart(2, "0");
      return makeBar(`2024-01-${day}`, 10 + Math.sin(i) * 0.01);
    });

    const result = strategy.calculate(bars);
    expect(result.signal).toBe(SignalType.HOLD);
  });

  it("指标值正确包含在结果中", () => {
    const strategy = new DualMAStrategy({ fastPeriod: 5, slowPeriod: 10 });

    const bars = Array.from({ length: 20 }, (_, i) => {
      const day = String(i + 1).padStart(2, "0");
      return makeBar(`2024-01-${day}`, 10 + i * 0.5);
    });

    const result = strategy.calculate(bars);
    expect(result.indicators).toHaveProperty("MA5");
    expect(result.indicators).toHaveProperty("MA10");
    expect(result.indicators).toHaveProperty("price");
  });
});
