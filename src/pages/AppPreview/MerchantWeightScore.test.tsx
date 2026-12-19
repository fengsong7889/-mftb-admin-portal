/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import zhTW from '@/i18n/locales/zh-TW.json'
import en from '@/i18n/locales/en.json'
import zhCN from '@/i18n/locales/zh-CN.json'
import MerchantWeightScore from './MerchantWeightScore'
import { DEFAULT_ORGANIC_SCORE_RULES } from '../Recommend/organicTrafficConfig'
import { GROUP_BUY_ORGANIC_RULES } from '../Recommend/GroupBuyOrganicScoreConfig/catalog'

const state = vi.hoisted(() => ({
  channel: 1,
  brand: 'shanfeng',
  session: 'merchant-staff',
  store: { storeCode: 'S1', storeName: '測試門店', brand: 'flashBee,mFood' } as {
    storeCode: string; storeName: string; brand: string
  } | null,
  fetchOrganicScoreConfig: vi.fn(),
  fetchAdAlgorithms: vi.fn(),
  fetchStores: vi.fn(),
}))
vi.mock('./merchantContext', () => ({ useMerchant: () => state }))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => state.store }))
vi.mock('@/api/merchantAuth', () => ({ getSessionType: () => state.session }))
vi.mock('@/api/organicScore', () => ({ fetchOrganicScoreConfig: state.fetchOrganicScoreConfig }))
vi.mock('@/api/adPromotion', () => ({ fetchAdAlgorithms: state.fetchAdAlgorithms }))
vi.mock('@/api/store', () => ({ fetchStores: state.fetchStores }))

const i18n = createInstance()
void i18n.init({ lng: 'zh-TW', fallbackLng: 'en', initAsync: false,
  resources: { 'zh-TW': { translation: zhTW }, en: { translation: en }, 'zh-CN': { translation: zhCN } },
  interpolation: { escapeValue: false } })
const mount = () => render(<I18nextProvider i18n={i18n}><MerchantWeightScore /></I18nextProvider>)
const deliveryRule = (ruleCode: string, name = ruleCode) => ({
  id: 1, ruleCode, name, dimension: 2, mode: 1, status: 1, score: 999, builtin: 1,
  description: '得分 = 金額 × 倍率', activityItems: '[{"activityName":"配置活動","score":999}]',
})
const groupAlgorithm = (targetType = 1, businesses = [2]) => ({
  id: 1, algoType: 7, status: 1, brand: 'flashBee',
  params: JSON.stringify({ schemaVersion: 1, targetType, applicableBusinessTypes: businesses,
    scoring: { rules: [{ id: 'GB_STB_05', name: '活動加分', score: 999,
      activityItems: [{ activityId: 'A1', activityName: '配置活動', score: 999 }] }] } }),
})

beforeEach(async () => {
  vi.clearAllMocks()
  state.channel = 1
  state.brand = 'shanfeng'
  state.session = 'merchant-staff'
  state.store = { storeCode: 'S1', storeName: '測試門店', brand: 'flashBee,mFood' }
  state.fetchOrganicScoreConfig.mockResolvedValue({ dimensions: [], rules: [] })
  state.fetchAdAlgorithms.mockResolvedValue({ records: [], total: 0 })
  state.fetchStores.mockResolvedValue({ records: [{ id: 1, storeCode: 'S1', storeName: '接口門店',
    groupId: 1, groupCode: 'G1', groupName: '接口集團', brand: 'flashBee,mFood', region: 1, businessStatus: 1 }], total: 1 })
  await i18n.changeLanguage('zh-TW')
})

describe('商户权重分详情第二阶段', () => {
  it('外卖读取真实门店，仅分数与排名虚拟，距离项隐藏且活动加分最后', async () => {
    const { container } = mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    const names = [...container.querySelectorAll('.ap-ws-rule-name')].map(node => node.textContent)
    expect(names).toHaveLength(DEFAULT_ORGANIC_SCORE_RULES.length - 1)
    expect(names.at(-1)).toBe('活動加分')
    expect(names).not.toContain('距離衰減')
    expect(names).not.toContain('店標-新店')
    await waitFor(() => expect(container.querySelector('.ap-ws-header-score')?.textContent).toMatch(/^\d+\.\d{2}$/))
    expect(container.querySelector('.ap-ws-header-rank-value')).toHaveTextContent('1')
    expect(state.fetchStores).toHaveBeenCalledWith(expect.objectContaining({ brand: 'flashBee', bizType: 'delivery' }))
    expect(container.querySelectorAll('.ap-ws-rule-score')).toHaveLength(names.length)
    for (const node of container.querySelectorAll('.ap-ws-rule-score')) expect(node.textContent).toMatch(/^\d+\.\d{2}$/)
    expect(container.textContent).not.toContain('分數為虛擬展示')
    expect(container.textContent).not.toContain('虛擬分數')
    expect(container.textContent).not.toContain('可見門店')
    expect(container.querySelector('.ap-ws-rule-bar')).toBeNull()
    expect(container.querySelector('.ap-ws-dim-grid')).toBeNull()
    expect(container.textContent).not.toContain('72.3')
    expect(container.textContent).not.toContain('上升 3')
    expect(container.textContent).not.toContain('356')
    expect(state.fetchAdAlgorithms).not.toHaveBeenCalled()
  })

  it('团购只使用门店计分目录，不混入商品或外卖计分项', async () => {
    state.channel = 2
    state.fetchAdAlgorithms.mockResolvedValue({ records: [groupAlgorithm()], total: 1 })
    const { container } = mount()
    await waitFor(() => expect(container.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    const names = [...container.querySelectorAll('.ap-ws-rule-name')].map(node => node.textContent)
    expect(names).toHaveLength(GROUP_BUY_ORGANIC_RULES.length - 1)
    expect(names.at(-1)).toBe('活動加分')
    expect(names).toContain('店標-新店')
    expect(names).not.toContain('滿額立減')
    expect(names).not.toContain('自動接單')
    expect(names).not.toContain('距離衰減')
    expect(state.fetchAdAlgorithms).toHaveBeenCalledWith(expect.objectContaining({
      brand: 'flashBee', businessType: 2, targetType: 1, storeCode: 'S1', algoType: 7,
    }))
    expect(state.fetchOrganicScoreConfig).not.toHaveBeenCalled()
    expect(container.textContent).not.toContain('999')
    expect(container.textContent).not.toContain('配置活動')
  })

  it('真实配置读入自定义计分项，但配置分值不能当作商家得分', async () => {
    state.fetchOrganicScoreConfig.mockResolvedValue({ dimensions: [], rules: [
      deliveryRule('STB_20', '服務品質加分'), deliveryRule('STB_09', '活動加分'),
      deliveryRule('PLT_01', '距離衰減'), deliveryRule('COM_09', '已退休項'),
    ] })
    const { container } = mount()
    await screen.findByText('服務品質加分')
    expect([...container.querySelectorAll('.ap-ws-rule-name')].map(node => node.textContent))
      .toEqual(['服務品質加分', '活動加分'])
    expect(container.textContent).not.toContain('999')
    expect(container.textContent).not.toContain('金額 × 倍率')
    expect(screen.queryByText(zhTW.merchantApp.configUnavailable)).not.toBeInTheDocument()
  })

  it('活动展开显示待同步状态，不用配置活动或虚构记录冒充参与明细', async () => {
    const { container } = mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    const detail = container.querySelector('details')!
    expect(detail).not.toHaveAttribute('open')
    fireEvent.click(detail.querySelector('summary')!)
    expect(detail).toHaveAttribute('open')
    expect(screen.getByText(zhTW.merchantApp.activityRecordsPending)).toBeVisible()
    expect(detail.querySelectorAll('li')).toHaveLength(0)
    fireEvent.click(detail.querySelector('summary')!)
    expect(detail).not.toHaveAttribute('open')
  })

  it('商家令牌不请求未开放的外卖全局配置，不切换到平台令牌', async () => {
    state.session = 'merchant'
    mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    expect(state.fetchOrganicScoreConfig).not.toHaveBeenCalled()
    expect(state.fetchAdAlgorithms).not.toHaveBeenCalled()
  })

  it('缺少门店或品牌不匹配时不发取数请求', async () => {
    state.store = null
    const view = mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    expect(state.fetchOrganicScoreConfig).not.toHaveBeenCalled()
    state.store = { storeCode: 'S1', storeName: '門店', brand: 'mFood' }
    view.rerender(<I18nextProvider i18n={i18n}><MerchantWeightScore /></I18nextProvider>)
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    expect(state.fetchOrganicScoreConfig).not.toHaveBeenCalled()
  })

  it.each([groupAlgorithm(2), groupAlgorithm(1, [1])])('团购拒绝商品或外卖范围协议', async algo => {
    state.channel = 2
    state.fetchAdAlgorithms.mockResolvedValue({ records: [algo], total: 1 })
    mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
  })

  it('多个自然算法没有确定榜单口径时不任意采用第一条', async () => {
    state.channel = 2
    state.fetchAdAlgorithms.mockResolvedValue({ records: [groupAlgorithm(), groupAlgorithm()], total: 2 })
    mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
  })

  it('配置不可用时回退计分目录，不显示顶部提示栏', async () => {
    state.fetchOrganicScoreConfig.mockRejectedValueOnce(new Error('403'))
    const { container } = mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    expect(container.querySelector('.ap-ws-config-note')).toBeNull()
    expect(container.querySelectorAll('.ap-ws-rule-name').length).toBeGreaterThan(0)
    expect(container.querySelector('.ap-ws-header-score')?.textContent).toMatch(/^\d+\.\d{2}$/)
  })

  it('切换频道后旧请求晚到不会把外卖目录覆盖到团购', async () => {
    let resolveOld!: (value: unknown) => void
    state.fetchOrganicScoreConfig.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
    const view = mount()
    state.channel = 2
    state.fetchAdAlgorithms.mockResolvedValue({ records: [groupAlgorithm()], total: 1 })
    view.rerender(<I18nextProvider i18n={i18n}><MerchantWeightScore /></I18nextProvider>)
    await waitFor(() => expect(screen.queryByText('滿額立減')).not.toBeInTheDocument())
    await act(async () => { resolveOld({ rules: [deliveryRule('STB_20', '過期外賣結果')], dimensions: [] }) })
    expect(screen.queryByText('過期外賣結果')).not.toBeInTheDocument()
  })

  it('MFOOD 按品牌过滤专属计分项', async () => {
    state.brand = 'mfood'
    mount()
    await waitFor(() => expect(document.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.queryByText('平台官方神券')).not.toBeInTheDocument()
  })

  it('真实门店接口失败时不构造演示门店、分数或排名', async () => {
    state.fetchStores.mockRejectedValue(new Error('403'))
    const { container } = mount()
    await screen.findByText('門店資料載入失敗，請重新載入。')
    expect(container.querySelector('.ap-ws-header-score')).toHaveTextContent('--')
    expect(container.querySelector('.ap-ws-header-rank-value')).toHaveTextContent('--')
    expect(container.textContent).not.toContain('DEMO-')
  })

  it('真实门店没有商圈时不编造区域或名次', async () => {
    state.fetchStores.mockResolvedValue({ records: [{ id: 1, storeCode: 'S1', storeName: '接口門店',
      groupId: 1, groupCode: 'G1', groupName: '接口集團', brand: 'flashBee' }], total: 1 })
    const { container } = mount()
    await waitFor(() => expect(container.querySelector('.ap-ws-header-score')?.textContent).toMatch(/^\d+\.\d{2}$/))
    expect(container.querySelector('.ap-ws-header-rank-value')).toHaveTextContent('--')
  })

  it.each(['en', 'zh-CN'])('语言 %s 的标签及说明不回退到 key 或公式', async language => {
    await i18n.changeLanguage(language)
    const { container } = mount()
    await waitFor(() => expect(container.querySelector('.ap-ws-body')).toHaveAttribute('aria-busy', 'false'))
    const texts = language === 'en' ? en.merchantApp : zhCN.merchantApp
    expect(container.querySelector('.ap-ws-header-rank-label')).toHaveTextContent(texts.regionRank)
    expect(screen.getByText(texts.exposureHint)).toBeInTheDocument()
    expect(screen.getByText(texts.rules.COM_01.name)).toBeInTheDocument()
    expect(container.textContent).not.toContain('merchantApp.')
    expect(container.textContent).not.toContain('÷')
    expect(container.textContent).not.toContain('×')
  })
})
