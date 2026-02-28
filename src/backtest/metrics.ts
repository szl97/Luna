import type { TradeRecord } from "./engine.js";

/** 回测指标计算结果 */
export interface BacktestMetrics {
  totalReturn: number;
  annualReturn: number;
  maxDrawdown: number;
  sharpeRatio: number;
  winRate: number;
  totalTrades: number;
  profitFactor: number;
}

/**
 * 计算回测指标
 */
export function calculateMetrics(
  initialCash: number,
  finalValue: number,
  equityCurve: number[],
  trades: TradeRecord[],
  startDate: string,
  endDate: string
): BacktestMetrics {
  // 总收益率
  const totalReturn = (finalValue - initialCash) / initialCash;

  // 年化收益率
  const start = new Date(startDate);
  const end = new Date(endDate);
  const years = (end.getTime() - start.getTime()) / (365.25 * 24 * 3600 * 1000);
  const annualReturn = years > 0 ? Math.pow(1 + totalReturn, 1 / years) - 1 : 0;

  // 最大回撤
  const maxDrawdown = calculateMaxDrawdown(equityCurve);

  // 日收益率序列（用于计算夏普比率）
  const dailyReturns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    dailyReturns.push((equityCurve[i] - equityCurve[i - 1]) / equityCurve[i - 1]);
  }

  // 夏普比率（无风险利率取年化3%，约日化0.012%）
  const riskFreeDaily = 0.03 / 252;
  const sharpeRatio = calculateSharpe(dailyReturns, riskFreeDaily);

  // 胜率和盈亏比
  const { winRate, profitFactor, totalTrades } = calculateTradeStats(trades);

  return {
    totalReturn,
    annualReturn,
    maxDrawdown,
    sharpeRatio,
    winRate,
    totalTrades,
    profitFactor,
  };
}

/** 计算最大回撤 */
function calculateMaxDrawdown(equityCurve: number[]): number {
  if (equityCurve.length === 0) return 0;

  let maxValue = equityCurve[0];
  let maxDrawdown = 0;

  for (const value of equityCurve) {
    if (value > maxValue) maxValue = value;
    const drawdown = (maxValue - value) / maxValue;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
  }

  return maxDrawdown;
}

/** 计算夏普比率 */
function calculateSharpe(
  dailyReturns: number[],
  riskFreeDaily: number
): number {
  if (dailyReturns.length === 0) return 0;

  const excessReturns = dailyReturns.map((r) => r - riskFreeDaily);
  const mean = excessReturns.reduce((a, b) => a + b, 0) / excessReturns.length;
  const variance =
    excessReturns.reduce((sum, r) => sum + (r - mean) ** 2, 0) /
    excessReturns.length;
  const std = Math.sqrt(variance);

  if (std === 0) return 0;

  // 年化夏普比率
  return (mean / std) * Math.sqrt(252);
}

/** 计算交易统计 */
function calculateTradeStats(trades: TradeRecord[]): {
  winRate: number;
  profitFactor: number;
  totalTrades: number;
} {
  // 将交易配对（买入+卖出为一对）
  const pairs: { buy: TradeRecord; sell: TradeRecord }[] = [];
  let pendingBuy: TradeRecord | null = null;

  for (const trade of trades) {
    if (trade.direction === "BUY") {
      pendingBuy = trade;
    } else if (trade.direction === "SELL" && pendingBuy) {
      pairs.push({ buy: pendingBuy, sell: trade });
      pendingBuy = null;
    }
  }

  const totalTrades = pairs.length;
  if (totalTrades === 0) return { winRate: 0, profitFactor: 0, totalTrades: 0 };

  let wins = 0;
  let totalProfit = 0;
  let totalLoss = 0;

  for (const pair of pairs) {
    const profit =
      (pair.sell.price - pair.buy.price) * pair.buy.quantity -
      pair.buy.commission -
      pair.sell.commission -
      pair.sell.stampTax;

    if (profit > 0) {
      wins++;
      totalProfit += profit;
    } else {
      totalLoss += Math.abs(profit);
    }
  }

  const winRate = wins / totalTrades;
  const profitFactor = totalLoss > 0 ? totalProfit / totalLoss : totalProfit > 0 ? Infinity : 0;

  return { winRate, profitFactor, totalTrades };
}
