import cron from "node-cron";
import { loadConfig } from "../config.js";
import { updateStockData, updateIntradayData } from "../data/updater.js";
import { TradeExecutor } from "../trading/executor.js";
import { PaperBroker } from "../trading/paper-broker.js";
import { createNotifiers } from "../notify/notifier.js";
import { isTradingTime } from "../constants.js";
import { logger } from "../logger.js";

/**
 * 启动定时任务
 * 工作日在指定时间执行策略
 */
export async function startScheduler(): Promise<void> {
  const config = loadConfig();
  const { strategyRunTime, timezone } = config.scheduler;

  const [hour, minute] = strategyRunTime.split(":");
  // node-cron 表达式: 分 时 日 月 星期(1-5=周一到周五)
  const cronExpr = `${minute} ${hour} * * 1-5`;

  logger.info(
    `定时任务已配置: ${cronExpr} (${timezone})，工作日 ${strategyRunTime} 执行`
  );

  // 初始化 Broker
  const broker = new PaperBroker(config.backtest.commissionRate);
  await broker.connect();

  // 创建通知器
  const notifiers = createNotifiers(config.notify.channels);

  // 创建执行器
  const executor = new TradeExecutor(
    broker,
    notifiers,
    config.trading.risk,
    config.trading.mode
  );

  cron.schedule(
    cronExpr,
    async () => {
      logger.info("===== 定时任务开始执行 =====");

      try {
        // 1. 更新数据
        logger.info("步骤1: 更新行情数据...");
        for (const stock of config.stocks) {
          try {
            await updateStockData(stock.symbol, config.data.historyYears);
          } catch (err) {
            logger.error(`${stock.name}(${stock.symbol}) 数据更新失败: ${err}`);
          }
        }

        // 2. 执行策略 + 交易
        logger.info("步骤2: 执行策略...");
        const results = await executor.executeAll(config.stocks);

        // 3. 输出汇总
        for (const result of results) {
          const stock = config.stocks.find((s) => s.symbol === result.symbol);
          const name = stock?.name ?? result.symbol;
          if (result.skipped) {
            logger.info(`${name}: ${result.signal.signal} - ${result.reason}`);
          } else {
            logger.info(
              `${name}: ${result.signal.signal} - ${result.order?.message}`
            );
          }
        }

        logger.info("===== 定时任务执行完毕 =====");
      } catch (err) {
        logger.error(`定时任务执行异常: ${err}`);
      }
    },
    { timezone }
  );

  // 盘中定时任务（分时策略）
  const intradayStocks = config.stocks.filter((s) => s.intraday?.enabled);
  if (config.scheduler.intraday?.enabled && intradayStocks.length > 0) {
    const intervalMin = config.scheduler.intraday.intervalMinutes ?? 5;
    const intradayCron = `*/${intervalMin} 9-14 * * 1-5`;

    cron.schedule(
      intradayCron,
      async () => {
        if (!isTradingTime()) {
          logger.debug("非交易时段，跳过盘中检查");
          return;
        }

        logger.info("===== 盘中策略检查 =====");

        try {
          // 1. 更新分时数据
          for (const stock of intradayStocks) {
            try {
              const klt = stock.intraday!.klt ?? 5;
              await updateIntradayData(stock.symbol, klt);
            } catch (err) {
              logger.error(`${stock.name}(${stock.symbol}) 分时数据更新失败: ${err}`);
            }
          }

          // 2. 执行盘中策略
          for (const stock of intradayStocks) {
            try {
              const result = await executor.executeIntradayForStock(stock);
              const stockName = stock.name ?? stock.symbol;
              if (result.skipped) {
                logger.info(`[盘中] ${stockName}: ${result.signal.signal} - ${result.reason}`);
              } else {
                logger.info(`[盘中] ${stockName}: ${result.signal.signal} - ${result.order?.message}`);
              }
            } catch (err) {
              logger.error(`[盘中] ${stock.name}(${stock.symbol}) 执行失败: ${err}`);
            }
          }

          logger.info("===== 盘中策略检查完毕 =====");
        } catch (err) {
          logger.error(`盘中策略执行异常: ${err}`);
        }
      },
      { timezone }
    );

    console.log(`   盘中策略: 每${intervalMin}分钟检查 ${intradayStocks.length} 只股票`);
  }

  console.log(
    `\n🚀 Luna 已启动，工作日 ${strategyRunTime} 自动执行策略`
  );
  console.log(`   监控 ${config.stocks.length} 只股票`);
  console.log(`   交易模式: ${config.trading.mode}`);
  console.log(`   按 Ctrl+C 停止\n`);
}
