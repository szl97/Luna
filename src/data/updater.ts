import { eq, and, max, sql, gte } from "drizzle-orm";
import { getDb } from "./db.js";
import { dailyPrice, intradayPrice } from "./schema.js";
import { fetchDailyBars, fetchIntradayBars, type DailyBar } from "./fetcher.js";
import { logger } from "../logger.js";

/**
 * 增量更新股票日线数据
 * 查询数据库中最新日期，只拉取缺失的数据
 */
export async function updateStockData(
  symbol: string,
  historyYears: number = 3
): Promise<number> {
  const db = getDb();

  // 查询该股票在数据库中的最新日期
  const result = await db
    .select({ latestDate: max(dailyPrice.date) })
    .from(dailyPrice)
    .where(eq(dailyPrice.symbol, symbol));

  const latestDate = result[0]?.latestDate;
  let startDate: string;

  if (latestDate) {
    // 从最新日期的下一天开始拉取
    const d = new Date(latestDate);
    d.setDate(d.getDate() + 1);
    startDate = formatDate(d);
    logger.info(`${symbol}: 数据库最新日期 ${latestDate}，增量更新从 ${startDate} 开始`);
  } else {
    // 全量拉取
    const d = new Date();
    d.setFullYear(d.getFullYear() - historyYears);
    startDate = formatDate(d);
    logger.info(`${symbol}: 无历史数据，全量拉取从 ${startDate} 开始`);
  }

  const endDate = formatDate(new Date());
  const bars = await fetchDailyBars(symbol, startDate, endDate);

  if (bars.length === 0) {
    logger.info(`${symbol}: 无新数据需要更新`);
    return 0;
  }

  // 批量写入数据库
  await insertBars(symbol, bars);
  logger.info(`${symbol}: 成功写入 ${bars.length} 条数据`);
  return bars.length;
}

/**
 * 全量刷新股票数据（前复权价格在分红后会变化）
 */
export async function refreshStockData(
  symbol: string,
  historyYears: number = 3
): Promise<number> {
  const db = getDb();

  // 删除该股票所有数据
  await db.delete(dailyPrice).where(eq(dailyPrice.symbol, symbol));
  logger.info(`${symbol}: 已清空历史数据，开始全量刷新`);

  const d = new Date();
  d.setFullYear(d.getFullYear() - historyYears);
  const startDate = formatDate(d);
  const endDate = formatDate(new Date());

  const bars = await fetchDailyBars(symbol, startDate, endDate);
  if (bars.length === 0) return 0;

  await insertBars(symbol, bars);
  logger.info(`${symbol}: 全量刷新完成，共 ${bars.length} 条数据`);
  return bars.length;
}

/**
 * 从数据库读取日线数据
 */
export async function loadBarsFromDb(symbol: string): Promise<DailyBar[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(dailyPrice)
    .where(eq(dailyPrice.symbol, symbol))
    .orderBy(dailyPrice.date);

  return rows.map((r) => ({
    date: typeof r.date === "string" ? r.date : r.date,
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: r.volume,
    amount: r.amount,
    turnover: r.turnover ?? 0,
    changePct: r.changePct ?? 0,
  }));
}

/** 批量插入日线数据 */
async function insertBars(symbol: string, bars: DailyBar[]): Promise<void> {
  const db = getDb();

  // 分批插入，每批 500 条
  const batchSize = 500;
  for (let i = 0; i < bars.length; i += batchSize) {
    const batch = bars.slice(i, i + batchSize);
    await db.insert(dailyPrice).values(
      batch.map((b) => ({
        symbol,
        date: b.date,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        amount: b.amount,
        turnover: b.turnover,
        changePct: b.changePct,
      }))
    ).onConflictDoUpdate({
      target: [dailyPrice.symbol, dailyPrice.date],
      set: {
        open: sql`excluded.open`,
        high: sql`excluded.high`,
        low: sql`excluded.low`,
        close: sql`excluded.close`,
        volume: sql`excluded.volume`,
        amount: sql`excluded.amount`,
        turnover: sql`excluded.turnover`,
        changePct: sql`excluded.change_pct`,
      },
    });
  }
}

/**
 * 增量更新分时K线数据
 * 东方财富分时数据只保留最近1-2个月，增量逻辑类似日线
 */
export async function updateIntradayData(
  symbol: string,
  klt: number = 5
): Promise<number> {
  const db = getDb();

  // 查询该股票该klt在数据库中的最新时间
  const result = await db
    .select({ latestDatetime: max(intradayPrice.datetime) })
    .from(intradayPrice)
    .where(and(eq(intradayPrice.symbol, symbol), eq(intradayPrice.klt, klt)));

  const latestDatetime = result[0]?.latestDatetime;
  let startDate: string;

  if (latestDatetime) {
    // 从最新时间的日期开始拉取（分时数据以天为粒度请求）
    const d = new Date(latestDatetime);
    startDate = formatDate(d);
    logger.info(`${symbol}: 分时数据最新时间 ${latestDatetime.toISOString()}，增量更新从 ${startDate} 开始`);
  } else {
    // 拉取最近2个月（东方财富分时数据有限）
    const d = new Date();
    d.setMonth(d.getMonth() - 2);
    startDate = formatDate(d);
    logger.info(`${symbol}: 无分时历史数据，拉取从 ${startDate} 开始`);
  }

  const endDate = formatDate(new Date());
  const bars = await fetchIntradayBars(symbol, klt, startDate, endDate);

  if (bars.length === 0) {
    logger.info(`${symbol}: 无新分时数据需要更新`);
    return 0;
  }

  await insertIntradayBars(symbol, klt, bars);
  logger.info(`${symbol}: 成功写入 ${bars.length} 条${klt}分钟K线数据`);
  return bars.length;
}

/**
 * 从数据库读取分时K线数据
 * @param days 读取最近几天的数据，默认5天
 */
export async function loadIntradayBarsFromDb(
  symbol: string,
  klt: number = 5,
  days: number = 5
): Promise<DailyBar[]> {
  const db = getDb();
  const since = new Date();
  since.setDate(since.getDate() - days);

  const rows = await db
    .select()
    .from(intradayPrice)
    .where(
      and(
        eq(intradayPrice.symbol, symbol),
        eq(intradayPrice.klt, klt),
        gte(intradayPrice.datetime, since)
      )
    )
    .orderBy(intradayPrice.datetime);

  return rows.map((r) => ({
    date: r.datetime instanceof Date
      ? r.datetime.toISOString().slice(0, 16).replace("T", " ")
      : String(r.datetime),
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: r.volume,
    amount: r.amount,
    turnover: r.turnover ?? 0,
    changePct: r.changePct ?? 0,
  }));
}

/** 批量插入分时K线数据 */
async function insertIntradayBars(
  symbol: string,
  klt: number,
  bars: DailyBar[]
): Promise<void> {
  const db = getDb();

  const batchSize = 500;
  for (let i = 0; i < bars.length; i += batchSize) {
    const batch = bars.slice(i, i + batchSize);
    await db
      .insert(intradayPrice)
      .values(
        batch.map((b) => ({
          symbol,
          klt,
          datetime: new Date(b.date),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          amount: b.amount,
          turnover: b.turnover,
          changePct: b.changePct,
        }))
      )
      .onConflictDoUpdate({
        target: [intradayPrice.symbol, intradayPrice.klt, intradayPrice.datetime],
        set: {
          open: sql`excluded.open`,
          high: sql`excluded.high`,
          low: sql`excluded.low`,
          close: sql`excluded.close`,
          volume: sql`excluded.volume`,
          amount: sql`excluded.amount`,
          turnover: sql`excluded.turnover`,
          changePct: sql`excluded.change_pct`,
        },
      });
  }
}

/** 日期格式化为 "YYYYMMDD" */
function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}
