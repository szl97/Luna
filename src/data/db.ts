import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { loadConfig } from "../config.js";
import { logger } from "../logger.js";
import * as schema from "./schema.js";

const { Pool } = pg;

let pool: pg.Pool | null = null;

/** 获取数据库连接池（单例） */
export function getPool(): pg.Pool {
  if (!pool) {
    const config = loadConfig();
    pool = new Pool({
      host: config.database.host,
      port: config.database.port,
      user: config.database.user,
      password: config.database.password,
      database: config.database.database,
      max: 10,
    });
    logger.info("数据库连接池已创建");
  }
  return pool;
}

/** 获取 Drizzle ORM 实例 */
export function getDb() {
  return drizzle(getPool(), { schema });
}

/** 初始化数据库表（使用 push 模式） */
export async function initDatabase(): Promise<void> {
  const db = getDb();
  const client = await getPool().connect();

  try {
    // 创建表（如果不存在）
    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_price (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(10) NOT NULL,
        date DATE NOT NULL,
        open DOUBLE PRECISION NOT NULL,
        high DOUBLE PRECISION NOT NULL,
        low DOUBLE PRECISION NOT NULL,
        close DOUBLE PRECISION NOT NULL,
        volume BIGINT NOT NULL,
        amount DOUBLE PRECISION NOT NULL,
        turnover DOUBLE PRECISION,
        change_pct DOUBLE PRECISION
      );

      CREATE UNIQUE INDEX IF NOT EXISTS uq_symbol_date ON daily_price (symbol, date);

      CREATE TABLE IF NOT EXISTS signal_log (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(10) NOT NULL,
        date DATE NOT NULL,
        strategy VARCHAR(50) NOT NULL,
        signal VARCHAR(10) NOT NULL,
        confidence DOUBLE PRECISION,
        price DOUBLE PRECISION NOT NULL,
        indicators JSON,
        reason VARCHAR(500),
        executed BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS trade_log (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(10) NOT NULL,
        datetime TIMESTAMP NOT NULL,
        direction VARCHAR(10) NOT NULL,
        price DOUBLE PRECISION NOT NULL,
        quantity INTEGER NOT NULL,
        amount DOUBLE PRECISION NOT NULL,
        commission DOUBLE PRECISION NOT NULL,
        stamp_tax DOUBLE PRECISION DEFAULT 0,
        strategy VARCHAR(50),
        mode VARCHAR(20) DEFAULT 'paper',
        status VARCHAR(20) DEFAULT 'filled',
        note VARCHAR(500),
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS position (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(10) NOT NULL UNIQUE,
        quantity INTEGER NOT NULL DEFAULT 0,
        avg_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
        last_update TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS account (
        id SERIAL PRIMARY KEY,
        total_assets DOUBLE PRECISION NOT NULL,
        available_cash DOUBLE PRECISION NOT NULL,
        last_update TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS intraday_price (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(10) NOT NULL,
        klt INTEGER NOT NULL,
        datetime TIMESTAMP NOT NULL,
        open DOUBLE PRECISION NOT NULL,
        high DOUBLE PRECISION NOT NULL,
        low DOUBLE PRECISION NOT NULL,
        close DOUBLE PRECISION NOT NULL,
        volume BIGINT NOT NULL,
        amount DOUBLE PRECISION NOT NULL,
        turnover DOUBLE PRECISION,
        change_pct DOUBLE PRECISION
      );

      CREATE UNIQUE INDEX IF NOT EXISTS uq_symbol_klt_datetime ON intraday_price (symbol, klt, datetime);
    `);

    logger.info("数据库表初始化完成");
  } finally {
    client.release();
  }
}

/** 关闭连接池 */
export async function closeDb(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    logger.info("数据库连接已关闭");
  }
}
