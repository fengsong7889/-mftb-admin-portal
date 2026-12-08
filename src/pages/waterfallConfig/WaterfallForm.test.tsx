import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import PromotionSlotConfigAdd from '../PromotionSlotConfigAdd'
import PromotionSlotConfigSlots from '../PromotionSlotConfigSlots'
import { emptyDraft, listLocalStrategies, upsertLocalStrategy } from './waterfallExtStore'
import { readDraft, writeDraft } from './waterfallDraft'
import { fetchAdAlgorithms, createWaterfall } from '@/api/adPromotion'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { GROUP_BUY_CHANNEL, SUPERMARKET_CHANNEL } from '@mftb/contracts/waterfallTypes'
import zh from '@/i18n/locales/zh-TW.json'

vi.mock('@/api/adPromotion', () => ({
  fetchAdAlgorithms: vi.fn().mockResolvedValue({ records: [] }),
  fetchWaterfallDetail: vi.fn(), createWaterfall: vi.fn(), updateWaterfall: vi.fn(),
  fetchWaterfallRecommendation: vi.fn().mockResolvedValue({ configured: false, waterfallId: 0, sceneCode: 1, enabled: 0, candidateScope: 1, version: 0, trafficAlgorithmIds: [] }),
  fetchAdAlgorithmRevisions: vi.fn().mockResolvedValue([]),
  updateWaterfallRecommendation: vi.fn(), publishAdAlgorithmRevision: vi.fn(),
}))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { username: 'waterfall-test' }, hasPermission: () => true, hasMenuPermission: () => true }) }))
vi.mock('@/components/DetailPageHeader', () => ({ default: () => <h2>瀑布流詳情</h2> }))
vi.mock('./WaterfallPreview', () => ({ default: () => <div>預覽</div> }))

const i18n = createInstance()

beforeAll(async () => {
  configure({ asyncUtilTimeout: 5000, defaultHidden: true })
  const getComputedStyle = window.getComputedStyle
  vi.spyOn(window, 'getComputedStyle').mockImplementation(element => getComputedStyle(element))
  await i18n.init({ lng: 'zh-TW', resources: { 'zh-TW': { promotionSlotConfig: zh.promotionSlotConfig, common: zh.common, recommend: zh.recommend } }, interpolation: { escapeValue: false } })
})
beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  vi.mocked(fetchAdAlgorithms).mockReset().mockResolvedValue({ records: [], total: 0 })
  // 团购保存已服务端化：新建返回正式 ID，否则成功分支拿不到记录主键
  vi.mocked(createWaterfall).mockReset().mockResolvedValue({ id: 88 } as Awaited<ReturnType<typeof createWaterfall>>)
})
afterAll(() => { vi.restoreAllMocks(); configure({ asyncUtilTimeout: 1000, defaultHidden: false }) })

function TestNavigation() {
  const navigate = useNavigate()
  return <button onClick={() => navigate('/promotion-slot-config-add?biz=groupBuy')}>切換到團購</button>
}

function renderForm(entry = '/promotion-slot-config-add?biz=groupBuy') {
  return render(<I18nextProvider i18n={i18n}><MemoryRouter initialEntries={[entry]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <TestNavigation />
    <Routes>
      <Route path="/promotion-slot-config-add" element={<PromotionSlotConfigAdd />} />
      <Route path="/promotion-slot-config-slots" element={<PromotionSlotConfigSlots />} />
      <Route path="/promotion-slot-config" element={<div>已回到列表</div>} />
    </Routes>
  </MemoryRouter></I18nextProvider>)
}

async function selectOption(input: HTMLElement, option: string) {
  fireEvent.mouseDown(input.closest('.ant-select')!.querySelector('.ant-select-selector')!)
  const element = await waitFor(() => {
    const match = Array.from(document.querySelectorAll<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content')).find(item => item.textContent?.includes(option))
    expect(match).toBeDefined()
    return match!
  })
  await act(async () => { fireEvent.click(element) })
}

function customDraft(contentType: 'store' | 'product' = 'store') {
  const draft = { ...emptyDraft('groupBuy', 'flashBee'), key: 'new_groupBuy_test', strategyName: '验证自定义', displayCategoryMode: 'custom' as const, contentType, sortMode: 'distance' as const }
  writeDraft(draft)
  return draft
}

const contentChannels = [
  { label: '团购到店', businessType: 'groupBuy', bizChannel: 'food', channel: GROUP_BUY_CHANNEL },
  { label: '超市百货', businessType: 'delivery', bizChannel: 'supermarket', channel: SUPERMARKET_CHANNEL },
] as const

describe('瀑布流布局及算法字段显示', () => {
  it('内容型频道撤掉交互式推荐算法绑定，本地草稿也不污染正式草稿', async () => {
    const draft = { ...emptyDraft('groupBuy', 'flashBee'), key: 'new_groupBuy_similar', strategyName: '相似推薦布局', displayCategoryMode: 'category' as const }
    writeDraft(draft)
    await act(async () => { renderForm('/promotion-slot-config-add?biz=groupBuy&draftKey=new_groupBuy_similar') })
    // 2026-11-28 用户口径：团购/超市这类内容型频道的绑定区整体撤掉，自然兜底与广告坑位改在模块内配置
    expect(screen.queryByRole('combobox', { name: '交互式推薦算法' })).not.toBeInTheDocument()
    expect(screen.queryByText('請先保存為正式瀑布流記錄，再配置場景綁定。')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存綁定' })).not.toBeInTheDocument()
    expect(readDraft(draft.key)).not.toHaveProperty('recommendation')
    expect(readDraft(draft.key)?.algoSlots).toEqual([])
  })

  it('美食外卖仍保留交互式推荐算法绑定，位置在行为设置栅格内', async () => {
    await act(async () => { renderForm('/promotion-slot-config-add?biz=delivery') })
    const selector = screen.getByRole('combobox', { name: '交互式推薦算法' })
    const behavior = screen.getByRole('switch', { name: zh.promotionSlotConfig.filterDislike }).parentElement!.parentElement!
    expect(behavior).toContainElement(selector)
    expect(screen.queryByText('詳情返回相似推薦')).not.toBeInTheDocument()
    expect(screen.getByText('請先保存為正式瀑布流記錄，再配置場景綁定。')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存綁定' })).not.toBeInTheDocument()
  })
  it('仅美食外卖显示展示布局，切换频道隐藏控件但保留布局值', async () => {
    await act(async () => { renderForm('/promotion-slot-config-add?biz=delivery') })
    const layout = screen.getByLabelText('展示佈局')
    expect(screen.getAllByText('展示佈局')).toHaveLength(1)
    fireEvent.click(within(layout).getByRole('radio', { name: zh.promotionSlotConfig.layoutDouble }))
    const channelInput = screen.getByText('美食外賣').closest('.ant-select')!.querySelector('input')!
    await selectOption(channelInput, '超市百貨')
    expect(screen.queryByText('展示佈局')).not.toBeInTheDocument()
    expect(document.querySelector('input[name="waterfall-layout"]')).not.toBeInTheDocument()
    await selectOption(channelInput, '美食外賣')
    expect(within(screen.getByLabelText('展示佈局')).getByRole('radio', { name: zh.promotionSlotConfig.layoutDouble })).toBeChecked()
  }, 60000)

  it.each(contentChannels)('$label 的编辑和详情隐藏布局且不修改已存配置', async ({ businessType, bizChannel }) => {
    const draft = {
      ...emptyDraft(businessType, 'flashBee'), source: 'local' as const, key: 'local_layout-test', localId: 'layout-test',
      strategyName: '布局回归配置', bizChannel, layoutColumns: 2 as const,
    }
    expect(upsertLocalStrategy(draft)).toBe(true)
    for (const mode of ['', '&mode=detail']) {
      const view = renderForm(`/promotion-slot-config-add?localId=layout-test${mode}`)
      await screen.findByDisplayValue('布局回归配置')
      expect(screen.queryByText('展示佈局')).not.toBeInTheDocument()
      expect(document.querySelector('input[name="waterfall-layout"]')).not.toBeInTheDocument()
      expect(listLocalStrategies()[0].layoutColumns).toBe(2)
      view.unmount()
    }
  }, 60000)

  it.each(contentChannels)('$label 算法提供显示三字段，选择算法联动并支持往返编辑', async ({ businessType, bizChannel, channel }) => {
    const algorithms = [
      { algoCode: 'TEST_STAR', algoName: '测试星星算法', algoType: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee', channel },
      { algoCode: 'TEST_REVIVE', algoName: '测试复苏算法', algoType: AlgorithmType.HOT_REVIVE_AD, brand: 'flashBee', channel },
    ]
    vi.mocked(fetchAdAlgorithms).mockResolvedValue({
      records: [
        ...algorithms,
        { ...algorithms[0], algoCode: 'OTHER_BRAND', algoName: '其他品牌算法', brand: 'mFood' },
        // 頻道不再是算法的歸屬字段：同品牌但頻道殘值不同的算法仍應可被本瀑布流引用
        { ...algorithms[0], algoCode: 'OTHER_CHANNEL', algoName: '其他频道算法', channel: channel === GROUP_BUY_CHANNEL ? SUPERMARKET_CHANNEL : GROUP_BUY_CHANNEL },
      ],
      total: 4,
    })
    const draft = {
      ...emptyDraft(businessType, 'flashBee'), key: `new_${businessType}_algorithm-test`,
      strategyName: '算法字段回归', bizChannel, layoutColumns: 2 as const,
    }
    writeDraft(draft)
    await act(async () => { renderForm(`/promotion-slot-config-add?biz=${businessType}&draftKey=${draft.key}`) })
    await screen.findByDisplayValue('算法字段回归')
    expect(screen.getByLabelText('展示類目').closest('.ant-select')).toHaveTextContent('算法提供')
    expect(screen.queryByText('展示佈局')).not.toBeInTheDocument()

    for (const algo of algorithms) {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /新增\/編輯/ })) })
      const selector = await screen.findByRole('combobox', { name: '算法名稱' })
      const typeInput = screen.getByRole('textbox', { name: '算法類型' })
      expect(typeInput).toBeDisabled()
      expect(typeInput).toHaveValue('')
      expect(screen.getByText('所屬品牌')).toBeInTheDocument()
      expect(screen.queryByRole('combobox', { name: '選擇門店' })).not.toBeInTheDocument()
      // 候選只按品牌收窄：其他品牌不可選，同品牌跨頻道可選（頻道由本瀑布流归类）
      await act(async () => { fireEvent.mouseDown(selector.closest('.ant-select')!.querySelector('.ant-select-selector')!) })
      expect(await screen.findByText('其他频道算法')).toBeInTheDocument()
      expect(screen.queryByText('其他品牌算法')).toBeNull()
      await selectOption(selector, algo.algoName)
      expect(typeInput).toHaveValue(algo.algoType === AlgorithmType.INVINCIBLE_STAR ? zh.recommend.algoInvincibleStar : zh.recommend.algoHotReviveAd)
      expect(screen.getByText('閃蜂')).toBeInTheDocument()
      expect(fetchAdAlgorithms).toHaveBeenLastCalledWith(expect.objectContaining({ brand: 'flashBee' }))
      expect(vi.mocked(fetchAdAlgorithms).mock.calls.at(-1)?.[0]).not.toHaveProperty('channel')
      fireEvent.click(screen.getByRole('button', { name: /^1號位/ }))
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /應用並返回/ })) })
      await screen.findByDisplayValue('算法字段回归')
      expect(screen.getByRole('cell', { name: algo.algoName })).toBeInTheDocument()
      expect(readDraft(draft.key)).toMatchObject({
        layoutColumns: 2,
        algoSlots: [{ position: 1, algorithmId: algo.algoCode, algorithmName: algo.algoName, algorithmType: algo.algoType, brand: 'flashBee' }],
      })
      expect(screen.queryByText('展示佈局')).not.toBeInTheDocument()
    }
  }, 120000)
})

describe('团购瀑布流表单和路由往返', () => {
  it('同一路由由外卖切团购不会复用旧表单状态', async () => {
    renderForm('/promotion-slot-config-add?biz=delivery')
    fireEvent.click(screen.getByText('切換到團購'))
    await waitFor(() => expect(screen.getByRole('radio', { name: '門店' })).toBeChecked())
    expect(screen.getByText('展示維度')).toBeInTheDocument()
    expect(screen.queryByText('美食外賣')).not.toBeInTheDocument()
    await selectOption(document.querySelector('#app')!, '閃蜂')
    await waitFor(() => expect(document.querySelector('#app')!.closest('.ant-select')).toHaveTextContent('閃蜂'))
    await selectOption(screen.getByLabelText('展示類目'), '自定義')
    // 整体排序模块已下线，不再渲染排序选项
    expect(screen.queryByText('整體排序')).not.toBeInTheDocument()
    // 自定义模式只允许固定展示内容，不提供分类兜底
    expect(screen.getByText(zh.promotionSlotConfig.fixedDisplayContent)).toBeInTheDocument()
    expect(screen.queryByLabelText(zh.promotionSlotConfig.categoryFallback)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: '商品' }))
    expect(screen.getAllByText(zh.promotionSlotConfig.colProduct).length).toBeGreaterThan(0)
    expect(screen.queryByText(zh.promotionSlotConfig.colStore)).not.toBeInTheDocument()
  }, 60000)

  it('门店类目模式用展示分类过滤内容，保留展示位算法列表但不提供固定展示内容', async () => {
    const draft = { ...emptyDraft('groupBuy', 'flashBee'), key: 'new_groupBuy_category', strategyName: '驗證門店類目', displayCategoryMode: 'category' as const }
    writeDraft(draft)
    renderForm('/promotion-slot-config-add?biz=groupBuy&draftKey=new_groupBuy_category')
    await screen.findByDisplayValue('驗證門店類目')
    // 2026-11-28 用户口径：「分類兜底」更名「展示分類」，第一层只决定内容范围
    expect(screen.getByRole('combobox', { name: zh.promotionSlotConfig.displayCategoryFilter })).toBeInTheDocument()
    expect(screen.getAllByText(zh.promotionSlotConfig.requiredFallback).length).toBeGreaterThan(0)
    // 类目模式同样要能配广告坑位：坑位与排序解耦，走展示位算法列表
    expect(screen.getByText(zh.promotionSlotConfig.slotAlgoList)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /新增\/編輯/ })).toBeInTheDocument()
    // 类目模式不提供固定展示内容与导入入口
    expect(screen.queryByText(zh.promotionSlotConfig.fixedDisplayContent)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /批量導入/ })).not.toBeInTheDocument()
    expect(screen.queryByText('整體排序')).not.toBeInTheDocument()
    // 2026-11-28 用户口径：手机模型预览整体取消，配置区占满宽度
    expect(screen.queryByText('預覽')).not.toBeInTheDocument()
  }, 60000)

  it('导入仅在主表单；独立编辑只搜索和分配位置，两次返回保留全部配置', async () => {
    customDraft()
    renderForm('/promotion-slot-config-add?biz=groupBuy&draftKey=new_groupBuy_test')
    expect(await screen.findByRole('button', { name: /批量導入/ })).toBeInTheDocument()
    expect(screen.queryByText('整體排序')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(zh.promotionSlotConfig.categoryFallback)).not.toBeInTheDocument()
    for (const [id, pos] of [['MD1001', 1], ['MD3001', 2]] as const) {
      fireEvent.click(screen.getByRole('button', { name: /新增\/編輯/ }))
      const search = await screen.findByRole('combobox', { name: '選擇門店' })
      expect(screen.queryByRole('button', { name: /批量導入/ })).not.toBeInTheDocument()
      expect(screen.queryByText('所屬分類')).not.toBeInTheDocument()
      // 所屬品牌為只讀聯動項：未選內容時為占位文案，選中門店後自動帶出品牌
      const brandItem = screen.getByText('所屬品牌').parentElement!
      expect(within(brandItem).getByText('請先選擇內容')).toBeInTheDocument()
      await selectOption(search, id)
      expect(within(brandItem).getByText('閃蜂')).toBeInTheDocument()
      fireEvent.keyDown(screen.getByRole('button', { name: `${pos}號位` }), { key: 'Enter' })
      fireEvent.click(screen.getByRole('button', { name: /應用並返回/ }))
      await screen.findByRole('button', { name: /批量導入/ })
      expect(screen.getByDisplayValue('验证自定义')).toBeInTheDocument()
      expect(screen.getByText(id)).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await screen.findByText('已回到列表')
    // 团购已服务端化：保存走后端接口且不再新增本地草稿；固定内容按服务端字段名整体替换
    expect(createWaterfall).toHaveBeenCalledTimes(1)
    const saved = vi.mocked(createWaterfall).mock.calls[0][0]
    expect(saved).toMatchObject({ strategyName: '验证自定义', brand: 'flashBee', businessType: 2, contentType: 1, displayCategoryMode: 'custom', sortMode: 'distance', fallbackCategoryIds: [] })
    expect(saved.fixedSlots?.map(slot => slot.slotPosition)).toEqual([1, 2])
    expect(listLocalStrategies()).toHaveLength(0)
  }, 120000)

  it('超市百货自定义模式用自然流量开关替代排序，保存走后端且不再写本地草稿', async () => {
    // 超市百货已服务端化：后端只接受 businessType=1 的门店维度，商品维度不再可选（原本地草稿无此约束）
    const draft = { ...emptyDraft('delivery', 'flashBee'), key: 'new_delivery_superTest', strategyName: '验证超市', bizChannel: 'supermarket' as const, displayCategoryMode: 'custom' as const, contentType: 'store' as const, sortMode: 'sales' as const }
    writeDraft(draft)
    renderForm('/promotion-slot-config-add?biz=delivery&draftKey=new_delivery_superTest')
    await screen.findByRole('button', { name: /批量導入/ })
    expect(screen.getByText('超市百貨')).toBeInTheDocument()
    // 2026-11-28 用户口径：排序改单个开关——关闭=按新增/导入顺序，开启=选自然流量算法后按其排序
    expect(screen.getByRole('switch', { name: zh.promotionSlotConfig.enableNaturalAlgo })).toBeInTheDocument()
    expect(screen.queryByText('整體排序')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: zh.promotionSlotConfig.displayCategoryFilter })).not.toBeInTheDocument()
    // 手机模型预览整体取消
    expect(screen.queryByText('預覽')).not.toBeInTheDocument()
    // 未启用自然流量算法时不该出现算法选择，避免"开关关着却必须选算法"
    expect(screen.queryByRole('combobox', { name: zh.promotionSlotConfig.naturalFallback })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /新增\/編輯/ }))
    // 目录按频道隔离：超市百货只能选到 channel=supermarket 的门店（MD1001 属团购到店）
    const search = await screen.findByRole('combobox', { name: '選擇門店' }, { timeout: 15000 })
    await selectOption(search, 'SM1001')
    fireEvent.click(screen.getByRole('button', { name: '1號位' }))
    fireEvent.click(screen.getByRole('button', { name: /應用並返回/ }))
    await screen.findByRole('button', { name: /批量導入/ })
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await screen.findByText('已回到列表')

    // 超市已改为后端存储：请求带业务线=外卖到家 + 频道=超市，且不再往浏览器本地扩展存储写记录
    const saved = vi.mocked(createWaterfall).mock.calls[0][0]
    expect(saved).toMatchObject({ strategyName: '验证超市', businessType: 1, bizChannel: 'supermarket', contentType: 1, displayCategoryMode: 'custom' })
    expect(saved.fixedSlots?.map(slot => slot.slotPosition)).toEqual([1])
    expect(listLocalStrategies()).toHaveLength(0)
  }, 60000)

  it('主表单导入跨品牌整批拒绝，同品牌导入直接回显且可保存', async () => {
    customDraft('product')
    const { container } = renderForm('/promotion-slot-config-add?biz=groupBuy&draftKey=new_groupBuy_test')
    await screen.findByRole('button', { name: /批量導入/ })
    const { default: ExcelJS } = await import('exceljs')
    const upload = async (ids: string[]) => {
      const workbook = new ExcelJS.Workbook()
      const sheet = workbook.addWorksheet('Import')
      sheet.addRow(['ID', '排序'])
      ids.forEach((id, index) => sheet.addRow([id, index + 1]))
      const buffer = await workbook.xlsx.writeBuffer()
      const file = new File([buffer], 'import.xlsx')
      Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer })
      fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } })
    }
    await act(async () => { await upload(['GD9001', 'GD9003']) })
    expect(await screen.findByText(/所屬品牌與當前配置不一致/)).toBeInTheDocument()
    expect(within(container.querySelector<HTMLElement>('.ant-table-body')!).queryByText('GD9001')).not.toBeInTheDocument()
    await act(async () => { await upload(['GD9001', 'GD9002']) })
    await waitFor(() => expect(within(container.querySelector<HTMLElement>('.ant-table-body')!).getByText('GD9001')).toBeInTheDocument())
    expect(within(container.querySelector<HTMLElement>('.ant-table-body')!).getByText('GD9002')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await screen.findByText('已回到列表')
    // 团购导入后保存同样落服务端；商品维度 contentType=2
    expect(vi.mocked(createWaterfall).mock.calls[0][0]).toMatchObject({ contentType: 2, displayCategoryMode: 'custom' })
    expect(vi.mocked(createWaterfall).mock.calls[0][0]?.fixedSlots).toHaveLength(2)
    expect(listLocalStrategies()).toHaveLength(0)
  }, 60000)
})

describe('团购商品维度算法提供模式', () => {
  it('候选按 targetType=2 拉取，兜底改用商品自然流量算法，缺算法时拦截保存', async () => {
    const draft = { ...emptyDraft('groupBuy', 'flashBee'), key: 'new_groupBuy_product_algo', strategyName: '驗證商品維度', displayCategoryMode: 'algorithm' as const, contentType: 'product' as const }
    writeDraft(draft)
    renderForm('/promotion-slot-config-add?biz=groupBuy&draftKey=new_groupBuy_product_algo')
    await screen.findByDisplayValue('驗證商品維度')
    // 商品维度只能选「算法库 → 团购到店 → 自然流量 → 商品计分」的算法
    await waitFor(() => expect(fetchAdAlgorithms).toHaveBeenCalledWith(expect.objectContaining({ algoType: 1, businessType: 2, targetType: 2 })))
    // 2026-11-28 用户口径：商品维度与门店维度语义统一为「自然流量兜底算法」，不再用「商品类目兜底」
    expect(screen.getByRole('combobox', { name: zh.promotionSlotConfig.naturalFallback })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: zh.promotionSlotConfig.productCategoryFallback })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    expect(await screen.findByText(zh.promotionSlotConfig.fallbackAlgoRequired)).toBeInTheDocument()
    expect(createWaterfall).not.toHaveBeenCalled()
  }, 60000)

  it('门店维度算法模式请求门店自然流量候选，商品记录不得混入', async () => {
    const draft = { ...emptyDraft('groupBuy', 'flashBee'), key: 'new_groupBuy_store_algo', strategyName: '驗證門店維度', displayCategoryMode: 'algorithm' as const }
    writeDraft(draft)
    renderForm('/promotion-slot-config-add?biz=groupBuy&draftKey=new_groupBuy_store_algo')
    await screen.findByDisplayValue('驗證門店維度')
    await waitFor(() => expect(fetchAdAlgorithms).toHaveBeenCalled())
    const lastCall = vi.mocked(fetchAdAlgorithms).mock.calls.at(-1)?.[0]
    // 兜底候选必须与展示维度同口径：门店只列门店算法，靠后端 targetType 过滤而不是前端记得传
    expect(lastCall).toMatchObject({ businessType: 2, targetType: 1 })
    expect(screen.getByRole('combobox', { name: zh.promotionSlotConfig.naturalFallback })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: zh.promotionSlotConfig.productCategoryFallback })).not.toBeInTheDocument()
  }, 60000)

  it('团购门店维度主候选不得裸拉全量：只列团购无敌星星门店算法', async () => {
    const draft = { ...emptyDraft('groupBuy', 'flashBee'), key: 'new_groupBuy_main_algo', strategyName: '驗證主候選', displayCategoryMode: 'algorithm' as const }
    writeDraft(draft)
    renderForm('/promotion-slot-config-add?biz=groupBuy&draftKey=new_groupBuy_main_algo')
    await screen.findByDisplayValue('驗證主候選')
    await waitFor(() => expect(fetchAdAlgorithms).toHaveBeenCalled())
    const starCall = vi.mocked(fetchAdAlgorithms).mock.calls.find(([q]) => q.algoType === AlgorithmType.INVINCIBLE_STAR)
    // 旧缺陷：门店维度主候选不带任何类型/业务线条件全量拉取，混进复苏/投流/联盟商家等外卖算法
    expect(starCall?.[0]).toMatchObject({ businessType: 2, targetType: 1, status: 1 })
    expect(vi.mocked(fetchAdAlgorithms).mock.calls.some(([q]) => !q.algoType)).toBe(false)
  }, 60000)
})

describe('门店类目模式的展示位算法坑位', () => {
  const baseDraft = {
    ...emptyDraft('groupBuy', 'flashBee'), key: 'new_groupBuy_cat_slots', strategyName: '驗證類目坑位',
    displayCategoryMode: 'category' as const, fallbackCategoryIds: ['sc_hotpot'],
    naturalAlgoId: 'CAT_ORG', naturalAlgoName: '類目自然算法',
  }

  beforeEach(() => {
    // 坑位候选与自然兜底候选各返回一条，便于按 algoType 区分两条取数链路
    vi.mocked(fetchAdAlgorithms).mockImplementation(async query => ({
      records: query.algoType === AlgorithmType.ORGANIC_TRAFFIC
        ? [{ algoCode: 'CAT_ORG', algoName: '類目自然算法', algoType: AlgorithmType.ORGANIC_TRAFFIC, brand: 'flashBee' as const, channel: GROUP_BUY_CHANNEL }]
        : [{ algoCode: 'CAT_STAR', algoName: '類目星星算法', algoType: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee' as const, channel: GROUP_BUY_CHANNEL }],
      total: 1,
    }))
  })

  it('坑位页配置算法本身：不出现选择门店、只读回显展示分类，返回后坑位与自然兜底都不丢', async () => {
    writeDraft(baseDraft)
    renderForm(`/promotion-slot-config-add?biz=groupBuy&draftKey=${baseDraft.key}`)
    await screen.findByDisplayValue('驗證類目坑位')
    const fallbackSelect = () => screen.getByRole('combobox', { name: zh.promotionSlotConfig.naturalFallback }).closest('.ant-select')!
    await waitFor(() => expect(fallbackSelect()).toHaveTextContent('類目自然算法'))

    fireEvent.click(screen.getByRole('button', { name: /新增\/編輯/ }))
    const algoSelect = await screen.findByRole('combobox', { name: '算法名稱' })
    // 2026-12-08 用户口径：类目模式外层已选展示分类，坑位不再逐个选门店（只有自定义才选）
    expect(screen.queryByRole('combobox', { name: '選擇門店' })).not.toBeInTheDocument()
    // 算法列表与「算法提供」同口径：按业务频道（团购到店）+ 推广对象（门店）+ 无敌星星取数
    await waitFor(() => expect(fetchAdAlgorithms).toHaveBeenCalledWith(expect.objectContaining({
      algoType: AlgorithmType.INVINCIBLE_STAR, businessType: 2, targetType: 1, brand: 'flashBee',
    })))
    // 展示分类只读回显，说明候选池的预过滤范围
    expect(screen.getByText('火鍋')).toBeInTheDocument()

    await selectOption(algoSelect, '類目星星算法')
    fireEvent.click(screen.getByRole('button', { name: /^1號位/ }))
    fireEvent.click(screen.getByRole('button', { name: /應用並返回/ }))
    await screen.findByDisplayValue('驗證類目坑位')
    expect(screen.getByRole('cell', { name: '類目星星算法' })).toBeInTheDocument()
    expect(readDraft(baseDraft.key)).toMatchObject({
      displayCategoryMode: 'category',
      fallbackCategoryIds: ['sc_hotpot'],
      // 旧缺陷：草稿在类目模式把自然兜底置空，返回后必填项被清掉
      naturalAlgoId: 'CAT_ORG',
      algoSlots: [{ position: 1, algorithmId: 'CAT_STAR', algorithmName: '類目星星算法', algorithmType: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee' }],
    })
    await waitFor(() => expect(fallbackSelect()).toHaveTextContent('類目自然算法'))
  }, 120000)

  it('自定义模式坑位页仍逐个选择门店，不加载算法列表', async () => {
    const draft = { ...baseDraft, key: 'new_groupBuy_cat_custom', strategyName: '驗證自定義坑位', displayCategoryMode: 'custom' as const }
    writeDraft(draft)
    renderForm(`/promotion-slot-config-add?biz=groupBuy&draftKey=${draft.key}`)
    await screen.findByDisplayValue('驗證自定義坑位')
    fireEvent.click(screen.getByRole('button', { name: /新增\/編輯/ }))
    expect(await screen.findByRole('combobox', { name: '選擇門店' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '算法名稱' })).not.toBeInTheDocument()
  }, 120000)

  it('类目模式保存同时下发展示分类与算法坑位', async () => {
    writeDraft(baseDraft)
    renderForm(`/promotion-slot-config-add?biz=groupBuy&draftKey=${baseDraft.key}`)
    await screen.findByDisplayValue('驗證類目坑位')
    fireEvent.click(screen.getByRole('button', { name: /新增\/編輯/ }))
    const algoSelect = await screen.findByRole('combobox', { name: '算法名稱' })
    await selectOption(algoSelect, '類目星星算法')
    fireEvent.click(screen.getByRole('button', { name: /^1號位/ }))
    fireEvent.click(screen.getByRole('button', { name: /應用並返回/ }))
    await screen.findByDisplayValue('驗證類目坑位')
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await screen.findByText('已回到列表')
    const saved = vi.mocked(createWaterfall).mock.calls[0][0]
    // 候选池的分类预过滤靠「展示分类 + 算法坑位」同时落库表达
    expect(saved).toMatchObject({ displayCategoryMode: 'category', fallbackCategoryIds: ['sc_hotpot'], naturalAlgoId: 'CAT_ORG' })
    expect(saved.slots).toEqual([{ slotPosition: 1, algoId: 'CAT_STAR', status: 1 }])
    expect(saved.fixedSlots).toEqual([])
  }, 120000)
})
