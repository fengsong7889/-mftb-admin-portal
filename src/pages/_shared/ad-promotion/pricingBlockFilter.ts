/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 定价「屏蔽商家」对指定门店是否命中。
 *
 * 口径与后端 `AdAlgorithmServiceImpl.isBlockedForStore` 一致，差别只在粒度：
 * 后端旧实现按**算法**取「该算法启用中的那条定价」判屏蔽，现在同一算法可并存多条定价，
 * 屏蔽名单必须**跟随定价本身**——A 定价屏蔽了麦当劳，麦当劳就选不到 A；B 定价没屏蔽，就选得到 B。
 *
 * 命中条件：`blockMerchant === 1` 且 blockList 里出现该门店的 storeCode，或出现其所属集团的 groupCode。
 * 服务端在下单/查库存时仍会再拦一次（requireNotBlocked），这里只是让下拉不展示买不了的方案。
 */
export interface BlockablePricing {
  /** 屏蔽商家开关：1=启用 2=关闭 */
  blockMerchant?: number
  /** 屏蔽名单 JSON 字符串，元素形如 { storeCode?, groupCode? } */
  blockList?: string
}

export interface BlockTargetStore {
  storeCode?: string
  groupCode?: string
}

export function isPricingBlockedForStore(
  pricing: BlockablePricing,
  store?: BlockTargetStore | null,
): boolean {
  if (!store?.storeCode) return false
  if (pricing.blockMerchant !== 1) return false
  if (!pricing.blockList) return false
  let entries: unknown
  try {
    entries = JSON.parse(pricing.blockList)
  } catch {
    // 名单不是合法 JSON 时不拦：宁可让用户看到方案、由服务端兜底报错，也不要静默藏起可售方案
    return false
  }
  if (!Array.isArray(entries)) return false
  return entries.some((entry) => {
    if (!entry || typeof entry !== 'object') return false
    const record = entry as Record<string, unknown>
    if (record.storeCode != null && String(record.storeCode) === store.storeCode) return true
    if (store.groupCode && record.groupCode != null && String(record.groupCode) === store.groupCode) return true
    return false
  })
}
