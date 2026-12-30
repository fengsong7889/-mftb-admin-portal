/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import request, { SILENT_HEADER } from './request'

/** 商品标签策略独立于门店/用户策略；当前只定义配置契约，不代表画像累计已接入。 */
export interface ProductTagScoringValues {
  productOrderItemPoints: number
  productDecayDays: number
  productDecayPoints: number
  productTagIdleClearDays: number | null
  productSaturationCap: number
}

export interface ProductTagPolicy {
  schemaVersion: 1
  revision: number
  values: ProductTagScoringValues
  updatedBy: string
  updatedAt: string
}

export interface ProductTagPolicyUpdateRequest {
  expectedRevision: number
  values: ProductTagScoringValues
}

export const PRODUCT_TAG_POLICY_LIMITS = {
  productOrderItemPoints: { min: 1, max: 100 },
  productDecayDays: { min: 1, max: 365 },
  productDecayPoints: { min: 1, max: 100 },
  productTagIdleClearDays: { min: 1, max: 365 },
  productSaturationCap: { min: 10, max: 100000 },
} as const

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function validProductTagScoringValues(value: unknown): value is ProductTagScoringValues {
  if (!isObject(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== Object.keys(PRODUCT_TAG_POLICY_LIMITS).length) return false
  return keys.every(key => {
    if (!Object.hasOwn(PRODUCT_TAG_POLICY_LIMITS, key)) return false
    const number = value[key]
    if (key === 'productTagIdleClearDays' && number === null) return true
    const { min, max } = PRODUCT_TAG_POLICY_LIMITS[key as keyof typeof PRODUCT_TAG_POLICY_LIMITS]
    return typeof number === 'number' && Number.isInteger(number) && number >= min && number <= max
  })
}

/** 无效响应一律拒绝，禁止用默认值补出看不见的配置。 */
export function parseProductTagPolicy(raw: unknown): ProductTagPolicy {
  const allowed = ['schemaVersion', 'revision', 'values', 'updatedBy', 'updatedAt']
  if (!isObject(raw) || raw.schemaVersion !== 1 || typeof raw.revision !== 'number' || !Number.isInteger(raw.revision)
    || raw.revision < 1 || raw.revision > 2147483647
    || typeof raw.updatedBy !== 'string' || typeof raw.updatedAt !== 'string' || !Number.isFinite(Date.parse(raw.updatedAt))
    || Object.keys(raw).some(key => !allowed.includes(key)) || !validProductTagScoringValues(raw.values)) {
    throw new Error('Invalid product tag policy response')
  }
  return { schemaVersion: 1, revision: raw.revision, values: raw.values, updatedBy: raw.updatedBy, updatedAt: raw.updatedAt }
}

const SILENT = { headers: { [SILENT_HEADER]: '1' } }

export async function fetchProductTagPolicy(): Promise<ProductTagPolicy> {
  return parseProductTagPolicy(await request.get<unknown, unknown>('/ad/product-tag-policy', SILENT))
}

export async function updateProductTagPolicy(body: ProductTagPolicyUpdateRequest): Promise<ProductTagPolicy> {
  if (!Number.isInteger(body.expectedRevision) || body.expectedRevision < 1 || body.expectedRevision >= 2147483647
    || Object.keys(body).some(key => !['expectedRevision', 'values'].includes(key))
    || !validProductTagScoringValues(body.values)) {
    throw new Error('Invalid product tag policy request')
  }
  return parseProductTagPolicy(await request.put<unknown, unknown>('/ad/product-tag-policy', body, SILENT))
}

export async function fetchProductTagPolicyRevisions(): Promise<unknown> {
  return request.get<unknown, unknown>('/ad/product-tag-policy/revisions', SILENT)
}
