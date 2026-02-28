import { describe, it, expect } from "vitest";
import { GridStrategy } from "../../src/strategy/grid.js";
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

describe("GridStrategy", () => {
  it("未设置参数时返回 HOLD", () => {
    const strategy = new GridStrategy();
    const bars = [makeBar("2024-01-01", 10), makeBar("2024-01-02", 11)];

    const result = strategy.calculate(bars);
    expect(result.signal).toBe(SignalType.HOLD);
    expect(result.reason).toContain("网格参数未设置");
  });

  it("首次运行初始化网格位置", () => {
    const strategy = new GridStrategy({
      upperPrice: 20,
      lowerPrice: 10,
      gridCount: 10,
    });

    const bars = [makeBar("2024-01-01", 15), makeBar("2024-01-02", 15)];
    const result = strategy.calculate(bars);
    expect(result.signal).toBe(SignalType.HOLD);
    expect(result.reason).toContain("初始化");
  });

  it("价格下跌触发 BUY 信号", () => {
    const strategy = new GridStrategy({
      upperPrice: 20,
      lowerPrice: 10,
      gridCount: 10,
    });

    // 第一次调用初始化
    strategy.calculate([makeBar("2024-01-01", 15), makeBar("2024-01-02", 15)]);

    // 价格下跌到 12（跨过多条网格线）
    const result = strategy.calculate([
      makeBar("2024-01-01", 15),
      makeBar("2024-01-02", 15),
      makeBar("2024-01-03", 12),
    ]);

    expect(result.signal).toBe(SignalType.BUY);
  });

  it("价格上涨触发 SELL 信号", () => {
    const strategy = new GridStrategy({
      upperPrice: 20,
      lowerPrice: 10,
      gridCount: 10,
    });

    // 第一次调用初始化
    strategy.calculate([makeBar("2024-01-01", 15), makeBar("2024-01-02", 15)]);

    // 价格上涨到 18
    const result = strategy.calculate([
      makeBar("2024-01-01", 15),
      makeBar("2024-01-02", 15),
      makeBar("2024-01-03", 18),
    ]);

    expect(result.signal).toBe(SignalType.SELL);
  });

  it("价格不变时返回 HOLD", () => {
    const strategy = new GridStrategy({
      upperPrice: 20,
      lowerPrice: 10,
      gridCount: 10,
    });

    // 初始化
    strategy.calculate([makeBar("2024-01-01", 15), makeBar("2024-01-02", 15)]);

    // 价格不变
    const result = strategy.calculate([
      makeBar("2024-01-01", 15),
      makeBar("2024-01-02", 15),
      makeBar("2024-01-03", 15.05), // 微小变动仍在同一格
    ]);

    expect(result.signal).toBe(SignalType.HOLD);
  });
});
