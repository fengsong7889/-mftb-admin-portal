/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 与后端 AdTrafficAlgorithmParams 对齐；不依赖页面、API 或翻译运行时。
 * <p>投流算法（algo_type=15）在批次 1 起新增版本化协议，允许协议键与
 * {@code trafficConfigVersion=4} 扁平字段共存，因此本文件的 {@link TrafficProtocol}
 * 只描述协议侧 7 项，业务代码在合并/拆分 params 时须保留其余扁平字段。
 */
import { AdBusinessType, StarTarget } from './starAlgorithm'

export const TRAFFIC_ALGORITHM_TYPE = 15 as const
export const TRAFFIC_SCHEMA_VERSION = 1 as const
export const TRAFFIC_PROTOCOL_NAME = 'traffic' as const
/** 现行协议要求 v5；旧 v4 扁平记录读入后不强制升级，编辑保存时由新 UI 补协议键。 */
export const TRAFFIC_CONFIG_VERSION_V5 = 5 as const
/** 唯一登记的资格策略；后续演进通过新枚举并行下发，不复用旧值以避免语义漂移。 */
export const TRAFFIC_ELIGIBILITY_POLICY_GROUP_BUY_STRICT_V1 = 'groupBuyStrictV1' as const

export type TrafficTargetType = typeof StarTarget[keyof typeof StarTarget]
export type TrafficEligibilityPolicy = typeof TRAFFIC_ELIGIBILITY_POLICY_GROUP_BUY_STRICT_V1

/**
 * 版本化投流协议根对象；与扁平参数共存，字段名严格与后端 {@code PROTOCOL_KEYS} 一致。
 * <p>{@link TrafficProtocol.trafficConfigVersion} 必须是 v5；{@code eligibilityPolicy} 允许 undefined，
 * 老记录（外卖扁平 v4）没有本字段，读入时保持 undefined 而不是伪造枚举。
 */
export interface TrafficProtocol {
  schemaVersion: typeof TRAFFIC_SCHEMA_VERSION
  protocol: typeof TRAFFIC_PROTOCOL_NAME
  trafficConfigVersion: typeof TRAFFIC_CONFIG_VERSION_V5
  applicableBusinessTypes: readonly [number]
  targetType: TrafficTargetType
  revision: number
  eligibilityPolicy?: TrafficEligibilityPolicy
  /** 其余扁平字段（v4 全部参数）继续原样保留，本类型不声明；由调用方以 {@code Record<string, unknown>} 交叉合并。 */
  [extraField: string]: unknown
}

/** 判定 params 是否已带协议键；只要出现任一协议根字段就视为版本化投流。 */
const PROTOCOL_FIELDS: readonly string[] = [
  'schemaVersion', 'protocol', 'trafficConfigVersion', 'applicableBusinessTypes', 'targetType', 'revision', 'eligibilityPolicy',
]
export function hasTrafficProtocol(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && PROTOCOL_FIELDS.some(field => Object.hasOwn(value, field))
}

/** 构造一份新的门店/商品投流协议根（revision 从 0 起，保存后服务端会自增）。 */
export function makeTrafficProtocol(targetType: TrafficTargetType, businessType: number): TrafficProtocol {
  return {
    schemaVersion: TRAFFIC_SCHEMA_VERSION,
    protocol: TRAFFIC_PROTOCOL_NAME,
    trafficConfigVersion: TRAFFIC_CONFIG_VERSION_V5,
    applicableBusinessTypes: [businessType === AdBusinessType.GROUP_BUY ? AdBusinessType.GROUP_BUY : AdBusinessType.DELIVERY],
    targetType,
    revision: 0,
    eligibilityPolicy: TRAFFIC_ELIGIBILITY_POLICY_GROUP_BUY_STRICT_V1,
  }
}

/** 从扁平参数迁移到版本化协议时保留 v4 全部字段，只在顶层追加协议键；不重命名现有键。 */
export function attachTrafficProtocol(flatParams: Record<string, unknown>, protocol: TrafficProtocol): Record<string, unknown> {
  return { ...flatParams, ...protocol }
}

/** 读取协议对象的 target；无协议旧记录返回 {@link StarTarget.STORE}。 */
export function readTrafficTargetType(params: unknown): TrafficTargetType {
  if (typeof params !== 'object' || params === null) return StarTarget.STORE
  const raw = (params as Record<string, unknown>).targetType
  return raw === StarTarget.PRODUCT ? StarTarget.PRODUCT : StarTarget.STORE
}

/** 读取协议对象的业务线；无协议旧记录返回 undefined（外卖旧链路保持隐式）。 */
export function readTrafficBusinessType(params: unknown): number | undefined {
  if (typeof params !== 'object' || params === null) return undefined
  const raw = (params as Record<string, unknown>).applicableBusinessTypes
  if (!Array.isArray(raw) || raw.length !== 1) return undefined
  const first = raw[0]
  return first === AdBusinessType.GROUP_BUY || first === AdBusinessType.DELIVERY ? first : undefined
}
