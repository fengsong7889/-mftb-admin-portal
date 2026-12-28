/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 推广金流水展示分类（纯逻辑，与组件解耦）
 *
 * 单独成文件：避免组件文件混导出函数破坏 Fast Refresh（与 starPurchaseRules.ts 同因），
 * 并便於獨立單測驗證收起態主標題 / 小標籤 / 時間文案與展開態字段清單的契約。
 * 僅決定展示映射，不改交易分類、金額、權限或接口過濾條件；缺失字段統一佔位，不從備註猜造。
 */
import type { FinDetail } from '@/api/finance'

/** 交易类型展示（后端取值：充值 / 扣款 / 消費 / 退款 / 轉入 / 轉出） */
function tradeTypeLabel(type: string): string {
  return type || '交易'
}

/** 缺失的展示字段统一占位，不编造交易或门店信息。 */
export function detailText(value: string | undefined): string {
  const text = value?.trim()
  return text && text !== '-' && text !== '--' ? text : '--'
}

/** 与后台扣款面板的消费类型一致；未知类别不因有门店就被误判为消费扣款。 */
export const CONSUME_DEDUCT_TYPES = new Set([
  'POS機維修', '巴士廣告', '百貨精選', '復蘇盤活', '基礎套餐',
  '機器檢測', '機器維修', '金牌套餐', '精選套餐', '免費入駐',
  '企業套餐', '升級套餐', '團購套餐', '小紅書廣告', '專業套餐',
  'POS机维修', '巴士广告', '百货精选', '复苏盘活', '基础套餐',
  '机器检测', '机器维修', '精选套餐', '免费入驻', '企业套餐',
  '升级套餐', '团购套餐', '小红书广告', '专业套餐',
])

/** 后台会提交当前语言的消费类型文案，复用既有译文识别历史记录，不改语言包。 */
export const CONSUME_DEDUCT_LABEL_KEYS = [
  'consumePosRepair', 'consumeBusAd', 'consumeDeptStore', 'consumeRevitalize', 'consumeBasicPlan',
  'consumeMachineInspect', 'consumeMachineRepair', 'consumeGoldPlan', 'consumeSelectPlan',
  'consumeFreeEntry', 'consumeEnterprisePlan', 'consumeUpgradePlan', 'consumeGroupPlan',
  'consumeXiaohongshuAd', 'consumeProPlan',
] as const

const DEDUCT_TYPES = {
  consume: '消費扣款',
  batch: '充值批次扣款',
  account: '賬戶扣款',
} as const

export interface FinDetailDisplayField {
  label: string
  value: string
}

export interface FinDetailDisplay {
  title: string | null
  tag: string
  timeLabel: string
  fields: FinDetailDisplayField[]
}

/** 推广金流水胶囊标签的语义色；未知类型按真实金额方向回落，不猜业务。 */
export type FinTradeTone = 'in' | 'consume' | 'deduct' | 'refund' | 'neutral'

export function getFinTradeTone(tradeType: string, amount: number): FinTradeTone {
  switch (tradeType) {
    case '充值':
    case '轉入':
      return 'in'
    case '退款':
      return 'refund'
    case '消費':
      return 'consume'
    case '扣款':
      return 'deduct'
    case '轉出':
      return 'neutral'
    default:
      return amount > 0 ? 'in' : amount < 0 ? 'deduct' : 'neutral'
  }
}

/** 仅决定展示字段，不改交易分类、金额、权限或接口过滤条件。 */
export function getFinDetailDisplay(row: FinDetail, consumeTypes: ReadonlySet<string>): FinDetailDisplay {
  const detailId: FinDetailDisplayField = { label: '明細ID', value: detailText(row.detailId) }
  const store: FinDetailDisplayField = { label: '門店名稱', value: detailText(row.storeName) }
  const changeType = detailText(row.changeType)
  const display: FinDetailDisplay = {
    title: changeType === '--' ? null : changeType,
    tag: tradeTypeLabel(row.tradeType),
    timeLabel: '交易時間',
    fields: [detailId],
  }

  switch (row.tradeType) {
    case '消費':
    case '退款':
      return {
        ...display,
        title: changeType,
        timeLabel: row.tradeType === '退款' ? '退款時間' : '交易時間',
        fields: [store, { label: '備註', value: detailText(row.remark) }, detailId],
      }
    case '充值':
      return { ...display, title: '推廣金充值', timeLabel: '充值時間' }
    case '轉入':
      return { ...display, title: null, timeLabel: '轉入時間' }
    case '轉出':
      return { ...display, title: null, timeLabel: '轉出時間' }
    case '扣款': {
      display.timeLabel = '扣款時間'
      if (changeType === DEDUCT_TYPES.batch) {
        return { ...display, fields: [{ label: '充值批次號', value: detailText(row.batchNo) }, detailId] }
      }
      if ([DEDUCT_TYPES.account, '帳戶扣款', '账户扣款'].includes(changeType)) {
        return { ...display, title: DEDUCT_TYPES.account }
      }
      // 后台消费扣款将实际消费类型写进 changeType，而非扣款方式名称。
      const explicitConsume = changeType === DEDUCT_TYPES.consume || changeType === '消费扣款'
      if (explicitConsume || consumeTypes.has(changeType)) {
        return {
          ...display,
          title: DEDUCT_TYPES.consume,
          fields: [store, { label: '消費類型', value: explicitConsume ? '--' : changeType }, detailId],
        }
      }
      // 欠款偿还、合并及未知变动类别保留原文，不强行归入三种扣款方式。
      return display
    }
    default:
      return display
  }
}
