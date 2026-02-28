/**
 * A股交易常量
 */

// 佣金费率（默认万三，最低5元）
export const DEFAULT_COMMISSION_RATE = 0.0003;
export const MIN_COMMISSION = 5;

// 印花税（千一，仅卖出收取）
export const STAMP_TAX_RATE = 0.001;

// 默认滑点
export const DEFAULT_SLIPPAGE = 0.002;

// A股交易单位（100股为一手）
export const LOT_SIZE = 100;

// 涨跌停幅度
export const LIMIT_UP_PCT = 0.10;    // 主板涨跌停 10%
export const LIMIT_UP_PCT_ST = 0.05; // ST股涨跌停 5%
export const LIMIT_UP_PCT_KCB = 0.20; // 科创板/创业板涨跌停 20%

// 交易时间
export const TRADING_HOURS = {
  morningOpen: "09:30",
  morningClose: "11:30",
  afternoonOpen: "13:00",
  afternoonClose: "15:00",
};

// 东方财富 API 基础 URL
export const EASTMONEY_KLINE_URL =
  "https://push2his.eastmoney.com/api/qt/stock/kline/get";

// 默认初始资金
export const DEFAULT_INITIAL_CASH = 100000;

/**
 * 根据股票代码判断市场前缀
 * 6开头 = 沪市（前缀1），其他 = 深市（前缀0）
 */
export function getSecId(symbol: string): string {
  if (symbol.startsWith("6")) {
    return `1.${symbol}`;
  }
  return `0.${symbol}`;
}

/**
 * 判断当前是否在A股交易时段内
 * 上午 9:30-11:30，下午 13:00-15:00，跳过午休
 */
export function isTradingTime(now?: Date): boolean {
  const d = now ?? new Date();
  // 转换为北京时间
  const bjTime = new Date(d.toLocaleString("en-US", { timeZone: "Asia/Shanghai" }));
  const hours = bjTime.getHours();
  const minutes = bjTime.getMinutes();
  const totalMinutes = hours * 60 + minutes;

  const morningStart = 9 * 60 + 30;   // 09:30
  const morningEnd = 11 * 60 + 30;     // 11:30
  const afternoonStart = 13 * 60;      // 13:00
  const afternoonEnd = 15 * 60;        // 15:00

  return (
    (totalMinutes >= morningStart && totalMinutes <= morningEnd) ||
    (totalMinutes >= afternoonStart && totalMinutes <= afternoonEnd)
  );
}
