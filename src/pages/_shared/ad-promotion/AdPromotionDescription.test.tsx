/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { act, fireEvent, render, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import zhTW from '@/i18n/locales/zh-TW.json'
import zhCN from '@/i18n/locales/zh-CN.json'
import en from '@/i18n/locales/en.json'
import AdPromotionDescription from './AdPromotionDescription'
import { AdPromotionCardList } from './AdPromotionCardList'
import { TIME_SLOT_AD_LABEL_KEY, type RecommendTypeConfig } from './types'
import type { useCardOrder } from '@/hooks/useCardOrder'
import AdMaterialModal from './components/AdMaterialModal'

vi.mock('./adDisplayAssets', () => ({ useAdDisplayImageUrl: (key?: string | null) => key ? `blob:${key}` : undefined }))

const CASES = [
  [AlgorithmType.INVINCIBLE_STAR, 'descInvincibleStar'],
  [AlgorithmType.HOT_REVIVE_AD, 'descHotRevive'],
  [AlgorithmType.NEW_STORE_AD, 'descNewStore'],
  [AlgorithmType.BRAND_MERCHANT, 'descBrandMerchant'],
  [AlgorithmType.EXCLUSIVE_MERCHANT, 'descExclusiveMerchant'],
  [AlgorithmType.GOLDEN_SIGNBOARD, 'descGoldenSignboard'],
  [AlgorithmType.TRAFFIC_AD, 'descTraffic'],
  [AlgorithmType.GUESS_YOU_LIKE, 'descGuessYouLike'],
  [AlgorithmType.ORGANIC_TRAFFIC, 'descOrganicTraffic'],
  [AlgorithmType.POPULAR_MERCHANT_KA, 'descPopularMerchant'],
  [AlgorithmType.TIME_SLOT_AD, 'descTimeSlotAd'],
] as const
const resources = {
  'zh-TW': { translation: zhTW, recommend: zhTW.recommend, adSales: zhTW.adSales },
  'zh-CN': { translation: zhCN, recommend: zhCN.recommend, adSales: zhCN.adSales },
  en: { translation: en, recommend: en.recommend, adSales: en.adSales },
}

describe('广告卡片共用双行文案', () => {
  it.each(CASES)('广告 %s 使用既有键 %s，真实切换三语仍保持两段完整文案', async (type, key) => {
    const i18n = createInstance()
    await i18n.use(initReactI18next).init({ lng: 'zh-TW', resources, fallbackLng: 'en', interpolation: { escapeValue: false } })
    const { container } = render(<I18nextProvider i18n={i18n}><AdPromotionDescription type={type} /></I18nextProvider>)
    for (const language of ['zh-TW', 'zh-CN', 'en'] as const) {
      await act(async () => { await i18n.changeLanguage(language) })
      const expected = resources[language].translation.algorithm[key]
      expect(expected.split('\n')).toHaveLength(2)
      expect(expected.split('\n').every(line => line.trim().length > 0)).toBe(true)
      expect(container.querySelector('.algo-card-desc')?.textContent).toBe(expected)
      expect(expected).not.toContain('algorithm.')
    }
  })

  it('没有恢复已撤回的夸张承诺或遗漏下午茶的四时段文案', () => {
    expect(zhCN.algorithm.descInvincibleStar).toBe('跨商圈抢占黄金展位\n门店商品强势曝光')
    expect(zhCN.algorithm.descTimeSlotAd).toBe('覆盖五个餐饮时段\n按时段触达用餐客群')
    const copy = CASES.map(([, key]) => zhCN.algorithm[key]).join('\n')
    expect(copy).not.toMatch(/无视区域|品质认证|免费高曝光|拉满|老客流/)
  })
})

describe('广告销售卡片展示名', () => {
  it('时段推荐使用专用短名称键并随语言切换', async () => {
    const i18n = createInstance()
    await i18n.use(initReactI18next).init({ lng: 'zh-TW', resources, fallbackLng: 'en', interpolation: { escapeValue: false } })
    const config: RecommendTypeConfig = {
      type: AlgorithmType.TIME_SLOT_AD,
      name: '時段推薦',
      labelKey: TIME_SLOT_AD_LABEL_KEY,
      icon: '',
      enabled: true,
    }
    const cardOrder = {
      sortCards: (items: unknown[]) => items,
      getDragProps: () => ({}),
    } as unknown as ReturnType<typeof useCardOrder>
    const renderCard = () => (
      <I18nextProvider i18n={i18n}>
        <AdPromotionCardList
          configs={[config]}
          cardOrder={cardOrder}
          selectedAlgorithmType={null}
          onCardClick={() => {}}
          onViewOrders={() => {}}
          onBuy={() => {}}
          t={(key) => i18n.t(key)}
        />
      </I18nextProvider>
    )
    const { getByRole, rerender } = render(renderCard())
    for (const language of ['zh-TW', 'zh-CN', 'en'] as const) {
      await act(async () => { await i18n.changeLanguage(language) })
      rerender(renderCard())
      expect(getByRole('heading', { name: resources[language].translation.recommend.timeSlotAdName })).toBeInTheDocument()
    }
  })
})

describe('广告介绍入口与图片弹窗', () => {
  const config: RecommendTypeConfig = { type: AlgorithmType.TRAFFIC_AD, name: '投流廣告', icon: '', enabled: true }
  const cardOrder = { sortCards: (items: unknown[]) => items, getDragProps: () => ({}) } as unknown as ReturnType<typeof useCardOrder>
  const createLocale = async () => {
    const i18n = createInstance()
    await i18n.use(initReactI18next).init({ lng: 'zh-TW', resources, fallbackLng: 'en', interpolation: { escapeValue: false } })
    return i18n
  }

  it('介绍入口跟在广告名后并使用动作按钮类，点击不进入购买，弹窗不重复素材标题', async () => {
    const i18n = await createLocale()
    const onCardClick = vi.fn()
    const onBuy = vi.fn()
    const { container, getByRole, queryByText } = render(<I18nextProvider i18n={i18n}>
      <AdPromotionCardList configs={[config]} cardOrder={cardOrder} selectedAlgorithmType={null}
        onCardClick={onCardClick} onBuy={onBuy} onViewOrders={vi.fn()} orderReadonly
        displayConfigs={[{ algoType: config.type, channel: 1, salesEnabled: true, introImg: 'intro' }]}
        t={(key, opts) => i18n.t(key, { ns: 'adSales', ...opts })} />
    </I18nextProvider>)
    const intro = getByRole('button', { name: zhTW.recommend.adDisplay.viewIntro })
    expect(intro).toHaveClass('ad-card-action-btn')
    expect(container.querySelector('.algo-card-title')).toContainElement(intro)
    expect(container.querySelector('.ad-sales-card-footer')).not.toContainElement(intro)
    fireEvent.click(intro)
    expect(onCardClick).not.toHaveBeenCalled()
    expect(onBuy).not.toHaveBeenCalled()
    expect(getByRole('dialog', { name: zhTW.recommend.adDisplay.introImgLabel })).toBeInTheDocument()
    expect(queryByText(zhTW.recommend.adDisplay.materialTitle)).not.toBeInTheDocument()
    const image = getByRole('img', { name: zhTW.recommend.adDisplay.introImgLabel })
    Object.defineProperties(image, { naturalWidth: { value: 600 }, naturalHeight: { value: 1200 } })
    fireEvent.load(image)
    expect(document.querySelector('.ad-material-viewer')).toHaveStyle({ width: '360px' })
  })

  it('未配置介绍时不留占位，查看订单和购买各自触发回调且不冒泡', async () => {
    const i18n = await createLocale()
    const onCardClick = vi.fn(), onBuy = vi.fn(), onViewOrders = vi.fn()
    const { container } = render(<I18nextProvider i18n={i18n}>
      <AdPromotionCardList configs={[config]} cardOrder={cardOrder} selectedAlgorithmType={null}
        onCardClick={onCardClick} onBuy={onBuy} onViewOrders={onViewOrders} orderReadonly
        t={(key, opts) => i18n.t(key, { ns: 'adSales', ...opts })} />
    </I18nextProvider>)
    expect(container.querySelector('.ad-sales-card-intro')).toBeNull()
    fireEvent.click(within(container).getByRole('button', { name: new RegExp(`${zhTW.adSales.viewOrders}$`) }))
    fireEvent.click(within(container).getByRole('button', { name: new RegExp(`${zhTW.adSales.buyAd}$`) }))
    expect(onViewOrders).toHaveBeenCalledOnce()
    expect(onBuy).toHaveBeenCalledOnce()
    expect(onCardClick).not.toHaveBeenCalled()
    fireEvent.click(container.querySelector('.algo-card-title')!)
    expect(onCardClick).toHaveBeenCalledWith(config)
  })

  it('新店只有示例图时不留介绍空位，有两张图时切换标题与图地址', async () => {
    const i18n = await createLocale()
    const onClose = vi.fn()
    const { getByRole, queryByText, rerender } = render(<I18nextProvider i18n={i18n}>
      <AdMaterialModal config={{ algoType: AlgorithmType.NEW_STORE_AD, channel: 1, salesEnabled: true, exampleImg: 'example' }} onClose={onClose} />
    </I18nextProvider>)
    expect(getByRole('dialog', { name: zhTW.recommend.adDisplay.exampleImgLabel })).toBeInTheDocument()
    expect(queryByText(zhTW.recommend.adDisplay.introImgLabel)).not.toBeInTheDocument()
    rerender(<I18nextProvider i18n={i18n}>
      <AdMaterialModal config={{ algoType: AlgorithmType.NEW_STORE_AD, channel: 1, salesEnabled: true, introImg: 'intro', exampleImg: 'example' }} onClose={onClose} />
    </I18nextProvider>)
    expect(getByRole('dialog', { name: zhTW.recommend.adDisplay.introImgLabel })).toBeInTheDocument()
    fireEvent.click(getByRole('radio', { name: zhTW.recommend.adDisplay.exampleImgLabel }))
    expect(getByRole('dialog', { name: zhTW.recommend.adDisplay.exampleImgLabel })).toBeInTheDocument()
    expect(getByRole('img', { name: zhTW.recommend.adDisplay.exampleImgLabel })).toHaveAttribute('src', 'blob:example')
  })
})
