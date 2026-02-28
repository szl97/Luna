# Luna - A股量化择时交易工具

日线级别的低频量化交易系统，支持多种策略、回测、模拟交易和消息通知。同时支持**日线定方向 + 5分钟线择时**的盘中组合策略。

## 前置要求

- **Node.js** 20+
- **PostgreSQL** 数据库（本地或远程均可）

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 配置

复制示例配置并修改：

```bash
cp config/config.example.yaml config/config.yaml
```

编辑 `config/config.yaml`，至少需要修改：

- **database** - 数据库连接信息（host、port、user、password、database）
- **stocks** - 你要监控的股票池

```yaml
# 股票池
stocks:
  - symbol: "603993"
    name: "洛阳钼业"
    strategy: "dual-ma"
    params:
      fastPeriod: 10
      slowPeriod: 30

# 数据库
database:
  host: "localhost"
  port: 5432
  user: "postgres"
  password: "your_password"
  database: "luna"
```

> 注意：需要先创建数据库，如 `createdb luna`

### 3. 初始化

```bash
npm run dev -- init
```

这会：
- 自动创建所有数据库表
- 初始化模拟账户（默认10万元）
- 拉取配置中所有股票的历史日线数据（默认3年）

### 4. 查看信号

```bash
# 查看单只股票信号（注意是6位完整代码）
npm run dev -- signal -s 603993

# 查看配置中所有股票的信号
npm run dev -- signal --all
```

输出示例：
```
📡 当前策略信号

  ⚪ 洛阳钼业(603993)
     信号: HOLD  置信度: 0%
     价格: ¥8.52
     原因: 无交叉信号，当前多头排列，快线 8.37，慢线 7.95
     指标: MA10=8.37, MA30=7.95, price=8.52
```

## 所有命令

| 命令 | 说明 |
|------|------|
| `npm run dev -- init` | 初始化数据库 + 拉取历史数据 |
| `npm run dev -- init --refresh` | 全量刷新数据（分红后前复权价会变） |
| `npm run dev -- update` | 增量更新最新行情 |
| `npm run dev -- update --intraday` | 同时更新分时K线数据 |
| `npm run dev -- signal -s 603993` | 查看指定股票的当前信号 |
| `npm run dev -- signal --all` | 查看所有配置股票的信号 |
| `npm run dev -- signal -s 603993 --intraday` | 查看组合策略信号（日线趋势+分时择时） |
| `npm run dev -- backtest -s 603993 -t dual-ma` | 回测指定股票+策略 |
| `npm run dev -- backtest -s 603993 -t dual-ma --fast 5 --slow 20` | 自定义参数回测 |
| `npm run dev -- backtest -s 603993 --intraday` | 组合策略回测（日线趋势+分时择时） |
| `npm run dev -- run` | 启动定时任务（工作日15:30自动执行） |
| `npm run dev -- positions` | 查看当前模拟持仓 |
| `npm run dev -- trades` | 查看交易历史 |
| `npm run dev -- trades -n 50` | 查看最近50笔交易 |
| `npm run dev -- strategies` | 列出所有可用策略 |

## 策略说明

### dual-ma（双均线趋势跟踪）- 默认/推荐

最适合**周期股**（洛阳钼业、半导体等）的趋势行情。

- 金叉（快线上穿慢线）→ 买入
- 死叉（快线下穿慢线）→ 卖出

参数：
- `fastPeriod`：快线周期（默认10）
- `slowPeriod`：慢线周期（默认30）

```bash
npm run dev -- backtest -s 603993 -t dual-ma --fast 10 --slow 30
```

### bollinger-rsi（布林带+RSI均值回归）

适合**震荡市**，捕捉超跌反弹和高位回落。

- 价格触及布林下轨 + RSI超卖 → 买入
- 价格触及布林上轨 + RSI超买 → 卖出

```bash
npm run dev -- backtest -s 603993 -t bollinger-rsi
```

### grid（网格交易）

适合**区间震荡**，需要手动设定价格区间。

```bash
npm run dev -- backtest -s 603993 -t grid --upper 12 --lower 6 --grids 10
```

### combo-dual-ma（日线双均线定方向 + 分时双均线择时）

盘中组合策略，用**日线双均线**判断趋势方向，用**5分钟双均线**寻找入场/出场时机。

- 日线快线在慢线上方（多头趋势） → 只在分时金叉时买入
- 日线快线在慢线下方（空头趋势） → 只在分时死叉时卖出
- 趋势和分时方向不一致时不操作，避免逆势交易

参数：
- `dailyFast`：日线快线周期（默认10）
- `dailySlow`：日线慢线周期（默认30）
- `intradayFast`：分时快线周期（默认5）
- `intradaySlow`：分时慢线周期（默认13）

回测组合策略（需先拉取分时数据）：

```bash
npm run dev -- backtest -s 603993 --intraday
npm run dev -- backtest -s 603993 --intraday --intraday-days 90
```

## 回测示例

```bash
# 洛阳钼业双均线回测
npm run dev -- backtest -s 603993 -t dual-ma

# 自定义参数
npm run dev -- backtest -s 603993 -t dual-ma --fast 5 --slow 20 --cash 200000
```

回测报告包括：总收益率、年化收益率、最大回撤、夏普比率、胜率、盈亏比、交易明细和ASCII资金曲线。

## 定时自动运行

```bash
npm run dev -- run
```

程序会在**工作日 15:30**（收盘后）自动执行：
1. 更新当日行情数据
2. 运行策略计算信号
3. 执行模拟交易（paper模式）
4. 发送通知

如果开启了盘中策略，还会在**交易时段内每5分钟**检查一次分时信号（9:30-11:30、13:00-15:00，午休跳过）。

按 `Ctrl+C` 停止。

## 盘中分时策略

### 原理

日线只能在收盘后给出信号（每天一次），但有时你想在盘中找更精确的买卖点。盘中策略分两步：

1. **日线定方向** — 用日线双均线判断当前是多头还是空头趋势
2. **5分钟线择时** — 在趋势方向一致时，用5分钟双均线的金叉/死叉作为入场信号

### 配置

在 `config/config.yaml` 中为股票开启盘中策略：

```yaml
stocks:
  - symbol: "603993"
    name: "洛阳钼业"
    strategy: "dual-ma"           # 日线策略（收盘后执行）
    params:
      fastPeriod: 10
      slowPeriod: 30
    intraday:                      # 盘中策略（交易时段内执行）
      enabled: true
      strategy: "combo-dual-ma"
      klt: 5                       # 5分钟线
      params:
        dailyFast: 10
        dailySlow: 30
        intradayFast: 5
        intradaySlow: 13

scheduler:
  strategyRunTime: "15:30"
  timezone: "Asia/Shanghai"
  intraday:
    enabled: true                  # 开启盘中定时任务
    intervalMinutes: 5             # 每5分钟检查一次
```

### 使用步骤

```bash
# 1. 初始化（建表 + 拉取日线历史数据）
npm run dev -- init

# 2. 拉取分时K线数据
npm run dev -- update --intraday

# 3. 查看组合策略信号（手动检查）
npm run dev -- signal -s 603993 --intraday
```

输出示例：
```
📡 组合策略信号（日线趋势 + 分时择时）

  🟢 洛阳钼业(603993)
     日线趋势: BULLISH
     分时信号: 🟢 BUY  置信度: 35%
     价格: ¥8.52
     原因: 日线多头趋势，分时5/13均线金叉，择时买入
     指标: intraday_MA5=8.48, intraday_MA13=8.41, price=8.52
```

```bash
# 4. 启动自动运行（收盘策略 + 盘中策略同时运行）
npm run dev -- run
```

### 信号去重

盘中每5分钟检查一次，但同方向信号当日只执行一次：
- 买入信号执行后，当日不再重复买入（除非先卖出了）
- 卖出信号同理

### 交易时段

A股交易时段：
- 上午：9:30 - 11:30
- 下午：13:00 - 15:00
- 午休（11:30 - 13:00）自动跳过

## 通知配置

在 `config/config.yaml` 中配置通知渠道：

```yaml
notify:
  channels:
    # 控制台通知（默认）
    - type: "console"

    # Server酱微信推送（https://sct.ftqq.com/ 注册获取 sendkey）
    - type: "wechat"
      sendkey: "YOUR_SENDKEY"

    # Telegram Bot
    - type: "telegram"
      botToken: "YOUR_BOT_TOKEN"
      chatId: "YOUR_CHAT_ID"
```

## 交易模式

在 `config/config.yaml` 中设置：

```yaml
trading:
  mode: "paper"         # paper = 模拟交易（默认），notify_only = 只发通知不交易
```

## 股票代码说明

- 沪市：6开头的6位数字，如 `603993`（洛阳钼业）、`600519`（贵州茅台）
- 深市：0或3开头，如 `000001`（平安银行）
- 创业板：300开头，如 `300750`
- 科创板：688开头，如 `688981`（中芯国际）

## 运行测试

```bash
npm test
```

## 日志

运行日志保存在 `logs/luna.log`。
