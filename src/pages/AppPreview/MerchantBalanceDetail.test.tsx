/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * getFinDetailDisplay 纯函数单测：钉死推广金流水收起态（主标题 / 小标签 / 时间文案）
 * 与展开态字段清单的分类契约，重点防「欠款償還」等集团级扣款被误判为消费扣款。
 * 仅测展示映射，不触达接口、权限与取数逻辑。
 */
import { describe, expect, it } from 'vitest'
import type { FinDetail } from '@/api/finance'
import { getFinDetailDisplay, getFinTradeTone } from './finDetailDisplay'

/** 已知消费类型（后台把实际消费类型写进 changeType，而非「消費扣款」字面量） */
const CONSUME_TYPES = new Set(['基礎套餐', '復蘇盤活', '無敵星星'])

/** 构造一条明细：默认带门店/备注/批次/流程号，便于断言「明细ID 只取 detailId」 */
function row(overrides: Partial<FinDetail>): FinDetail {
  return {
    id: 1,
    detailId: 'MX202612240001',
    groupId: 'G1',
    groupName: '測試集團',
    brand: 'flashBee',
    storeId: '--',
    storeName: '--',
    channel: '外賣',
    tradeType: '消費',
    changeType: '無敵星星',
    tradeTime: '2026-12-24 10:00:00',
    virtualChange: -100,
    actualChange: null,
    batchNo: 'PC202612240001',
    flowNo: 'DD202612240001',
    bd: '--',
    remark: '測試備註',
    ...overrides,
  }
}

const labels = (fields: { label: string }[]) => fields.map(f => f.label)
const field = (display: ReturnType<typeof getFinDetailDisplay>, label: string) =>
  display.fields.find(f => f.label === label)

describe('getFinTradeTone 推广金胶囊标签语义色', () => {
  it.each([
    ['充值', 'in'],
    ['轉入', 'in'],
    ['退款', 'refund'],
    ['消費', 'consume'],
    ['扣款', 'deduct'],
    ['轉出', 'neutral'],
  ] as const)('%s → %s', (tradeType, tone) => {
    expect(getFinTradeTone(tradeType, tradeType === '充值' || tradeType === '轉入' || tradeType === '退款' ? 1 : -1)).toBe(tone)
  })

  it('未知类型按真实金额方向回落', () => {
    expect(getFinTradeTone('未來類型', 1)).toBe('in')
    expect(getFinTradeTone('未來類型', -1)).toBe('deduct')
    expect(getFinTradeTone('未來類型', 0)).toBe('neutral')
  })
})

describe('getFinDetailDisplay 推广金流水分类展示', () => {
  it('消费：主标题=广告名称，标签消費，交易时间，展开门店/备注/明细ID', () => {
    const d = getFinDetailDisplay(row({ tradeType: '消費', changeType: '無敵星星', storeName: '澳門總店' }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '無敵星星', tag: '消費', timeLabel: '交易時間' })
    expect(labels(d.fields)).toEqual(['門店名稱', '備註', '明細ID'])
    expect(field(d, '門店名稱')?.value).toBe('澳門總店')
    expect(field(d, '備註')?.value).toBe('測試備註')
  })

  it('退款：主标题=退的广告名，标签退款，退款时间，展开门店/备注/明细ID', () => {
    const d = getFinDetailDisplay(row({ tradeType: '退款', changeType: '盤活復蘇', virtualChange: 100 }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '盤活復蘇', tag: '退款', timeLabel: '退款時間' })
    expect(labels(d.fields)).toEqual(['門店名稱', '備註', '明細ID'])
  })

  it('充值：主标题=推廣金充值，标签充值，充值时间，仅明细ID', () => {
    const d = getFinDetailDisplay(row({ tradeType: '充值', changeType: '充值', virtualChange: 5000 }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '推廣金充值', tag: '充值', timeLabel: '充值時間' })
    expect(labels(d.fields)).toEqual(['明細ID'])
  })

  it.each([['轉入', '轉入時間'], ['轉出', '轉出時間']] as const)('%s：无主标题，标签%s，仅明细ID', (tradeType, timeLabel) => {
    const d = getFinDetailDisplay(row({ tradeType, changeType: tradeType === '轉入' ? '轉賬轉入' : '轉賬轉出' }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: null, tag: tradeType, timeLabel })
    expect(labels(d.fields)).toEqual(['明細ID'])
  })

  it('扣款-消费扣款（changeType 为实际消费类型）：主标题=消費扣款，展开门店/消费类型/明细ID', () => {
    const d = getFinDetailDisplay(row({ tradeType: '扣款', changeType: '基礎套餐', storeName: '天河店' }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '消費扣款', tag: '扣款', timeLabel: '扣款時間' })
    expect(labels(d.fields)).toEqual(['門店名稱', '消費類型', '明細ID'])
    expect(field(d, '消費類型')?.value).toBe('基礎套餐')
  })

  it('扣款-消费扣款（历史字面量 changeType=消費扣款）：消费类型回落 --，不用备注猜测', () => {
    const d = getFinDetailDisplay(row({ tradeType: '扣款', changeType: '消費扣款', storeName: '天河店' }), CONSUME_TYPES)
    expect(d.title).toBe('消費扣款')
    expect(field(d, '消費類型')?.value).toBe('--')
  })

  it('扣款-充值批次扣款：展开充值批次号/明细ID，批次号取 batchNo', () => {
    const d = getFinDetailDisplay(row({ tradeType: '扣款', changeType: '充值批次扣款', batchNo: 'PC202601010009' }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '充值批次扣款', tag: '扣款', timeLabel: '扣款時間' })
    expect(labels(d.fields)).toEqual(['充值批次號', '明細ID'])
    expect(field(d, '充值批次號')?.value).toBe('PC202601010009')
  })

  it('扣款-账户扣款：仅明细ID', () => {
    const d = getFinDetailDisplay(row({ tradeType: '扣款', changeType: '賬戶扣款' }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '賬戶扣款', tag: '扣款', timeLabel: '扣款時間' })
    expect(labels(d.fields)).toEqual(['明細ID'])
  })

  it('扣款-欠款偿还（带门店）：不得误判为消费扣款，保留原文且仅明细ID', () => {
    const d = getFinDetailDisplay(row({ tradeType: '扣款', changeType: '欠款償還', storeName: '肯德基澳門店' }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '欠款償還', tag: '扣款', timeLabel: '扣款時間' })
    expect(labels(d.fields)).toEqual(['明細ID'])
  })

  it('扣款-未知变动类别（不在白名单）：保留原文，不强行归入三种扣款方式', () => {
    const d = getFinDetailDisplay(row({ tradeType: '扣款', changeType: '未來新增扣款' }), CONSUME_TYPES)
    expect(d).toMatchObject({ title: '未來新增扣款', tag: '扣款' })
    expect(labels(d.fields)).toEqual(['明細ID'])
  })

  it('明细ID 恒取 detailId，绝不用 flowNo / batchNo / id 冒充', () => {
    const d = getFinDetailDisplay(row({ tradeType: '扣款', changeType: '賬戶扣款', detailId: 'MX9999', flowNo: 'FLOW', batchNo: 'BATCH' }), CONSUME_TYPES)
    expect(field(d, '明細ID')?.value).toBe('MX9999')
  })

  it('缺失字段统一显示 --，不编造门店或备注', () => {
    const d = getFinDetailDisplay(row({ tradeType: '消費', changeType: '無敵星星', storeName: '--', remark: '' }), CONSUME_TYPES)
    expect(field(d, '門店名稱')?.value).toBe('--')
    expect(field(d, '備註')?.value).toBe('--')
  })
})
