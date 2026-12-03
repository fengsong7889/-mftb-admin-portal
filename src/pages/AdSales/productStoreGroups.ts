/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 团购商品适用门店的集团归属概览
 * <p>
 * 单独成文件而非放在展示组件里：判定口径要在「选择推广商品」弹窗表格与已选商品卡片两处复用，
 * 组件文件混导出会破坏 Fast Refresh（react-refresh/only-export-components）。
 */

export interface ProductStoreSummaryItem {
  id: string
  name: string
  /** 门店所属集团：跨集团商品的可核销门店不止当前操作集团，标签判定与面板分组都依赖它 */
  groupCode?: string
  groupName?: string
}

export interface ProductStoreGroupBucket {
  /** 分组键：集团编码优先，缺失时回落集团名，两者都无归入 unaffiliated */
  key: string
  /** 分组标题：集团名称，缺失时回落编码；两者都无时为空串，由视图层给 i18n 文案 */
  label: string
  stores: ProductStoreSummaryItem[]
}

export interface ProductStoreGroups {
  /** 按集团分段的全部门店（保持首次出现顺序，服务端已把当前操作集团排在最前） */
  groups: ProductStoreGroupBucket[]
  /** 是否跨集团：可核销门店分属 2 个以上集团 */
  crossGroup: boolean
  /** 参与跨集团判定的集团名，用于卡片副标题 */
  groupLabels: string[]
}

/** 按集团分段（保持首次出现顺序）：全量面板按集团列出，用户一眼看清核销范围跨了哪些集团。
 * 无归属集团时 label 留空：纯数据层不拼硬编码文案，多语言由视图层 t() 负责。 */
function bucketByGroup(stores: ProductStoreSummaryItem[]): ProductStoreGroupBucket[] {
  const groups = new Map<string, ProductStoreGroupBucket>()
  for (const store of stores) {
    const key = store.groupCode || store.groupName || 'unaffiliated'
    const label = store.groupName || store.groupCode || ''
    const bucket = groups.get(key)
    if (bucket) bucket.stores.push(store)
    else groups.set(key, { key, label, stores: [store] })
  }
  return [...groups.values()]
}

/**
 * 集团概览（弹窗表格与已选商品卡片共用同一判定口径，避免两处标准漂移）。
 * 无归属集团的门店不计入判定，否则会把「门店主数据缺集团」误报成「跨集团」。
 */
export function summarizeStoreGroups(stores: ProductStoreSummaryItem[]): ProductStoreGroups {
  const groups = bucketByGroup(stores)
  const attributed = groups.filter(group => group.key !== 'unaffiliated')
  return { groups, crossGroup: attributed.length > 1, groupLabels: attributed.map(group => group.label) }
}
