/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/**
 * 商品售卖标签（独立词库）前端接口。
 * <p>与「瀑布流计分」prom_word_library / AdTagDecay、「门店身份标签」store_group 完全独立；
 * 频道 1=外卖 2=超市 3=团购，候选词条只取本频道，单商品 ≤10 由服务端裁决，前端仅做体验层提示。
 */
export const SALE_TAG_CHANNEL = {
  FOOD: 1,
  MARKET: 2,
  GROUPBUY: 3,
} as const

/** 单商品每频道售卖标签上限（与后端 MAX_TAGS_PER_PRODUCT 一致，仅用于前端提示，服务端为准） */
export const MAX_SALE_TAGS_PER_PRODUCT = 10

/** 选标下拉项（仅启用词条） */
export interface SaleTagOption {
  id: number
  nameZh: string
  nameEn?: string | null
  bgColor?: string | null
  textColor?: string | null
}

/** 字典行（带被商品引用计数） */
export interface SaleTagDict extends SaleTagOption {
  bizChannel: number
  sortOrder?: number
  status: number
  productCount?: number
}

/** 商品当前售卖标签 */
export interface SaleTagAssignment {
  tagIds: number[]
  tags: SaleTagOption[]
}

export interface SaleTagDictPayload {
  nameZh: string
  nameEn?: string
  bgColor?: string
  textColor?: string
  sortOrder?: number
  status?: number
}

export const saleTagApi = {
  /** 选标下拉项：默认仅启用词条 */
  options: async (channel: number, params?: { includeDisabled?: boolean; keyword?: string }): Promise<SaleTagOption[]> =>
    request.get<unknown, SaleTagOption[]>(`/product-sale-tags/${channel}/options`, { params }),
  /** 字典列表（带引用计数），供标签管理 */
  dictList: async (channel: number, keyword?: string): Promise<SaleTagDict[]> =>
    request.get<unknown, SaleTagDict[]>(`/product-sale-tags/${channel}/tags`, { params: { keyword } }),
  createTag: async (channel: number, payload: SaleTagDictPayload): Promise<SaleTagDict> =>
    request.post<unknown, SaleTagDict>(`/product-sale-tags/${channel}/tags`, payload),
  updateTag: async (id: number, payload: SaleTagDictPayload): Promise<SaleTagDict> =>
    request.put<unknown, SaleTagDict>(`/product-sale-tags/tags/${id}`, payload),
  removeTag: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/product-sale-tags/tags/${id}`),
  /** 读取商品当前售卖标签 */
  get: async (channel: number, productId: number): Promise<SaleTagAssignment> =>
    request.get<unknown, SaleTagAssignment>(`/product-sale-tags/${channel}/products/${productId}/tags`),
  /** 整批替换商品售卖标签（≤10、去重、频道一致、启用由服务端裁决） */
  replace: async (channel: number, productId: number, tagIds: number[]): Promise<SaleTagAssignment> =>
    request.put<unknown, SaleTagAssignment>(`/product-sale-tags/${channel}/products/${productId}/tags`, { tagIds }),
}
