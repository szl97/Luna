import type { BacktestResult } from "./engine.js";

/**
 * 生成回测报告（控制台表格输出）
 */
export function printBacktestReport(
  symbol: string,
  strategyName: string,
  result: BacktestResult
): void {
  const divider = "═".repeat(60);
  const thinDivider = "─".repeat(60);

  console.log();
  console.log(divider);
  console.log(`  Luna 回测报告`);
  console.log(divider);
  console.log(`  股票代码: ${symbol}`);
  console.log(`  策略: ${strategyName}`);
  console.log(`  回测区间: ${result.startDate} ~ ${result.endDate}`);
  console.log(`  交易天数: ${result.tradingDays}`);
  console.log(thinDivider);

  // 核心指标
  console.log(`  📊 核心指标`);
  console.log(`  总收益率:     ${pct(result.totalReturn)}`);
  console.log(`  年化收益率:   ${pct(result.annualReturn)}`);
  console.log(`  最大回撤:     ${pct(result.maxDrawdown)}`);
  console.log(`  夏普比率:     ${result.sharpeRatio.toFixed(2)}`);
  console.log(`  最终资产:     ¥${result.finalValue.toLocaleString()}`);
  console.log(thinDivider);

  // 交易统计
  console.log(`  📈 交易统计`);
  console.log(`  总交易次数:   ${result.totalTrades} 对`);
  console.log(`  胜率:         ${pct(result.winRate)}`);
  console.log(`  盈亏比:       ${result.profitFactor === Infinity ? "∞" : result.profitFactor.toFixed(2)}`);
  console.log(thinDivider);

  // 交易明细（最多显示最近20笔）
  if (result.trades.length > 0) {
    console.log(`  📋 交易明细（共 ${result.trades.length} 笔）`);
    console.log(
      "  " +
        padRight("日期", 12) +
        padRight("方向", 6) +
        padRight("价格", 10) +
        padRight("数量", 8) +
        padRight("金额", 14) +
        "原因"
    );
    console.log("  " + "─".repeat(80));

    const displayTrades = result.trades.slice(-20);
    if (result.trades.length > 20) {
      console.log(`  ... 省略前 ${result.trades.length - 20} 笔交易 ...`);
    }

    for (const trade of displayTrades) {
      const dir = trade.direction === "BUY" ? "买入" : "卖出";
      console.log(
        "  " +
          padRight(trade.date, 12) +
          padRight(dir, 6) +
          padRight(`¥${trade.price}`, 10) +
          padRight(String(trade.quantity), 8) +
          padRight(`¥${trade.amount.toLocaleString()}`, 14) +
          truncate(trade.reason, 40)
      );
    }
    console.log(thinDivider);
  }

  // ASCII 资金曲线（简化版）
  if (result.equityCurve.length > 0) {
    console.log(`  📉 资金曲线`);
    printAsciiChart(result.equityCurve.map((e) => e.value));
  }

  console.log(divider);
  console.log();
}

/**
 * ASCII 资金曲线图
 */
function printAsciiChart(values: number[]): void {
  const width = 56;
  const height = 12;

  // 采样到图表宽度
  const sampled: number[] = [];
  const step = Math.max(1, Math.floor(values.length / width));
  for (let i = 0; i < values.length; i += step) {
    sampled.push(values[i]);
  }
  if (sampled.length > width) sampled.length = width;

  const min = Math.min(...sampled);
  const max = Math.max(...sampled);
  const range = max - min || 1;

  // 绘制图表
  for (let row = height - 1; row >= 0; row--) {
    const threshold = min + (range * row) / (height - 1);
    let line = "  ";

    // Y轴标签
    if (row === height - 1) {
      line += padRight(`¥${Math.round(max)}`, 8);
    } else if (row === 0) {
      line += padRight(`¥${Math.round(min)}`, 8);
    } else {
      line += "        ";
    }

    line += "│";

    for (const val of sampled) {
      const normalized = ((val - min) / range) * (height - 1);
      if (Math.round(normalized) >= row) {
        line += "█";
      } else {
        line += " ";
      }
    }

    console.log(line);
  }

  console.log("  " + "        " + "└" + "─".repeat(sampled.length));
}

function pct(n: number): string {
  const sign = n >= 0 ? "+" : "";
  return `${sign}${(n * 100).toFixed(2)}%`;
}

function padRight(s: string, len: number): string {
  // 中文字符占2个宽度
  let width = 0;
  for (const ch of s) {
    width += ch.charCodeAt(0) > 127 ? 2 : 1;
  }
  return s + " ".repeat(Math.max(0, len - width));
}

function truncate(s: string, maxLen: number): string {
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen - 3) + "...";
}
