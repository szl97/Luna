import { LOT_SIZE, MIN_COMMISSION } from "../constants.js";
import { logger } from "../logger.js";
import type { AccountInfo, PositionInfo } from "./broker.js";

/** 风控配置 */
export interface RiskConfig {
  maxPositionPct: number;       // 单股最大仓位比例（默认25%）
  maxTotalPositionPct: number;  // 总仓位上限（默认80%）
}

const DEFAULT_RISK_CONFIG: RiskConfig = {
  maxPositionPct: 0.25,
  maxTotalPositionPct: 0.80,
};

/**
 * 计算允许买入的数量
 * 综合考虑资金、仓位限制、100股整手约束
 */
export function calculateBuyQuantity(
  symbol: string,
  price: number,
  account: AccountInfo,
  positions: PositionInfo[],
  riskConfig?: Partial<RiskConfig>
): number {
  const config = { ...DEFAULT_RISK_CONFIG, ...riskConfig };
  const { totalAssets, availableCash } = account;

  // 1. 单股最大仓位金额
  const maxPositionValue = totalAssets * config.maxPositionPct;

  // 2. 该股票已有仓位
  const existingPosition = positions.find((p) => p.symbol === symbol);
  const existingValue = existingPosition
    ? existingPosition.quantity * existingPosition.avgCost
    : 0;

  // 3. 还能买入的金额
  const remainingPositionValue = maxPositionValue - existingValue;
  if (remainingPositionValue <= 0) {
    logger.warn(
      `${symbol}: 已达到单股最大仓位限制 (${(config.maxPositionPct * 100).toFixed(0)}%)`
    );
    return 0;
  }

  // 4. 总仓位限制
  const totalPositionValue = positions.reduce(
    (sum, p) => sum + p.quantity * p.avgCost,
    0
  );
  const maxTotalValue = totalAssets * config.maxTotalPositionPct;
  const remainingTotalValue = maxTotalValue - totalPositionValue;
  if (remainingTotalValue <= 0) {
    logger.warn(
      `总仓位已达到上限 (${(config.maxTotalPositionPct * 100).toFixed(0)}%)`
    );
    return 0;
  }

  // 5. 取所有限制中的最小值
  const maxBuyValue = Math.min(
    remainingPositionValue,
    remainingTotalValue,
    availableCash - MIN_COMMISSION // 预留最低佣金
  );

  if (maxBuyValue <= 0) {
    logger.warn(`${symbol}: 可用资金不足`);
    return 0;
  }

  // 6. 计算可买入股数（100股整手）
  const maxShares = Math.floor(maxBuyValue / price / LOT_SIZE) * LOT_SIZE;

  if (maxShares < LOT_SIZE) {
    logger.warn(`${symbol}: 资金不足一手 (需要 ¥${(price * LOT_SIZE).toFixed(2)})`);
    return 0;
  }

  logger.info(
    `${symbol}: 风控计算，允许买入 ${maxShares} 股，约 ¥${(maxShares * price).toFixed(2)}`
  );

  return maxShares;
}

/**
 * 计算允许卖出的数量
 */
export function calculateSellQuantity(
  symbol: string,
  positions: PositionInfo[]
): number {
  const pos = positions.find((p) => p.symbol === symbol);
  if (!pos || pos.quantity === 0) {
    logger.info(`${symbol}: 无持仓，跳过卖出`);
    return 0;
  }
  return pos.quantity; // 全仓卖出
}
