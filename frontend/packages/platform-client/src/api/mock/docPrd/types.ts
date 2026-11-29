/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库（广告 PRD）数据契约。
 *
 * <p>第一阶段：后端 /doc/v3/prd-library 接口尚未落地，API 层在后端不可用/接口 404 时
 * 降级到本目录的种子数据 + 本机持久化（localStorage），界面全链路可操作；
 * 第二阶段接口就绪后同一套函数签名直接切真实后端，页面零改写。
 */

/** 变更类型：初始生成 / 手动编辑 / 规则同步 / 版本回滚（回滚也生成新版本，不抹历史） */
export type PrdChangeType = 'init' | 'manual' | 'sync' | 'rollback'

/** 版本快照：每次保存（手动/同步/回滚）追加一条，只增不删 */
export interface PrdVersion {
  version: string
  changeType: PrdChangeType
  summary: string
  changedBy: string
  changedAt: string
  /** 该版全文快照（HTML）。真实后端列表/详情不下发（大字段），查看历史时按版本单独取 */
  content?: string
}

/** 一份广告 PRD 文档（一广告一文档，adType 唯一） */
export interface AdPrdDoc {
  id: number
  /** 与 @mftb/contracts AlgorithmType 同值 */
  adType: number
  adName: string
  title: string
  /** 文档编号 PRD-AD-xxx */
  docNo: string
  /** 业务频道：外卖到家 / 团购到店 / 超市 */
  bizChannels: string[]
  /** 可购买广告 vs 自然推荐算法 */
  purchasable: boolean
  currentVersion: string
  /** 0=已同步 1=规则有变更待同步 */
  syncStatus: 0 | 1
  /** 待同步时的规则变化摘要 */
  syncHint?: string
  /** 1=生效 0=归档 */
  status: 0 | 1
  /** 正文 HTML（章节 + 截图 + 字段表）；列表接口不下发（undefined） */
  content: string
  /** 并发版本号：保存时原样回传，后端拒绝覆盖他人刚写入的内容 */
  rowVersion: number
  author: string
  createdAt: string
  updatedBy: string
  updatedAt: string
  versions: PrdVersion[]
}

export interface AdPrdQuery {
  title?: string
  adType?: number
  syncStatus?: number
  status?: number
  updatedFrom?: string
  updatedTo?: string
  page?: number
  size?: number
}

export interface AdPrdPage {
  records: AdPrdDoc[]
  total: number
  page: number
  size: number
}

/** 规则变更检测结果（按广告列出变化项） */
export interface PrdRuleChange {
  adType: number
  adName: string
  changes: string[]
}

export const CHANGE_TYPE_LABEL: Record<PrdChangeType, string> = {
  init: '初始生成',
  manual: '手動編輯',
  sync: '規則同步',
  rollback: '版本回滾',
}

/** 版本号递增：v1.0 → v1.1（每次保存进一位，回滚同样生成新版本） */
export function nextVersion(current: string): string {
  const m = /^v(\d+)\.(\d+)$/.exec(current)
  if (!m) return 'v1.0'
  return `v${m[1]}.${Number(m[2]) + 1}`
}