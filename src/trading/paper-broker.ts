import { eq } from "drizzle-orm";
import { getDb } from "../data/db.js";
import { position, account, tradeLog } from "../data/schema.js";
import {
  DEFAULT_COMMISSION_RATE,
  MIN_COMMISSION,
  STAMP_TAX_RATE,
  DEFAULT_INITIAL_CASH,
} from "../constants.js";
import { logger } from "../logger.js";
import type {
  Broker,
  OrderResult,
  PositionInfo,
  AccountInfo,
} from "./broker.js";

/**
 * 模拟交易 Broker
 * 持仓和账户信息持久化到 PostgreSQL
 */
export class PaperBroker implements Broker {
  private commissionRate: number;

  constructor(commissionRate: number = DEFAULT_COMMISSION_RATE) {
    this.commissionRate = commissionRate;
  }

  async connect(): Promise<void> {
    const db = getDb();

    // 检查是否有账户记录，如果没有则初始化
    const accounts = await db.select().from(account);
    if (accounts.length === 0) {
      await db.insert(account).values({
        totalAssets: DEFAULT_INITIAL_CASH,
        availableCash: DEFAULT_INITIAL_CASH,
      });
      logger.info(`模拟账户初始化完成，初始资金: ¥${DEFAULT_INITIAL_CASH}`);
    }
  }

  async buy(
    symbol: string,
    price: number,
    quantity: number
  ): Promise<OrderResult> {
    const db = getDb();
    const amount = price * quantity;
    const commission = Math.max(amount * this.commissionRate, MIN_COMMISSION);
    const totalCost = amount + commission;

    // 获取账户信息
    const acc = await this.getAccount();
    if (acc.availableCash < totalCost) {
      return {
        success: false,
        price,
        quantity,
        amount,
        commission,
        stampTax: 0,
        message: `资金不足: 需要 ¥${totalCost.toFixed(2)}, 可用 ¥${acc.availableCash.toFixed(2)}`,
      };
    }

    // 更新持仓
    const existing = await db
      .select()
      .from(position)
      .where(eq(position.symbol, symbol));

    if (existing.length > 0) {
      const pos = existing[0];
      const newQty = pos.quantity + quantity;
      const newCost =
        (pos.avgCost * pos.quantity + price * quantity) / newQty;

      await db
        .update(position)
        .set({
          quantity: newQty,
          avgCost: newCost,
          lastUpdate: new Date(),
        })
        .where(eq(position.symbol, symbol));
    } else {
      await db.insert(position).values({
        symbol,
        quantity,
        avgCost: price,
      });
    }

    // 更新账户余额
    await db
      .update(account)
      .set({
        availableCash: acc.availableCash - totalCost,
        totalAssets: acc.totalAssets - commission, // 总资产减去交易成本
        lastUpdate: new Date(),
      })
      .where(eq(account.id, 1));

    // 记录交易
    await db.insert(tradeLog).values({
      symbol,
      datetime: new Date(),
      direction: "BUY",
      price,
      quantity,
      amount,
      commission,
      stampTax: 0,
      mode: "paper",
      status: "filled",
    });

    logger.info(
      `[模拟交易] 买入 ${symbol}: ${quantity}股 × ¥${price} = ¥${amount.toFixed(2)}, 佣金 ¥${commission.toFixed(2)}`
    );

    return {
      success: true,
      orderId: `P${Date.now()}`,
      price,
      quantity,
      amount,
      commission,
      stampTax: 0,
      message: "模拟买入成功",
    };
  }

  async sell(
    symbol: string,
    price: number,
    quantity: number
  ): Promise<OrderResult> {
    const db = getDb();
    const amount = price * quantity;
    const commission = Math.max(amount * this.commissionRate, MIN_COMMISSION);
    const stampTax = amount * STAMP_TAX_RATE;
    const netProceeds = amount - commission - stampTax;

    // 检查持仓
    const existing = await db
      .select()
      .from(position)
      .where(eq(position.symbol, symbol));

    if (existing.length === 0 || existing[0].quantity < quantity) {
      return {
        success: false,
        price,
        quantity,
        amount,
        commission,
        stampTax,
        message: `持仓不足: 需要 ${quantity}股, 持有 ${existing[0]?.quantity ?? 0}股`,
      };
    }

    const pos = existing[0];
    const remainingQty = pos.quantity - quantity;

    // 更新持仓
    if (remainingQty === 0) {
      await db.delete(position).where(eq(position.symbol, symbol));
    } else {
      await db
        .update(position)
        .set({
          quantity: remainingQty,
          lastUpdate: new Date(),
        })
        .where(eq(position.symbol, symbol));
    }

    // 更新账户余额
    const acc = await this.getAccount();
    await db
      .update(account)
      .set({
        availableCash: acc.availableCash + netProceeds,
        totalAssets: acc.totalAssets + netProceeds - pos.avgCost * quantity,
        lastUpdate: new Date(),
      })
      .where(eq(account.id, 1));

    // 记录交易
    await db.insert(tradeLog).values({
      symbol,
      datetime: new Date(),
      direction: "SELL",
      price,
      quantity,
      amount,
      commission,
      stampTax,
      mode: "paper",
      status: "filled",
    });

    const profit = (price - pos.avgCost) * quantity - commission - stampTax;
    logger.info(
      `[模拟交易] 卖出 ${symbol}: ${quantity}股 × ¥${price} = ¥${amount.toFixed(2)}, ` +
        `佣金 ¥${commission.toFixed(2)}, 印花税 ¥${stampTax.toFixed(2)}, ` +
        `盈亏 ¥${profit.toFixed(2)}`
    );

    return {
      success: true,
      orderId: `P${Date.now()}`,
      price,
      quantity,
      amount,
      commission,
      stampTax,
      message: `模拟卖出成功，盈亏 ¥${profit.toFixed(2)}`,
    };
  }

  async getPositions(): Promise<PositionInfo[]> {
    const db = getDb();
    const positions = await db.select().from(position);

    return positions.map((p) => ({
      symbol: p.symbol,
      quantity: p.quantity,
      avgCost: p.avgCost,
      marketValue: 0, // 需要外部更新市场价
      profitPct: 0,
    }));
  }

  async getAccount(): Promise<AccountInfo> {
    const db = getDb();
    const accounts = await db.select().from(account);

    if (accounts.length === 0) {
      return {
        totalAssets: DEFAULT_INITIAL_CASH,
        availableCash: DEFAULT_INITIAL_CASH,
        positionValue: 0,
      };
    }

    const acc = accounts[0];
    return {
      totalAssets: acc.totalAssets,
      availableCash: acc.availableCash,
      positionValue: acc.totalAssets - acc.availableCash,
    };
  }

  async disconnect(): Promise<void> {
    // 无需操作
  }
}
