/** 订单结果 */
export interface OrderResult {
  success: boolean;
  orderId?: string;
  price: number;
  quantity: number;
  amount: number;
  commission: number;
  stampTax: number;
  message: string;
}

/** 持仓信息 */
export interface PositionInfo {
  symbol: string;
  quantity: number;
  avgCost: number;
  marketValue: number;
  profitPct: number;
}

/** 账户信息 */
export interface AccountInfo {
  totalAssets: number;
  availableCash: number;
  positionValue: number;
}

/**
 * 交易券商抽象接口
 */
export interface Broker {
  /** 连接/初始化 */
  connect(): Promise<void>;

  /** 买入 */
  buy(symbol: string, price: number, quantity: number): Promise<OrderResult>;

  /** 卖出 */
  sell(symbol: string, price: number, quantity: number): Promise<OrderResult>;

  /** 获取所有持仓 */
  getPositions(): Promise<PositionInfo[]>;

  /** 获取账户信息 */
  getAccount(): Promise<AccountInfo>;

  /** 关闭连接 */
  disconnect(): Promise<void>;
}
