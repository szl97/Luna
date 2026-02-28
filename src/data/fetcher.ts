import { EASTMONEY_KLINE_URL, getSecId } from "../constants.js";
import { logger } from "../logger.js";

/** 日线数据结构 */
export interface DailyBar {
  date: string;       // "2024-01-15"
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;     // 成交量（股）
  amount: number;     // 成交额（元）
  turnover: number;   // 换手率 (%)
  changePct: number;  // 涨跌幅 (%)
}

/**
 * 从东方财富获取日线数据
 * @param symbol 股票代码，如 "603993"
 * @param startDate 起始日期，如 "20220101"
 * @param endDate 结束日期，如 "20261231"
 */
export async function fetchDailyBars(
  symbol: string,
  startDate: string,
  endDate: string
): Promise<DailyBar[]> {
  const secid = getSecId(symbol);
  const params = new URLSearchParams({
    secid,
    klt: "101",               // 日线
    fqt: "1",                 // 前复权
    beg: startDate,
    end: endDate,
    fields1: "f1,f2,f3,f4,f5,f6",
    fields2: "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    _: Date.now().toString(),
  });

  const url = `${EASTMONEY_KLINE_URL}?${params.toString()}`;
  logger.debug(`请求东方财富 API: ${symbol}, ${startDate} ~ ${endDate}`);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`获取数据失败: HTTP ${response.status}`);
  }

  const json = await response.json();

  if (!json.data || !json.data.klines) {
    logger.warn(`${symbol}: 东方财富返回数据为空`);
    return [];
  }

  const bars: DailyBar[] = json.data.klines.map((line: string) => {
    // 格式: 日期,开盘,收盘,最高,最低,成交量,成交额,振幅,涨跌幅,涨跌额,换手率
    const parts = line.split(",");
    return {
      date: parts[0],
      open: parseFloat(parts[1]),
      close: parseFloat(parts[2]),
      high: parseFloat(parts[3]),
      low: parseFloat(parts[4]),
      volume: parseInt(parts[5], 10),
      amount: parseFloat(parts[6]),
      turnover: parseFloat(parts[10]) || 0,
      changePct: parseFloat(parts[8]) || 0,
    };
  });

  logger.info(`${symbol}: 获取到 ${bars.length} 条日线数据`);
  return bars;
}

/**
 * 从东方财富获取分时K线数据
 * @param symbol 股票代码，如 "603993"
 * @param klt K线类型，5=5分钟线, 15=15分钟线, 30=30分钟线, 60=60分钟线
 * @param startDate 起始日期，如 "20240101"
 * @param endDate 结束日期，如 "20261231"
 */
export async function fetchIntradayBars(
  symbol: string,
  klt: number,
  startDate: string,
  endDate: string
): Promise<DailyBar[]> {
  const secid = getSecId(symbol);
  const params = new URLSearchParams({
    secid,
    klt: String(klt),            // 5=5分钟, 15=15分钟, 30=30分钟, 60=60分钟
    fqt: "1",                     // 前复权
    beg: startDate,
    end: endDate,
    fields1: "f1,f2,f3,f4,f5,f6",
    fields2: "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    _: Date.now().toString(),
  });

  const url = `${EASTMONEY_KLINE_URL}?${params.toString()}`;
  logger.debug(`请求东方财富分时API: ${symbol}, klt=${klt}, ${startDate} ~ ${endDate}`);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`获取分时数据失败: HTTP ${response.status}`);
  }

  const json = await response.json();

  if (!json.data || !json.data.klines) {
    logger.warn(`${symbol}: 东方财富返回分时数据为空`);
    return [];
  }

  const bars: DailyBar[] = json.data.klines.map((line: string) => {
    // 格式同日线: 日期时间,开盘,收盘,最高,最低,成交量,成交额,振幅,涨跌幅,涨跌额,换手率
    // 分时date格式: "2024-01-15 09:35"
    const parts = line.split(",");
    return {
      date: parts[0],
      open: parseFloat(parts[1]),
      close: parseFloat(parts[2]),
      high: parseFloat(parts[3]),
      low: parseFloat(parts[4]),
      volume: parseInt(parts[5], 10),
      amount: parseFloat(parts[6]),
      turnover: parseFloat(parts[10]) || 0,
      changePct: parseFloat(parts[8]) || 0,
    };
  });

  logger.info(`${symbol}: 获取到 ${bars.length} 条${klt}分钟K线数据`);
  return bars;
}

/**
 * 获取最新行情价格（实时）
 */
export async function fetchLatestPrice(symbol: string): Promise<number | null> {
  const secid = getSecId(symbol);
  const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${secid}&fields=f43&_=${Date.now()}`;

  try {
    const response = await fetch(url);
    const json = await response.json();
    if (json.data && json.data.f43) {
      // f43 是最新价，单位是分，需要除以100
      // 注：部分接口返回的是元，需要根据实际情况调整
      const price = json.data.f43 / 100;
      return price;
    }
    return null;
  } catch (err) {
    logger.error(`获取 ${symbol} 最新价格失败: ${err}`);
    return null;
  }
}
