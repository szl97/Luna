import { type BaseStrategy, type ComboStrategy, type StrategyParams } from "./types.js";
import { DualMAStrategy } from "./dual-ma.js";
import { BollingerRSIStrategy } from "./bollinger-rsi.js";
import { GridStrategy } from "./grid.js";
import { ComboDualMAStrategy } from "./combo-dual-ma.js";

/** 策略工厂函数类型 */
type StrategyFactory = (params?: StrategyParams) => BaseStrategy;
type ComboStrategyFactory = (params?: StrategyParams) => ComboStrategy;

/** 策略注册表 */
const strategyRegistry = new Map<string, StrategyFactory>();
const comboStrategyRegistry = new Map<string, ComboStrategyFactory>();

// 注册内置策略
strategyRegistry.set("dual-ma", (params) => new DualMAStrategy(params));
strategyRegistry.set("bollinger-rsi", (params) => new BollingerRSIStrategy(params));
strategyRegistry.set("grid", (params) => new GridStrategy(params));

// 注册组合策略
comboStrategyRegistry.set("combo-dual-ma", (params) => new ComboDualMAStrategy(params));

/**
 * 根据名称创建策略实例
 */
export function createStrategy(
  name: string,
  params?: StrategyParams
): BaseStrategy {
  const factory = strategyRegistry.get(name);
  if (!factory) {
    const available = Array.from(strategyRegistry.keys()).join(", ");
    throw new Error(`未知策略: ${name}，可用策略: ${available}`);
  }
  return factory(params);
}

/**
 * 注册自定义策略
 */
export function registerStrategy(
  name: string,
  factory: StrategyFactory
): void {
  strategyRegistry.set(name, factory);
}

/**
 * 根据名称创建组合策略实例
 */
export function createComboStrategy(
  name: string,
  params?: StrategyParams
): ComboStrategy {
  const factory = comboStrategyRegistry.get(name);
  if (!factory) {
    const available = Array.from(comboStrategyRegistry.keys()).join(", ");
    throw new Error(`未知组合策略: ${name}，可用组合策略: ${available}`);
  }
  return factory(params);
}

/**
 * 获取所有已注册策略名称（含组合策略）
 */
export function getAvailableStrategies(): string[] {
  return [
    ...Array.from(strategyRegistry.keys()),
    ...Array.from(comboStrategyRegistry.keys()),
  ];
}
