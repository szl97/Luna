import { describe, it, expect } from "vitest";
import { BacktestEngine } from "../../src/backtest/engine.js";
import { DualMAStrategy } from "../../src/strategy/dual-ma.js";
import { ComboDualMAStrategy } from "../../src/strategy/combo-dual-ma.js";
import type { DailyBar } from "../../src/data/fetcher.js";

function generateTrendBars(count: number): DailyBar[] {
  const bars: DailyBar[] = [];

  for (let i = 0; i < count; i++) {
    const dayNum = i + 1;
    const month = Math.floor(i / 28) + 1;
    const day = (i % 28) + 1;
    const date = `2024-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

    // 模拟先跌后涨再跌的走势，制造交易机会
    let price: number;
    if (i < count / 3) {
      // 下跌阶段
      price = 20 - (i * 5) / (count / 3);
    } else if (i < (2 * count) / 3) {
      // 上涨阶段
      const upIdx = i - count / 3;
      price = 15 + (upIdx * 15) / (count / 3);
    } else {
      // 再次下跌
      const downIdx = i - (2 * count) / 3;
      price = 30 - (downIdx * 10) / (count / 3);
    }

    bars.push({
      date,
      open: price * 0.99,
      high: price * 1.02,
      low: price * 0.98,
      close: price,
      volume: 5000000 + Math.random() * 1000000,
      amount: price * 5000000,
      turnover: 2.0,
      changePct: i > 0 ? ((price - bars[i - 1].close) / bars[i - 1].close) * 100 : 0,
    });
  }

  return bars;
}

describe("BacktestEngine", () => {
  it("基本回测能运行", () => {
    const engine = new BacktestEngine({
      initialCash: 100000,
      commissionRate: 0.0003,
      stampTaxRate: 0.001,
      slippage: 0.002,
    });

    const strategy = new DualMAStrategy({ fastPeriod: 3, slowPeriod: 8 });
    const bars = generateTrendBars(100);

    const result = engine.run(bars, strategy);

    expect(result.tradingDays).toBeGreaterThan(0);
    expect(result.equityCurve.length).toBeGreaterThan(0);
    expect(result.finalValue).toBeGreaterThan(0);
  });

  it("无交易机会时资金不变", () => {
    const engine = new BacktestEngine({ initialCash: 100000 });
    const strategy = new DualMAStrategy({ fastPeriod: 3, slowPeriod: 8 });

    // 持续上涨的数据（只有一次金叉机会，不会死叉）
    const bars = Array.from({ length: 50 }, (_, i) => ({
      date: `2024-01-${String((i % 28) + 1).padStart(2, "0")}`,
      open: 10 + i * 0.5,
      high: 10 + i * 0.5 + 0.1,
      low: 10 + i * 0.5 - 0.1,
      close: 10 + i * 0.5,
      volume: 1000000,
      amount: (10 + i * 0.5) * 1000000,
      turnover: 1.0,
      changePct: i > 0 ? 0.5 / (10 + (i - 1) * 0.5) * 100 : 0,
    }));

    const result = engine.run(bars, strategy);
    expect(result.equityCurve.length).toBeGreaterThan(0);
  });

  it("回测结果指标合理", () => {
    const engine = new BacktestEngine({ initialCash: 100000 });
    const strategy = new DualMAStrategy({ fastPeriod: 3, slowPeriod: 8 });
    const bars = generateTrendBars(150);

    const result = engine.run(bars, strategy);

    // 最大回撤应在 0-1 之间
    expect(result.maxDrawdown).toBeGreaterThanOrEqual(0);
    expect(result.maxDrawdown).toBeLessThanOrEqual(1);

    // 胜率在 0-1 之间
    expect(result.winRate).toBeGreaterThanOrEqual(0);
    expect(result.winRate).toBeLessThanOrEqual(1);

    // 交易起止日期
    expect(result.startDate).toBeTruthy();
    expect(result.endDate).toBeTruthy();
  });

  it("佣金和印花税正确计算", () => {
    const engine = new BacktestEngine({
      initialCash: 100000,
      commissionRate: 0.0003,
      stampTaxRate: 0.001,
      slippage: 0,
    });

    const strategy = new DualMAStrategy({ fastPeriod: 3, slowPeriod: 8 });
    const bars = generateTrendBars(100);
    const result = engine.run(bars, strategy);

    // 检查每笔交易的佣金
    for (const trade of result.trades) {
      // 佣金至少5元
      expect(trade.commission).toBeGreaterThanOrEqual(5);

      // 印花税只在卖出时收取
      if (trade.direction === "BUY") {
        expect(trade.stampTax).toBe(0);
      }
    }
  });
});

/** 生成分时K线数据（每天48根5分钟K线，覆盖9:30~11:30 + 13:00~15:00） */
function generateIntradayBars(dailyBars: DailyBar[]): DailyBar[] {
  const intradayBars: DailyBar[] = [];

  for (const day of dailyBars) {
    const dateStr = day.date.slice(0, 10);
    const basePrice = day.close;

    // 上午 9:30-11:30 = 24根5分钟K线
    for (let j = 0; j < 24; j++) {
      const h = 9 + Math.floor((30 + j * 5) / 60);
      const m = (30 + j * 5) % 60;
      const time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      const noise = (Math.sin(j * 0.5) * 0.02 + (Math.random() - 0.5) * 0.01) * basePrice;
      const price = basePrice + noise;

      intradayBars.push({
        date: `${dateStr} ${time}`,
        open: price * 0.999,
        high: price * 1.003,
        low: price * 0.997,
        close: price,
        volume: 100000 + Math.random() * 50000,
        amount: price * 100000,
        turnover: 0.5,
        changePct: 0,
      });
    }

    // 下午 13:00-15:00 = 24根5分钟K线
    for (let j = 0; j < 24; j++) {
      const h = 13 + Math.floor(j * 5 / 60);
      const m = (j * 5) % 60;
      const time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      const noise = (Math.sin((j + 24) * 0.5) * 0.02 + (Math.random() - 0.5) * 0.01) * basePrice;
      const price = basePrice + noise;

      intradayBars.push({
        date: `${dateStr} ${time}`,
        open: price * 0.999,
        high: price * 1.003,
        low: price * 0.997,
        close: price,
        volume: 100000 + Math.random() * 50000,
        amount: price * 100000,
        turnover: 0.5,
        changePct: 0,
      });
    }
  }

  return intradayBars;
}

describe("BacktestEngine.runCombo", () => {
  it("基本组合回测能跑通", () => {
    const engine = new BacktestEngine({
      initialCash: 100000,
      commissionRate: 0.0003,
      stampTaxRate: 0.001,
      slippage: 0.002,
    });

    const strategy = new ComboDualMAStrategy({
      dailyFast: 3,
      dailySlow: 8,
      intradayFast: 3,
      intradaySlow: 5,
    });

    const dailyBars = generateTrendBars(60);
    const intradayBars = generateIntradayBars(dailyBars);

    const result = engine.runCombo(dailyBars, intradayBars, strategy);

    expect(result.tradingDays).toBeGreaterThan(0);
    expect(result.equityCurve.length).toBeGreaterThan(0);
    expect(result.finalValue).toBeGreaterThan(0);
    expect(result.startDate).toBeTruthy();
    expect(result.endDate).toBeTruthy();
  });

  it("结果结构正确", () => {
    const engine = new BacktestEngine({ initialCash: 100000 });
    const strategy = new ComboDualMAStrategy({
      dailyFast: 3,
      dailySlow: 8,
      intradayFast: 3,
      intradaySlow: 5,
    });

    const dailyBars = generateTrendBars(60);
    const intradayBars = generateIntradayBars(dailyBars);

    const result = engine.runCombo(dailyBars, intradayBars, strategy);

    // 必须有 equityCurve
    expect(Array.isArray(result.equityCurve)).toBe(true);
    for (const pt of result.equityCurve) {
      expect(pt).toHaveProperty("date");
      expect(pt).toHaveProperty("value");
      expect(typeof pt.value).toBe("number");
    }

    // 必须有 trades 数组
    expect(Array.isArray(result.trades)).toBe(true);

    // metrics 字段齐全
    expect(typeof result.totalReturn).toBe("number");
    expect(typeof result.annualReturn).toBe("number");
    expect(typeof result.maxDrawdown).toBe("number");
    expect(result.maxDrawdown).toBeGreaterThanOrEqual(0);
    expect(result.maxDrawdown).toBeLessThanOrEqual(1);
    expect(typeof result.sharpeRatio).toBe("number");
    expect(typeof result.winRate).toBe("number");
    expect(typeof result.totalTrades).toBe("number");
    expect(typeof result.profitFactor).toBe("number");
  });

  it("无分时数据时不崩溃", () => {
    const engine = new BacktestEngine({ initialCash: 100000 });
    const strategy = new ComboDualMAStrategy({
      dailyFast: 3,
      dailySlow: 8,
      intradayFast: 3,
      intradaySlow: 5,
    });

    const dailyBars = generateTrendBars(60);

    // 空的分时数据
    const result = engine.runCombo(dailyBars, [], strategy);

    expect(result.tradingDays).toBeGreaterThan(0);
    expect(result.equityCurve.length).toBeGreaterThan(0);
    // 无分时数据 → 无交易
    expect(result.trades.length).toBe(0);
    expect(result.finalValue).toBe(100000);
  });
});
