#!/usr/bin/env node

import { Command } from "commander";
import { loadConfig } from "./config.js";
import { initDatabase, closeDb, getDb } from "./data/db.js";
import { updateStockData, refreshStockData, loadBarsFromDb, updateIntradayData, loadIntradayBarsFromDb } from "./data/updater.js";
import { createStrategy, createComboStrategy, getAvailableStrategies } from "./strategy/registry.js";
import { SignalType } from "./strategy/types.js";
import { BacktestEngine } from "./backtest/engine.js";
import { printBacktestReport } from "./backtest/report.js";
import { PaperBroker } from "./trading/paper-broker.js";
import { TradeExecutor } from "./trading/executor.js";
import { createNotifiers } from "./notify/notifier.js";
import { startScheduler } from "./scheduler/jobs.js";
import { tradeLog, position, account } from "./data/schema.js";
import { desc } from "drizzle-orm";
import { logger } from "./logger.js";

const program = new Command();

program
  .name("luna")
  .description("Luna - A股量化择时交易工具")
  .version("0.1.0");

/**
 * luna init - 初始化数据库 + 拉取历史数据
 */
program
  .command("init")
  .description("初始化数据库并拉取历史数据")
  .option("--refresh", "全量刷新（前复权价格在分红后会变化）")
  .action(async (opts) => {
    try {
      const config = loadConfig();
      console.log("📦 初始化数据库...");
      await initDatabase();

      // 初始化模拟账户
      const broker = new PaperBroker(config.backtest.commissionRate);
      await broker.connect();

      console.log(`📊 拉取历史数据（${config.data.historyYears}年）...`);

      for (const stock of config.stocks) {
        console.log(`  → ${stock.name}(${stock.symbol})...`);
        try {
          if (opts.refresh) {
            await refreshStockData(stock.symbol, config.data.historyYears);
          } else {
            await updateStockData(stock.symbol, config.data.historyYears);
          }
        } catch (err) {
          console.error(`  ✗ ${stock.name} 数据拉取失败: ${err}`);
        }
      }

      console.log("✅ 初始化完成");
    } catch (err) {
      console.error(`初始化失败: ${err}`);
      process.exit(1);
    } finally {
      await closeDb();
    }
  });

/**
 * luna update - 增量更新数据
 */
program
  .command("update")
  .description("增量更新行情数据")
  .option("--refresh", "全量刷新")
  .option("--intraday", "同时更新分时K线数据")
  .action(async (opts) => {
    try {
      const config = loadConfig();
      console.log("📊 更新行情数据...");

      for (const stock of config.stocks) {
        try {
          if (opts.refresh) {
            const count = await refreshStockData(stock.symbol, config.data.historyYears);
            console.log(`  ✓ ${stock.name}(${stock.symbol}): 刷新 ${count} 条`);
          } else {
            const count = await updateStockData(stock.symbol, config.data.historyYears);
            console.log(`  ✓ ${stock.name}(${stock.symbol}): 更新 ${count} 条`);
          }
        } catch (err) {
          console.error(`  ✗ ${stock.name}(${stock.symbol}): ${err}`);
        }
      }

      // 更新分时数据
      if (opts.intraday) {
        console.log("\n📊 更新分时K线数据...");
        for (const stock of config.stocks) {
          const klt = stock.intraday?.klt ?? 5;
          try {
            const count = await updateIntradayData(stock.symbol, klt);
            console.log(`  ✓ ${stock.name}(${stock.symbol}): ${klt}分钟线 ${count} 条`);
          } catch (err) {
            console.error(`  ✗ ${stock.name}(${stock.symbol}) 分时数据: ${err}`);
          }
        }
      }

      console.log("✅ 数据更新完成");
    } catch (err) {
      console.error(`更新失败: ${err}`);
      process.exit(1);
    } finally {
      await closeDb();
    }
  });

/**
 * luna backtest - 回测指定股票+策略
 */
program
  .command("backtest")
  .description("回测指定股票和策略")
  .requiredOption("-s, --symbol <symbol>", "股票代码")
  .option("-t, --strategy <name>", "策略名称", "dual-ma")
  .option("--fast <n>", "快线周期（dual-ma）", parseInt)
  .option("--slow <n>", "慢线周期（dual-ma）", parseInt)
  .option("--cash <n>", "初始资金", parseFloat)
  .option("--bb-period <n>", "布林带周期", parseInt)
  .option("--bb-std <n>", "布林带标准差", parseFloat)
  .option("--rsi-period <n>", "RSI 周期", parseInt)
  .option("--upper <n>", "网格上限价格", parseFloat)
  .option("--lower <n>", "网格下限价格", parseFloat)
  .option("--grids <n>", "网格数量", parseInt)
  .option("--intraday", "使用组合策略回测（日线趋势+分时择时）")
  .option("--intraday-days <n>", "分时数据天数", parseInt, 60)
  .action(async (opts) => {
    try {
      const config = loadConfig();
      const stockConfig = config.stocks.find((s) => s.symbol === opts.symbol);

      if (opts.intraday) {
        // 组合策略回测
        console.log(`📈 加载 ${opts.symbol} 的日线数据...`);
        const dailyBars = await loadBarsFromDb(opts.symbol);
        if (dailyBars.length === 0) {
          console.error("没有找到日线数据，请先运行 luna init");
          process.exit(1);
        }
        console.log(`  日线: ${dailyBars.length} 条`);

        const intradayCfg = stockConfig?.intraday;
        const klt = intradayCfg?.klt ?? 5;
        const days = opts.intradayDays ?? 60;

        console.log(`📈 加载 ${opts.symbol} 的${klt}分钟K线数据（最近${days}天）...`);
        const intradayBars = await loadIntradayBarsFromDb(opts.symbol, klt, days);
        if (intradayBars.length === 0) {
          console.error("没有找到分时数据，请先运行 luna update --intraday");
          process.exit(1);
        }
        console.log(`  分时: ${intradayBars.length} 条`);

        const strategyName = intradayCfg?.strategy ?? "combo-dual-ma";
        const comboParams = { ...intradayCfg?.params, ...buildParams(opts) };
        const strategy = createComboStrategy(strategyName, comboParams);

        const engine = new BacktestEngine({
          initialCash: opts.cash ?? config.backtest.initialCash,
          commissionRate: config.backtest.commissionRate,
          stampTaxRate: config.backtest.stampTaxRate,
          slippage: config.backtest.slippage,
        });

        const result = engine.runCombo(dailyBars, intradayBars, strategy);
        printBacktestReport(opts.symbol, `${strategy.name}(${strategy.getParamsDescription()})`, result);
      } else {
        // 原有日线策略回测
        const params = buildParams(opts);
        const mergedParams = { ...stockConfig?.params, ...params };

        console.log(`📈 加载 ${opts.symbol} 的历史数据...`);
        const bars = await loadBarsFromDb(opts.symbol);

        if (bars.length === 0) {
          console.error("没有找到历史数据，请先运行 luna init");
          process.exit(1);
        }

        console.log(`  共 ${bars.length} 条K线数据`);

        const strategy = createStrategy(opts.strategy, mergedParams);
        const engine = new BacktestEngine({
          initialCash: opts.cash ?? config.backtest.initialCash,
          commissionRate: config.backtest.commissionRate,
          stampTaxRate: config.backtest.stampTaxRate,
          slippage: config.backtest.slippage,
        });

        const result = engine.run(bars, strategy);
        printBacktestReport(opts.symbol, `${strategy.name}(${strategy.getParamsDescription()})`, result);
      }
    } catch (err) {
      console.error(`回测失败: ${err}`);
      process.exit(1);
    } finally {
      await closeDb();
    }
  });

/**
 * luna signal - 查看当前信号
 */
program
  .command("signal")
  .description("查看当前策略信号")
  .option("-s, --symbol <symbol>", "股票代码")
  .option("--all", "查看所有配置股票")
  .option("--intraday", "使用组合策略（日线趋势+分时信号）")
  .action(async (opts) => {
    try {
      const config = loadConfig();
      let stocks = config.stocks;

      if (opts.symbol) {
        const found = stocks.find((s) => s.symbol === opts.symbol);
        if (found) {
          stocks = [found];
        } else {
          // 如果配置中没有，用默认策略
          stocks = [{ symbol: opts.symbol, name: opts.symbol, strategy: "dual-ma" }];
        }
      }

      if (stocks.length === 0) {
        console.error("请指定股票代码 (-s) 或在配置文件中添加股票");
        process.exit(1);
      }

      // 盘中组合策略模式
      if (opts.intraday) {
        console.log("\n📡 组合策略信号（日线趋势 + 分时择时）\n");

        for (const stock of stocks) {
          const dailyBars = await loadBarsFromDb(stock.symbol);
          if (dailyBars.length === 0) {
            console.log(`  ${stock.name}(${stock.symbol}): 无日线数据，请先运行 luna init`);
            continue;
          }

          const intradayCfg = stock.intraday;
          const strategyName = intradayCfg?.strategy ?? "combo-dual-ma";
          const klt = intradayCfg?.klt ?? 5;
          const combo = createComboStrategy(strategyName, intradayCfg?.params);

          const trend = combo.analyzeTrend(dailyBars);
          const trendEmoji = trend === "BULLISH" ? "🟢" : trend === "BEARISH" ? "🔴" : "⚪";

          console.log(`  ${trendEmoji} ${stock.name}(${stock.symbol})`);
          console.log(`     日线趋势: ${trend}`);

          const intradayBars = await loadIntradayBarsFromDb(stock.symbol, klt, 5);
          if (intradayBars.length === 0) {
            console.log(`     分时数据: 无（请运行 luna update --intraday）`);
            console.log();
            continue;
          }

          const signal = combo.analyzeEntry(intradayBars, trend);
          const sigEmoji = signal.signal === SignalType.BUY ? "🟢" :
                           signal.signal === SignalType.SELL ? "🔴" : "⚪";

          console.log(`     分时信号: ${sigEmoji} ${signal.signal}  置信度: ${(signal.confidence * 100).toFixed(0)}%`);
          console.log(`     价格: ¥${signal.price}`);
          console.log(`     原因: ${signal.reason}`);

          const indicatorStr = Object.entries(signal.indicators)
            .map(([k, v]) => `${k}=${typeof v === "number" ? v.toFixed(2) : v}`)
            .join(", ");
          if (indicatorStr) {
            console.log(`     指标: ${indicatorStr}`);
          }
          console.log();
        }
      } else {
        // 原有日线策略模式
        console.log("\n📡 当前策略信号\n");

        for (const stock of stocks) {
          const bars = await loadBarsFromDb(stock.symbol);
          if (bars.length === 0) {
            console.log(`  ${stock.name}(${stock.symbol}): 无数据，请先运行 luna init`);
            continue;
          }

          const strategy = createStrategy(stock.strategy, stock.params);
          const signal = strategy.calculate(bars);

          const emoji = signal.signal === SignalType.BUY ? "🟢" :
                        signal.signal === SignalType.SELL ? "🔴" : "⚪";

          console.log(`  ${emoji} ${stock.name}(${stock.symbol})`);
          console.log(`     信号: ${signal.signal}  置信度: ${(signal.confidence * 100).toFixed(0)}%`);
          console.log(`     价格: ¥${signal.price}`);
          console.log(`     原因: ${signal.reason}`);

          // 显示关键指标
          const indicatorStr = Object.entries(signal.indicators)
            .map(([k, v]) => `${k}=${typeof v === "number" ? v.toFixed(2) : v}`)
            .join(", ");
          if (indicatorStr) {
            console.log(`     指标: ${indicatorStr}`);
          }
          console.log();
        }
      }
    } catch (err) {
      console.error(`信号获取失败: ${err}`);
      process.exit(1);
    } finally {
      await closeDb();
    }
  });

/**
 * luna run - 启动定时任务
 */
program
  .command("run")
  .description("启动定时任务（持续运行）")
  .action(async () => {
    try {
      const config = loadConfig();
      await initDatabase();
      await startScheduler();
      // 保持进程运行
    } catch (err) {
      console.error(`启动失败: ${err}`);
      process.exit(1);
    }
  });

/**
 * luna positions - 查看当前持仓
 */
program
  .command("positions")
  .description("查看当前模拟持仓")
  .action(async () => {
    try {
      const db = getDb();
      const positions = await db.select().from(position);
      const accounts = await db.select().from(account);

      const acc = accounts[0];
      if (acc) {
        console.log("\n💰 账户信息");
        console.log(`  总资产: ¥${acc.totalAssets.toFixed(2)}`);
        console.log(`  可用现金: ¥${acc.availableCash.toFixed(2)}`);
        console.log();
      }

      if (positions.length === 0) {
        console.log("  📭 当前无持仓\n");
        return;
      }

      console.log("📊 当前持仓");
      console.log(
        "  " +
        padRight("代码", 10) +
        padRight("数量", 10) +
        padRight("成本价", 12) +
        "持仓金额"
      );
      console.log("  " + "─".repeat(50));

      for (const pos of positions) {
        const value = pos.quantity * pos.avgCost;
        console.log(
          "  " +
          padRight(pos.symbol, 10) +
          padRight(String(pos.quantity), 10) +
          padRight(`¥${pos.avgCost.toFixed(2)}`, 12) +
          `¥${value.toFixed(2)}`
        );
      }
      console.log();
    } catch (err) {
      console.error(`查询持仓失败: ${err}`);
      process.exit(1);
    } finally {
      await closeDb();
    }
  });

/**
 * luna trades - 查看交易历史
 */
program
  .command("trades")
  .description("查看交易历史")
  .option("-n, --limit <n>", "显示条数", parseInt, 20)
  .action(async (opts) => {
    try {
      const db = getDb();
      const trades = await db
        .select()
        .from(tradeLog)
        .orderBy(desc(tradeLog.datetime))
        .limit(opts.limit);

      if (trades.length === 0) {
        console.log("\n📭 暂无交易记录\n");
        return;
      }

      console.log(`\n📋 最近 ${trades.length} 笔交易记录\n`);
      console.log(
        "  " +
        padRight("时间", 20) +
        padRight("代码", 10) +
        padRight("方向", 6) +
        padRight("价格", 10) +
        padRight("数量", 8) +
        padRight("金额", 14) +
        "佣金"
      );
      console.log("  " + "─".repeat(80));

      for (const trade of trades) {
        const dir = trade.direction === "BUY" ? "买入" : "卖出";
        const time = trade.datetime instanceof Date
          ? trade.datetime.toISOString().slice(0, 16).replace("T", " ")
          : String(trade.datetime).slice(0, 16);

        console.log(
          "  " +
          padRight(time, 20) +
          padRight(trade.symbol, 10) +
          padRight(dir, 6) +
          padRight(`¥${trade.price.toFixed(2)}`, 10) +
          padRight(String(trade.quantity), 8) +
          padRight(`¥${trade.amount.toFixed(2)}`, 14) +
          `¥${trade.commission.toFixed(2)}`
        );
      }
      console.log();
    } catch (err) {
      console.error(`查询交易记录失败: ${err}`);
      process.exit(1);
    } finally {
      await closeDb();
    }
  });

/**
 * luna strategies - 列出可用策略
 */
program
  .command("strategies")
  .description("列出所有可用策略")
  .action(() => {
    const strategies = getAvailableStrategies();
    console.log("\n📋 可用策略:");
    for (const name of strategies) {
      const desc = {
        "dual-ma": "双均线趋势跟踪（适合周期股）",
        "bollinger-rsi": "布林带+RSI均值回归（适合震荡市）",
        "grid": "网格交易（适合区间震荡）",
        "combo-dual-ma": "日线双均线定方向+分时双均线择时（盘中策略）",
      }[name] ?? "";
      console.log(`  • ${name} - ${desc}`);
    }
    console.log();
  });

program.parse();

function buildParams(opts: Record<string, unknown>): Record<string, number> {
  const params: Record<string, number> = {};
  if (opts.fast) params.fastPeriod = opts.fast as number;
  if (opts.slow) params.slowPeriod = opts.slow as number;
  if (opts.bbPeriod) params.bbPeriod = opts.bbPeriod as number;
  if (opts.bbStd) params.bbStd = opts.bbStd as number;
  if (opts.rsiPeriod) params.rsiPeriod = opts.rsiPeriod as number;
  if (opts.upper) params.upperPrice = opts.upper as number;
  if (opts.lower) params.lowerPrice = opts.lower as number;
  if (opts.grids) params.gridCount = opts.grids as number;
  return params;
}

function padRight(s: string, len: number): string {
  let width = 0;
  for (const ch of s) {
    width += ch.charCodeAt(0) > 127 ? 2 : 1;
  }
  return s + " ".repeat(Math.max(0, len - width));
}
