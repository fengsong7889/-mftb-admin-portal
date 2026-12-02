/**
 * 瀑布流团购目录适配层
 *
 * 商品分支（团购到店商品推广购买链路）已接真实后端 biz_groupbuy_catalog 接口：
 * 集团候选真源为集团管理 biz_merchant_group，商品候选与归属校验真源为 biz_groupbuy_product 表（服务端下单时再次裁决）。
 * 门店分支与预览候选仍委托 Mock（瀑布流预览未接入，签名保持不变，接入时只替换实现）。
 */
import request, { SILENT_HEADER } from './request'
import type { WaterfallContentType, WaterfallSortMode, WaterfallCatalogChannel } from '@mftb/contracts/waterfallTypes'
import {
  mockListCategories,
  mockSearchItems,
  mockGetItemsByIds,
  mockCandidatesByCategories,
  mockCategoryName,
  type MockCategory,
  type MockCatalogItem,
} from './mock/waterfallCatalogMock'

export type { MockCategory as WaterfallCategory }
export type WaterfallCatalogItem = MockCatalogItem & {
  /** 商品级适用门店（第二阶段目录接入）；未配置时购买页按所选集团门店展示 */
  applicableStores?: Array<{ id: string; name: string }>
}

const delay = (ms = 200) => new Promise(resolve => setTimeout(resolve, ms))

/** 靜默請求：後端不可用判定由调用方降级处理，不弹全局错误 */
const SILENT = { headers: { [SILENT_HEADER]: '1' } }

/** 后端 GroupbuyProductVO 原始行（适配为 WaterfallCatalogItem） */
interface GroupbuyProductRow {
  productCode: string
  productName: string
  brand?: string
  groupCode?: string
  groupName?: string
  categoryCode?: string
  categoryName?: string
  price?: number
  originPrice?: number
  monthlySales?: number
  stock?: number | null
  image?: string
  enabled?: number
}

function toCatalogItem(row: GroupbuyProductRow): MockCatalogItem {
  return {
    id: row.productCode,
    name: row.productName,
    contentType: 'product',
    channel: 'groupBuy',
    brand: row.brand ?? '',
    categoryId: row.categoryCode ?? '',
    categoryName: row.categoryName,
    enabled: row.enabled === 1,
    price: row.price,
    originPrice: row.originPrice,
    monthlySales: row.monthlySales,
    stock: row.stock ?? undefined,
    image: row.image,
    groupCode: row.groupCode,
    groupName: row.groupName,
  }
}

/** 读取分类（按内容类型 / 品牌） */
export async function fetchWaterfallCategories(
  contentType: WaterfallContentType,
  brand?: string,
  channel: WaterfallCatalogChannel = 'groupBuy',
): Promise<MockCategory[]> {
  await delay()
  return mockListCategories(contentType, brand, channel)
}

/** 分页搜索资源（门店 / 商品）
 * 商品分支走真实目录 GET /groupbuy/catalog/products；门店分支仍委托 Mock（预览未接入）。 */
export async function searchWaterfallCatalog(params: {
  contentType: WaterfallContentType
  brand?: string
  categoryId?: string
  /** 集团归属过滤（商品购买链路；真实接口按权限内集团裁决） */
  groupCode?: string
  keyword?: string
  channel?: WaterfallCatalogChannel
  page?: number
  size?: number
}): Promise<{ records: MockCatalogItem[]; total: number }> {
  if (params.contentType === 'product') {
    const page = await request.get<unknown, { records: GroupbuyProductRow[]; total: number }>(
      '/groupbuy/catalog/products',
      {
        params: {
          brand: params.brand,
          groupCode: params.groupCode,
          keyword: params.keyword,
          page: params.page ?? 1,
          size: params.size ?? 20,
        },
        ...SILENT,
      },
    )
    return { records: (page?.records ?? []).map(toCatalogItem), total: page?.total ?? 0 }
  }
  await delay()
  return mockSearchItems({
    contentType: params.contentType,
    brand: params.brand,
    categoryId: params.categoryId,
    groupCode: params.groupCode,
    keyword: params.keyword,
    channel: params.channel,
    page: params.page ?? 1,
    size: params.size ?? 20,
  })
}

/** 按 ID 回显资源（编辑/详情时把已保存的 itemId 还原为名称等展示信息） */
export async function fetchCatalogByIds(
  contentType: WaterfallContentType,
  ids: string[],
  channel: WaterfallCatalogChannel = 'groupBuy',
): Promise<MockCatalogItem[]> {
  await delay()
  return mockGetItemsByIds(contentType, ids, channel)
}

/** 集团候选（商品购买链路）：商品分支走真实 GET /groupbuy/catalog/groups（权限内集团）；门店分支保留 Mock 聚合。 */
export async function fetchCatalogGroups(params: {
  contentType: WaterfallContentType
  brand?: string
  channel?: WaterfallCatalogChannel
}): Promise<Array<{ groupCode: string; groupName: string }>> {
  if (params.contentType === 'product') {
    const list = await request.get<unknown, Array<{ groupCode: string; groupName: string }>>(
      '/groupbuy/catalog/groups',
      { params: { brand: params.brand, channel: params.channel ?? 'groupBuy' }, ...SILENT },
    )
    return Array.isArray(list) ? list : []
  }
  await delay()
  const { records } = mockSearchItems({
    contentType: params.contentType,
    brand: params.brand,
    channel: params.channel,
    page: 1,
    size: 500,
  })
  const groups = new Map<string, string>()
  for (const item of records) {
    if (item.enabled && item.groupCode) {
      groups.set(item.groupCode, item.groupName ?? item.groupCode)
    }
  }
  return [...groups.entries()].map(([groupCode, groupName]) => ({ groupCode, groupName }))
}

/** 按分类并集取候选（预览补位用，父含子、去重、排除已固定） */
export async function fetchCategoryCandidates(params: {
  contentType: WaterfallContentType
  brand?: string
  categoryIds: string[]
  excludeItemIds?: string[]
  sortMode?: WaterfallSortMode
  channel?: WaterfallCatalogChannel
  limit?: number
}): Promise<MockCatalogItem[]> {
  await delay()
  return mockCandidatesByCategories(params)
}

/** 同步取分类名称（用于标签展示，Mock 阶段直接查表；真实接入后改为缓存） */
export function getWaterfallCategoryName(id: string): string | undefined {
  return mockCategoryName(id)
}
