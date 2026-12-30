/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端界面交付 · 说明真源单测
 *
 * 钉住交付清单的结构不变式与「严格范围」约束：分组 / 渲染器 / 频道 / 状态合法，
 * 四个分组都已铺满，且不把登录 / 我的 / 外卖订单 / 团购核销 tab 本身当成待交付界面。
 * 同时覆盖 localStorage 覆写的 load / save / reset 往返。
 */
import { describe, expect, it, beforeEach } from 'vitest'
import {
  MERCHANT_DOC_GROUPS,
  MERCHANT_SCREEN_DOCS,
  STATE_LABEL,
  loadDocs,
  resetDocs,
  saveDocs,
  type MerchantDeliveryRenderer,
} from './merchantSpec'
import { resolvePreviewAlgos, resolvePreviewStore } from './merchantPreviewFixtures'
import { PURCHASABLE_TYPES } from './adCatalog'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { GROUP_BUY_CARD_TYPES } from '../_shared/ad-promotion/adPromotionConstants'
import type { MerchantPreviewState } from './merchantPreview'

const ALLOWED_RENDERERS: MerchantDeliveryRenderer[] = [
  'home', 'adCard', 'weightScore', 'balance', 'gift',
  'orders', 'orderDetail', 'orderRefund', 'promoPaths',
  'store', 'intro', 'buyFlow', 'purchaseSuccess',
]
const STATE_KEYS = new Set(Object.keys(STATE_LABEL))

describe('商家端界面交付清单', () => {
  it('四个交付分组均已铺满界面条目', () => {
    for (const group of MERCHANT_DOC_GROUPS) {
      expect(MERCHANT_SCREEN_DOCS.some((doc) => doc.group === group), `分组 ${group} 为空`).toBe(true)
    }
  })

  it('每条文档的分组 / 渲染器 / 频道 / 状态都合法且 key 唯一', () => {
    const keys = new Set<string>()
    for (const doc of MERCHANT_SCREEN_DOCS) {
      expect(MERCHANT_DOC_GROUPS).toContain(doc.group)
      expect(ALLOWED_RENDERERS).toContain(doc.renderer)
      expect([1, 2]).toContain(doc.preview.channel)
      if (doc.preview.state) expect(STATE_KEYS.has(doc.preview.state)).toBe(true)
      expect(doc.name.trim().length).toBeGreaterThan(0)
      expect(doc.path.trim().length).toBeGreaterThan(0)
      expect(doc.trigger.trim().length).toBeGreaterThan(0)
      expect(keys.has(doc.key), `重复 key: ${doc.key}`).toBe(false)
      keys.add(doc.key)
    }
  })

  it('严格范围：不把登录 / 我的 / 外卖订单 / 团购核销 tab 本身列为交付界面', () => {
    const forbidden = ['登錄', '登录', '我的', '外賣訂單', '外卖订单', '團購核銷', '堂食取號']
    for (const doc of MERCHANT_SCREEN_DOCS) {
      // 允许在「路径」里出现入口 tab 名（如 外賣管理 → 到家商戶通），但界面名称本身不得是被排除页
      for (const word of forbidden) {
        expect(doc.name.includes(word), `界面名称越界含「${word}」: ${doc.name}`).toBe(false)
      }
    }
  })

  it('购买动线覆盖全部可售类型、全部有效频道且没有文字占位态', () => {
    const docs = MERCHANT_SCREEN_DOCS.filter(doc => doc.group === '购买动线')
    expect(new Set(docs.map(doc => doc.preview.adType).filter(Boolean))).toEqual(new Set(PURCHASABLE_TYPES))
    const expectedFlows = [...PURCHASABLE_TYPES.map(type => `${type}:1`), ...GROUP_BUY_CARD_TYPES.map(type => `${type}:2`)]
    const actualFlows = new Set(docs.filter(doc => (doc.renderer === 'buyFlow' || doc.renderer === 'purchaseSuccess') && doc.preview.state === 'normal')
      .map(doc => `${doc.preview.adType}:${doc.preview.channel}`))
    expect(actualFlows).toEqual(new Set(expectedFlows))
    expect(docs.every(doc => ['store', 'intro', 'buyFlow', 'purchaseSuccess'].includes(doc.renderer))).toBe(true)
    expect(docs.some(doc => doc.key === 'intro.noImage')).toBe(false)
    expect(docs.some(doc => doc.key === 'intro.skipToBuy')).toBe(false)
    expect(docs.find(doc => doc.key === 'intro.normal')?.designNotes).toContain('直接跳過活動介紹頁')
  })

  it('每条购买动线都具有完整状态矩阵与独立成功图', () => {
    const docs = MERCHANT_SCREEN_DOCS.filter(doc => doc.group === '购买动线')
    const flows = new Set(docs.filter(doc => (doc.renderer === 'buyFlow' || doc.renderer === 'purchaseSuccess') && doc.preview.state === 'normal')
      .map(doc => `${doc.preview.adType}:${doc.preview.channel}`))
    const requiredStates = ['normal', 'loading', 'noStore', 'noPlans', 'noSlots', 'error', 'soldOut', 'notAllowed',
      'chooseSheet', 'switchSheet', 'confirmSheet', 'submitting', 'detailSheet', 'noExample', 'success']
    for (const flow of flows) {
      const [type, channel] = flow.split(':')
      const states = new Set(docs.filter(doc => doc.preview.adType === Number(type) && doc.preview.channel === Number(channel))
        .map(doc => doc.preview.state))
      for (const state of requiredStates) expect(states.has(state as MerchantPreviewState), `${flow} 缺少 ${state}`).toBe(true)
      if ([AlgorithmType.INVINCIBLE_STAR, AlgorithmType.HOT_REVIVE_AD].includes(Number(type) as AlgorithmType)) {
        expect(states.has('expired'), `${flow} 缺少锁定到期`).toBe(true)
      }
      if (Number(type) !== AlgorithmType.NEW_STORE_AD) expect(states.has('insufficientBalance'), `${flow} 缺少余额不足`).toBe(true)
      expect(docs.find(doc => doc.preview.adType === Number(type) && doc.preview.channel === Number(channel)
        && doc.preview.state === 'success')?.renderer).toBe('purchaseSuccess')
    }
    expect(docs.some(doc => doc.key.startsWith('store.'))).toBe(false)
  })

  it('首页、账户、推广记录的关键状态矩阵完整', () => {
    const home = MERCHANT_SCREEN_DOCS.filter(doc => doc.group === '首页')
    for (const channel of [1, 2]) {
      const states = new Set(home.filter(doc => doc.preview.channel === channel).map(doc => doc.preview.state))
      for (const state of ['normal', 'loading', 'empty', 'filteredEmpty', 'error', 'noBrand', 'hiddenBalance', 'metricsEmpty', 'metricsLoading', 'giftZero', 'filterSheet']) {
        expect(states.has(state as MerchantPreviewState), `首页 ${channel} 缺少 ${state}`).toBe(true)
      }
    }
    const account = MERCHANT_SCREEN_DOCS.filter(doc => doc.group === '账户与明细')
    for (const state of ['dateRangeSheet', 'filterError', 'detailsOpen', 'loadMoreFailed', 'partialError', 'summaryLoading']) {
      expect(account.some(doc => doc.preview.state === state), `账户明细缺少 ${state}`).toBe(true)
    }
    const records = MERCHANT_SCREEN_DOCS.filter(doc => doc.group === '推广记录')
    for (const state of ['emptyAll', 'emptyPending', 'emptyActive', 'emptyCompleted', 'emptyRefunded', 'promotionChart', 'promotionList', 'promotionPending', 'promotionEmpty', 'refundLoading', 'refundError', 'refundNotAllowed', 'refundSubmitting', 'refundNewStore', 'refundProduct']) {
      expect(records.some(doc => doc.preview.state === state), `推广记录缺少 ${state}`).toBe(true)
    }
  })

  it('loadDocs 默认回落、saveDocs 覆写、resetDocs 复位', () => {
    const group = MERCHANT_DOC_GROUPS[0]
    resetDocs(group)
    const defaults = loadDocs(group)
    expect(defaults.length).toBeGreaterThan(0)
    const edited = defaults.map((doc, index) => (index === 0 ? { ...doc, designNotes: '覆写后的设计关注' } : doc))
    saveDocs(group, edited)
    const reloaded = loadDocs(group)
    expect(reloaded[0].designNotes).toBe('覆写后的设计关注')
    resetDocs(group)
    expect(loadDocs(group)[0].designNotes).not.toBe('覆写后的设计关注')
  })
})

describe('商家端交付预览 fixture', () => {
  beforeEach(() => {
    resetDocs(MERCHANT_DOC_GROUPS[0])
  })

  it('按频道返回可售算法：到家多于到店', () => {
    expect(resolvePreviewAlgos(1).length).toBeGreaterThan(resolvePreviewAlgos(2).length)
  })

  it('门店样例区分正常 / 未配置品牌 / 仅 mFood', () => {
    expect(resolvePreviewStore('normal').brand).toContain('flashBee')
    expect(resolvePreviewStore('noBrand').brand).toBe('')
    expect(resolvePreviewStore('mfoodOnly').brand).toBe('mFood')
  })
})
