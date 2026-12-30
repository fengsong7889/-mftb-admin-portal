/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { BRAND_OPTIONS } from '@/constants/brand'
import { getSessionType } from '@/api/merchantAuth'
import { storeBrands } from '../_shared/ad-promotion/merchantPromotionContext'

/**
 * 推廣金/贈送明細與頂部指標模塊共用的「集團＋品牌」口徑解析。
 *
 * 商家帳號按集團新增（sessionType=merchant，主體只帶一個集團），集團固定不可選；
 * 平台會話（含擁有多集團數據權限的集團員工）可選集團——但選項一律從後端已按
 * 數據權限收斂的門店列表派生，前端不另造選項，也不把前端過濾當安全邊界。
 */

/** 是否商家帳號會話：商家帳號單集團，集團選擇器禁用；平台會話（含多集團員工）可選 */
export function isMerchantAccount(): boolean {
  return getSessionType() === 'merchant'
}

export interface LedgerGroupOption {
  value: string
  label: string
}

/** 授權門店派生的集團選項（按首次出現順序去重）：只包含當前帳號數據權限內的集團；
    標籤用「名稱（ID）」與門店選項同款，搜索框可直接按編碼或名稱過濾 */
export function ledgerGroupOptions(stores: { groupCode?: string; groupName?: string }[]): LedgerGroupOption[] {
  const seen = new Map<string, string>()
  stores.forEach(store => {
    const code = store.groupCode ?? ''
    if (code && !seen.has(code)) seen.set(code, store.groupName ? `${store.groupName}（${code}）` : code)
  })
  return [...seen.entries()].map(([value, label]) => ({ value, label }))
}

/** 集團解析：URL ?groupCode 優先（需在授權選項內），其次會話當前集團，最後回落首個授權集團 */
export function resolveLedgerGroup(
  searchParams: URLSearchParams,
  stores: { groupCode?: string; groupName?: string }[],
  sessionGroupCode?: string,
): string {
  const options = ledgerGroupOptions(stores)
  const fromUrl = searchParams.get('groupCode') ?? ''
  if (options.some(option => option.value === fromUrl)) return fromUrl
  if (sessionGroupCode && options.some(option => option.value === sessionGroupCode)) return sessionGroupCode
  return options[0]?.value ?? ''
}

/** 指定集團下門店的品牌並集（按 BRAND_OPTIONS 順序，未知品牌值追加在後）：錢包按集團+品牌記賬，不局限於當前選中門店 */
export function ledgerBrandOptions(stores: { brand?: string }[]): string[] {
  const seen = new Set<string>()
  stores.forEach(store => storeBrands(store).forEach(value => seen.add(value)))
  const ordered = BRAND_OPTIONS.map(option => option.value).filter(value => seen.has(value))
  return [...ordered, ...[...seen].filter(value => !ordered.includes(value))]
}

/** 明細品牌解析：URL ?brand 優先（需在授權並集內），否則回落首個品牌；頁頭與查詢區共用，保證口徑一致 */
export function resolveLedgerBrand(searchParams: URLSearchParams, stores: { brand?: string }[]): string {
  const options = ledgerBrandOptions(stores)
  const fromUrl = searchParams.get('brand') ?? ''
  return options.includes(fromUrl) ? fromUrl : options[0] ?? ''
}