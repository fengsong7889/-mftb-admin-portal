/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 共享广告卡片列表的停售呈现契约（广告销售 / 店鋪隨心推 两个消费方共用本组件）。
 * <p>
 * 钉住「判定与呈现同源」：停售角标、购买禁用、列表沉底必须来自同一个 isPurchasable 口径。
 * 曾经的缺陷就是消费方漏传 isPurchasable —— 角标与沉底一起静默失效，商家侧看到的仍是可购买。
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { AdPromotionCardList } from './AdPromotionCardList'
import type { useCardOrder } from '@/hooks/useCardOrder'
import type { RecommendTypeConfig } from './types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))

const CONFIGS: RecommendTypeConfig[] = [
  { type: AlgorithmType.INVINCIBLE_STAR, name: '無敵星星', icon: '⭐', enabled: true },
  { type: AlgorithmType.NEW_STORE_AD, name: '新店廣告', icon: '🆕', enabled: true },
  { type: AlgorithmType.TRAFFIC_AD, name: '投流廣告', icon: '🚀', enabled: true },
]

/** 顺序真源用透传实现：本用例只关心停售沉底这一层分区，不掺拖拽持久化 */
const cardOrder = {
  sortCards: (items: unknown[]) => [...items],
  getDragProps: () => ({}),
} as unknown as ReturnType<typeof useCardOrder>

function renderList(isPurchasable?: (config: RecommendTypeConfig) => boolean) {
  return render(
    <AdPromotionCardList
      configs={CONFIGS}
      cardOrder={cardOrder}
      selectedAlgorithmType={null}
      onCardClick={() => {}}
      onViewOrders={() => {}}
      onBuy={() => {}}
      isPurchasable={isPurchasable}
      orderReadonly
      t={key => key}
    />,
  )
}

const cardTitles = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.algo-card-title')).map(node => node.textContent)

describe('廣告卡片列表·停售呈現', () => {
  it('停售卡片沉到列表末尾，在售卡片保持真源顺序', () => {
    const { container } = renderList(config => config.type !== AlgorithmType.NEW_STORE_AD)

    expect(cardTitles(container)).toEqual(['無敵星星', '投流廣告', '新店廣告'])
  })

  it('停售卡片带角标并禁用购买入口，查看訂單仍可用', () => {
    const { container } = renderList(config => config.type !== AlgorithmType.NEW_STORE_AD)

    const cards = Array.from(container.querySelectorAll<HTMLElement>('.algo-card-wrapper'))
    expect(cards[cards.length - 1].classList.contains('ad-card-off')).toBe(true)
    expect(cards[cards.length - 1].querySelector('.ad-card-off-badge')).not.toBeNull()
    expect(cards.slice(0, cards.length - 1).every(card => card.querySelector('.ad-card-off-badge') === null)).toBe(true)

    // 按钮行按沉底后的 DOM 顺序出现，最后一张是停售卡片
    const buyButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('.ad-card-action-btn'))
      .filter(button => button.textContent === 'buyAd')
    expect(buyButtons.map(button => button.disabled)).toEqual([false, false, true])
    expect(container.querySelectorAll('.ad-card-action-btn').length).toBe(6)
  })

  it('未下发 isPurchasable 时视为全部可售：不改顺序也不出角标（銷售定價自身口径）', () => {
    const { container } = renderList()

    expect(cardTitles(container)).toEqual(['無敵星星', '新店廣告', '投流廣告'])
    expect(container.querySelector('.ad-card-off-badge')).toBeNull()
  })
})
