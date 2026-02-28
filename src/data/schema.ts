import {
  pgTable,
  serial,
  varchar,
  date,
  doublePrecision,
  bigint,
  timestamp,
  boolean,
  json,
  uniqueIndex,
  integer,
} from "drizzle-orm/pg-core";

/** 日线行情数据 */
export const dailyPrice = pgTable(
  "daily_price",
  {
    id: serial("id").primaryKey(),
    symbol: varchar("symbol", { length: 10 }).notNull(),
    date: date("date").notNull(),
    open: doublePrecision("open").notNull(),
    high: doublePrecision("high").notNull(),
    low: doublePrecision("low").notNull(),
    close: doublePrecision("close").notNull(),
    volume: bigint("volume", { mode: "number" }).notNull(),
    amount: doublePrecision("amount").notNull(),
    turnover: doublePrecision("turnover"),       // 换手率
    changePct: doublePrecision("change_pct"),     // 涨跌幅
  },
  (table) => ({
    symbolDateIdx: uniqueIndex("uq_symbol_date").on(table.symbol, table.date),
  })
);

/** 分时K线数据 */
export const intradayPrice = pgTable(
  "intraday_price",
  {
    id: serial("id").primaryKey(),
    symbol: varchar("symbol", { length: 10 }).notNull(),
    klt: integer("klt").notNull(),                        // K线类型: 5, 15, 30, 60
    datetime: timestamp("datetime").notNull(),
    open: doublePrecision("open").notNull(),
    high: doublePrecision("high").notNull(),
    low: doublePrecision("low").notNull(),
    close: doublePrecision("close").notNull(),
    volume: bigint("volume", { mode: "number" }).notNull(),
    amount: doublePrecision("amount").notNull(),
    turnover: doublePrecision("turnover"),
    changePct: doublePrecision("change_pct"),
  },
  (table) => ({
    symbolKltDatetimeIdx: uniqueIndex("uq_symbol_klt_datetime").on(
      table.symbol,
      table.klt,
      table.datetime
    ),
  })
);

/** 策略信号记录 */
export const signalLog = pgTable("signal_log", {
  id: serial("id").primaryKey(),
  symbol: varchar("symbol", { length: 10 }).notNull(),
  date: date("date").notNull(),
  strategy: varchar("strategy", { length: 50 }).notNull(),
  signal: varchar("signal", { length: 10 }).notNull(),   // BUY / SELL / HOLD
  confidence: doublePrecision("confidence"),
  price: doublePrecision("price").notNull(),
  indicators: json("indicators"),                          // 指标快照
  reason: varchar("reason", { length: 500 }),
  executed: boolean("executed").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

/** 交易记录 */
export const tradeLog = pgTable("trade_log", {
  id: serial("id").primaryKey(),
  symbol: varchar("symbol", { length: 10 }).notNull(),
  datetime: timestamp("datetime").notNull(),
  direction: varchar("direction", { length: 10 }).notNull(), // BUY / SELL
  price: doublePrecision("price").notNull(),
  quantity: integer("quantity").notNull(),
  amount: doublePrecision("amount").notNull(),
  commission: doublePrecision("commission").notNull(),
  stampTax: doublePrecision("stamp_tax").default(0),
  strategy: varchar("strategy", { length: 50 }),
  mode: varchar("mode", { length: 20 }).default("paper"),   // paper / live
  status: varchar("status", { length: 20 }).default("filled"),
  note: varchar("note", { length: 500 }),
  createdAt: timestamp("created_at").defaultNow(),
});

/** 当前持仓（模拟交易用） */
export const position = pgTable("position", {
  id: serial("id").primaryKey(),
  symbol: varchar("symbol", { length: 10 }).notNull().unique(),
  quantity: integer("quantity").notNull().default(0),
  avgCost: doublePrecision("avg_cost").notNull().default(0),
  lastUpdate: timestamp("last_update").defaultNow(),
});

/** 账户信息（模拟交易用） */
export const account = pgTable("account", {
  id: serial("id").primaryKey(),
  totalAssets: doublePrecision("total_assets").notNull(),
  availableCash: doublePrecision("available_cash").notNull(),
  lastUpdate: timestamp("last_update").defaultNow(),
});
