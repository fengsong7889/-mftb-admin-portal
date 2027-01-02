/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MerchantScoreInsight from './MerchantScoreInsight'
import LocationSimulation from './organic/LocationSimulation'
import { getSampleSnapshot } from './organic/fixtures'
import { setExtension } from '../waterfallConfig/waterfallExtStore'
import { defaultExtension } from '@mftb/contracts/waterfallTypes'
import type { Coordinate } from './organic/types'
import { DEFAULT_ORGANIC_SCORE_RULES } from '../Recommend/organicTrafficConfig'
import { createMerchantScoreSnapshot, loadRealScoreStores, virtualRuleScore } from './organic/display'
import { GROUP_BUY_SCORE_NOTICE, loadCompleteScorePages, rankGroupBuyObjects } from './organic/groupBuyScoreData'
import { ServiceStatus } from '@mftb/contracts/recommendConstants'
import type { GroupBuyScoreAlgorithm, GroupBuyScoreObject } from '@/api/groupBuyMerchantScore'

const permissions = vi.hoisted(() => ({ view: true, export: true }))
const exportMock = vi.hoisted(() => vi.fn())
const waterfallsMock = vi.hoisted(() => vi.fn())
const algorithmsMock = vi.hoisted(() => vi.fn())
const storesMock = vi.hoisted(() => vi.fn())
const configMock = vi.hoisted(() => vi.fn())
const groupBuyPageMock = vi.hoisted(() => vi.fn())
vi.mock('@/api/groupBuyMerchantScore', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()), fetchGroupBuyScorePage: groupBuyPageMock,
}))
vi.mock('@/api/store', () => ({ fetchStores: storesMock }))
vi.mock('@/api/organicScore', () => ({ fetchOrganicScoreConfig: configMock }))
const sourceStores = () => getSampleSnapshot().stores.filter(store => store.totalScore != null).map((store, index) => ({
  id: index + 1, storeCode: store.storeId, storeName: `接口門店 ${store.storeId}`,
  groupId: index + 1, groupCode: store.merchantId, groupName: `接口集團 ${store.merchantId}`,
  brand: 'flashBee,mFood', region: store.regionId, businessStatus: 1,
}))
const realSnapshot = (brand = 'flashBee') => createMerchantScoreSnapshot(sourceStores(), DEFAULT_ORGANIC_SCORE_RULES, brand, 1)
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ hasMenuPermission: () => permissions.view, hasPermission: (key: string) => key.endsWith(':export') ? permissions.export : permissions.view }) }))
vi.mock('@/utils/exportCSV', () => ({ exportToCSV: exportMock }))
// 只mock两个取数函数；保留模块的纯映射助手（brandToAppType 等）给页面的品牌导出口径用
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchWaterfallList: waterfallsMock,
  fetchAdAlgorithms: algorithmsMock,
}))
// 页面只用到少量 i18n 短标签：这里按白名单给真实繁中值（含 {{var}} 插值），未登记的 key 会原样露出键名
// 注：频道/品牌白名单与语言包取值有意不同（页面口径走代码内硬编码同源文字），因此不直接加载整份 zh-TW.json
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const text = (({
        'common.back': '返回',
        'common.refresh': '刷新',
        'promotionSlotConfig:bizDelivery': '外賣到家',
        'promotionSlotConfig:bizGroupBuy': '團購到店',
        'algorithm.organicScoringStore': '門店計分',
        'algorithm.organicScoringProduct': '商品計分',
        'recommend.channelDelivery': '美食外賣',
        'recommend.channelHome': '大首頁',
        'recommend.channelSupermarket': '超市百貨',
        'recommend.channelGroupBuy': '團購到店',
        'recommend.appShanfeng': '閃蜂',
        'recommend.appMfood': 'mFood',
        'recommend.statusDisabled': '停用',
        'trafficSandbox.boundWaterfall': '綁定瀑布流',
        'trafficSandbox.boundWaterfallCount': '{{count}} 條',
        'trafficSandbox.viewAllBoundWaterfall': '查看全部 {{count}} 條綁定瀑布流',
      }) as Record<string, string>)[key] ?? key
      return Object.entries(options ?? {}).reduce((acc, [name, value]) => acc.split(`{{${name}}}`).join(String(value)), text)
    },
  }),
}))
vi.mock('@ant-design/charts', () => ({ Line: () => <div aria-label="距離曲線" /> }))
vi.mock('./organic/LocationMap', () => ({ default: ({ onPick }: { onPick: (p: Coordinate) => void }) => <button onClick={() => onPick({ lat: 22.18, lng: 113.56 })}>地圖點選新位置</button> }))

const testStore = { code: 'GB-S1', name: '接口團購店', groupCode: 'GB-G1', groupName: '接口團購集團',
  region: null, districtId: 8, districtName: '接口團購商圈', businessStatus: 1 }
const testStoreRow: GroupBuyScoreObject = { code: testStore.code, name: testStore.name, category: '餐飲', stores: [testStore], listed: null, updatedAt: null }
const testProductRow: GroupBuyScoreObject = { code: 'GB-P1', name: '接口套餐', category: '美食', stores: [testStore], listed: 1, updatedAt: 1797253212000 }
const testStoreAlgo: GroupBuyScoreAlgorithm = { code: 'GB-AS1', name: '團購門店配置', brand: 'flashBee', revision: 2, updatedAt: 1797564121000,
  rules: [{ id: 'GB_COM_01', name: '人氣商家', status: ServiceStatus.ENABLED }] }
const testProductAlgo: GroupBuyScoreAlgorithm = { ...testStoreAlgo, code: 'GB-AP1', name: '團購商品配置',
  rules: [{ id: 'GB_P_COM_01', name: '活動加分', status: ServiceStatus.ENABLED }] }

function RouteProbe() {
  const location = useLocation()
  const navigate = useNavigate()
  return <><output aria-label="路由">{location.pathname}{location.search}</output><button onClick={() => navigate(-1)}>瀏覽器後退</button></>
}
async function mount(page: 'board' | 'simulation' = 'board', search = '') {
  await act(async () => {
    render(<ConfigProvider theme={{ token: { motion: false } }}><MemoryRouter initialEntries={[`/${page === 'board' ? 'merchant-score-insight' : 'algorithm-simulation'}${search}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      {page === 'board' ? <MerchantScoreInsight /> : <LocationSimulation />}<RouteProbe />
    </MemoryRouter></ConfigProvider>)
  })
}

describe('團購真實主資料與虛擬榜單', () => {
  beforeEach(() => {
    groupBuyPageMock.mockReset().mockImplementation(async (resource: string, query: { brand: string; targetType: number }) => {
      if (query.brand !== 'flashBee') return { records: [], total: 0 }
      const product = query.targetType === 2
      const algorithm = product ? testProductAlgo : testStoreAlgo
      const records = resource === 'algorithms' ? [algorithm] : resource === 'objects' ? [product ? testProductRow : testStoreRow]
        : [{ code: `WF-${algorithm.code}`, name: product ? '商品瀑布流' : '門店瀑布流', brand: 'flashBee', algorithmCode: algorithm.code, status: 1 }]
      return { records, total: records.length }
    })
  })

  it('顯示翻譯、分開讀取門店與商品，商品詳情顯示授權的核銷門店', async () => {
    permissions.view = true
    permissions.export = true
    await mount('board', '?business=groupBuy&gbStoreAlgo=GB-AS1&gbProductAlgo=GB-AP1')
    expect(screen.getByRole('tab', { name: '門店計分' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: '團購到店' }).closest('.algorithm-area-tabs')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '門店計分' }).closest('.algorithm-business-tabs')).toBeInTheDocument()
    expect(await screen.findByRole('row', { name: /GB-S1.*接口團購店/ })).toHaveTextContent('接口團購商圈')
    expect(groupBuyPageMock).not.toHaveBeenCalledWith('objects', expect.objectContaining({ targetType: 2 }), expect.anything())
    fireEvent.click(screen.getByRole('tab', { name: '商品計分' }))
    const product = await screen.findByRole('row', { name: /GB-P1.*接口套餐/ })
    expect(product).toHaveTextContent('商品瀑布流')
    expect(product).toHaveTextContent('接口團購店')
    fireEvent.click(within(product).getByRole('button', { name: '詳情' }))
    expect(await screen.findByRole('heading', { name: '商品計分詳情' })).toBeInTheDocument()
    expect(screen.getByText('適用核銷門店（授權範圍）')).toBeInTheDocument()
    // 详情页也不再挂蓝色性质横幅，虚拟口径靠字段本身说明
    expect(screen.queryByText(GROUP_BUY_SCORE_NOTICE)).not.toBeInTheDocument()
    expect(document.querySelector('.organic__notice')).toBeNull()
    // 后端把 LocalDateTime 序列化成 epoch 毫秒，必须格式化展示且不能把页面崩掉
    // 分隔符容忍 - 与 /：应用启动期注册的 dayjs 插件会把格式串里的 / 归一为 -，单测环境则保留 /
    const values = Array.from(document.querySelectorAll('.ant-descriptions-item-content')).map(node => node.textContent)
    expect(values.some(value => /^\d{4}[-/]\d{2}[-/]\d{2} \d{2}:\d{2}:\d{2}$/.test(value ?? ''))).toBe(true)
    expect(screen.queryByText('1797253212000')).toBeNull()
    expect(screen.queryByText('頁面出現異常')).toBeNull()
  })

  it('榜单列名与操作区对齐外卖到家：只叫排名，不再提供刷新与规则说明入口', async () => {
    permissions.view = true
    permissions.export = true
    await mount('board', '?business=groupBuy&gbStoreAlgo=GB-AS1')
    await screen.findByRole('row', { name: /GB-S1.*接口團購店/ })
    expect(document.querySelector('.organic__gb-summary')).toBeNull()
    expect(screen.getByRole('row', { name: /GB-S1.*接口團購店/ }).querySelector('.organic__rank-medal--gold')).not.toBeNull()
    const headers = Array.from(document.querySelectorAll('.ant-table-thead th')).map(th => th.textContent?.trim())
    expect(headers[1]).toBe('排名')
    expect(headers.some(header => header?.includes('業務頻道'))).toBe(true)
    expect(headers.some(header => header?.includes('虛擬排名'))).toBe(false)
    // 刷新与规则说明已按用户要求下线：前者靠失败横幅的重新载入兼顾，后者并入行详情的计分规则区块
    expect(screen.queryByRole('button', { name: /規\s*則說\s*明/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /刷\s*新/ })).toBeNull()
    expect(screen.getByRole('button', { name: /導出/ })).toBeInTheDocument()
  })

  it('取數失敗不替換成樣本，且沒有可用規則不補零或排名', async () => {
    permissions.view = true
    groupBuyPageMock.mockRejectedValue(new Error('unavailable'))
    await mount('board', '?business=groupBuy&gbStoreAlgo=GB-AS1')
    expect(await screen.findByText('真實資料載入失敗，未使用示例替代')).toBeInTheDocument()
    expect(screen.queryByText('門店、商品、所屬集團、品牌、商圈及綁定資料來自真實接口。分數和排名僅供虛擬展示，不代表實際推薦結果。')).not.toBeInTheDocument()
    expect(screen.queryByText('規則：三維直接相加')).not.toBeInTheDocument()
    expect(screen.queryByText(/DEMO-GB/)).not.toBeInTheDocument()
    expect(rankGroupBuyObjects([testStoreRow], { ...testStoreAlgo, rules: [] }, 'store')[0]).toMatchObject({ total: null, rank: null })
  })

  it('分頁重疊時拒絕部分榜單', async () => {
    const signal = new AbortController().signal
    const page = vi.fn().mockResolvedValue({ records: [{ code: 'P1' }], total: 2 })
    await expect(loadCompleteScorePages(page, signal)).rejects.toThrow('overlapping')
    expect(page).toHaveBeenCalledTimes(2)
  })
})
const bodyRows = () => Array.from(document.querySelectorAll<HTMLElement>('.ant-table-tbody tr.ant-table-row'))
const routeParam = (name: string) => {
  const text = screen.getByLabelText('路由').textContent ?? ''
  return new URLSearchParams(text.split('?')[1] ?? '').get(name)
}
const openDropdown = (name: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }))
  const dropdown = document.querySelector<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
  expect(dropdown, `下拉未展開：${name}`).toBeTruthy()
  return dropdown as HTMLElement
}
beforeEach(() => {
  permissions.view = true; permissions.export = true
  localStorage.clear(); exportMock.mockClear()
  storesMock.mockReset().mockResolvedValue({ records: sourceStores(), total: sourceStores().length })
  configMock.mockReset().mockResolvedValue({ dimensions: [], rules: [] })
  waterfallsMock.mockReset().mockResolvedValue({ records: [
    { id: 11, strategyCode: 'PB001', strategyName: '外賣首頁瀑布流', brand: 'flashBee', naturalAlgoId: 'SFZR001', naturalAlgoName: '外賣自然流量', status: 1 },
    { id: 12, strategyCode: 'PB002', strategyName: '超市首頁瀑布流', brand: 'mFood', naturalAlgoId: 'SFZR002', naturalAlgoName: '超市自然流量', status: 1 },
    // 同一條算法可被多條瀑布流引用：綁定列要能列出全部引用者
    { id: 14, strategyCode: 'PB004', strategyName: '超市分類瀑布流', brand: 'flashBee', naturalAlgoId: 'SFZR002', naturalAlgoName: '超市自然流量', status: 1 },
    // 停用的瀑布流也是歷史引用，綁定列要帶 (停用) 標記
    { id: 15, strategyCode: 'PB005', strategyName: '外賣停用瀑布流', brand: 'flashBee', naturalAlgoId: 'SFZR001', naturalAlgoName: '外賣自然流量', status: 2 },
    // 內容型瀑布流：可以不綁定算法，此類記錄沒有自然流量算法
    { id: 13, strategyCode: 'PB003', strategyName: '超市門店瀑布流（未綁算法）', brand: 'mFood', naturalAlgoId: null, status: 1 },
  ].map(strategy => ({ ...strategy, businessType: 1, bizChannel: [12, 14].includes(strategy.id) ? 'supermarket' : 'food' })), total: 5 })
  algorithmsMock.mockReset().mockResolvedValue({ records: [
    { id: 1, algoCode: 'SFZR001', algoName: '外賣自然流量', algoType: 7, status: 1, brand: 'flashBee' },
    { id: 2, algoCode: 'SFZR002', algoName: '超市自然流量', algoType: 7, status: 1, brand: 'mFood' },
    // 業務場景：新增後還沒綁任何瀑布流的算法，也要能出榜算分
    { id: 3, algoCode: 'SFZR003', algoName: '未綁定瀑布流的算法', algoType: 7, status: 1, brand: 'flashBee' },
  ], total: 3 })
  // 業務頻道存在「瀑布流策略」的本地擴展存儲（後端本期無頻道列），口徑用例需預置擴展
  setExtension(11, { ...defaultExtension('delivery'), bizChannel: 'food', confirmed: true })
  setExtension(12, { ...defaultExtension('delivery'), bizChannel: 'supermarket', confirmed: true })
  setExtension(14, { ...defaultExtension('delivery'), bizChannel: 'supermarket', confirmed: true })
})

describe('商家權重分', () => {
  it('列表页标准结构：算法首位必选、瀑布流为带出入口，綁定瀑布流在操作列前', async () => {
    await mount()
    // 列表设计规范 §E.7：搜索区置顶，不允许 hero 式定制页头
    expect(document.querySelector('.organic__header')).toBeNull()
    expect(screen.getByRole('combobox', { name: '自然流量算法' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '瀑布流' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '排名下限' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '集團ID/名稱' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '門店ID/名稱' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '運營商圈' })).toBeInTheDocument()
    // 品牌/频道是算法口径的派生展示，不做筛选控件
    expect(screen.queryByRole('combobox', { name: '所屬品牌' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: '業務頻道' })).toBeNull()
    // 算法是榜单唯一必选口径（红星），第二位的瀑布流只是带出入口不带红星
    expect(document.querySelector('.organic__filter-grid > label:first-child .organic__label--required')).toBeInTheDocument()
    expect(document.querySelector('.organic__filter-grid > label:nth-child(2) .organic__label--required')).toBeNull()
    const headers = Array.from(document.querySelectorAll('.ant-table-thead th')).map(th => th.textContent?.trim())
    expect(headers).toEqual(['', '排名', '算法ID/名稱', '集團ID/名稱', '門店ID/名稱', '所屬品牌', '業務頻道', '運營商圈', '商業維度分', '店鋪維度分', '平台維度分', '綜合得分', '綁定瀑布流', '操作'])
    // 多选列（供勾选导出）：表头全选框存在
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0)
    // 列表页标配：導出 + 字段設置（顯隱/排序）
    expect(screen.getByRole('button', { name: /導出/ })).toBeInTheDocument()
    expect(document.querySelector('.table-column-config-btn')).toBeTruthy()
    expect(document.querySelector('.organic__stats')).toBeNull()
  })
  it('未選算法不出榜，查詢提示算法必選', async () => {
    await mount()
    expect(bodyRows()).toHaveLength(0)
    expect(screen.getByText('請先選擇自然流量算法後再查看排名')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /查\s*詢/ }))
    expect(await screen.findByText('自然流量算法為必選條件，請先選擇算法')).toBeInTheDocument()
  })
  it('選已綁定算法即出榜：綁定列只展首条，+N 面板看全部', async () => {
    await mount('board', '?algo=SFZR001')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    const first = bodyRows()[0]
    // 列内只放第一条，第二条折叠成 +1
    expect(within(first).getByText('外賣首頁瀑布流(PB001)')).toBeInTheDocument()
    expect(within(first).queryByText(/PB005/)).toBeNull()
    const moreBtn = within(first).getByRole('button', { name: '查看全部 2 條綁定瀑布流' })
    expect(moreBtn).toHaveTextContent('+1 ▾')
    // 可点入口必须跟操作列同一套色彩语言（link 按钮：静态品牌橙 + hover 变亮带浅橙底），不自造描边胶囊也不手写色值
    expect(moreBtn.className).toContain('ant-btn-link')
    expect(moreBtn.className).toContain('organic__wf-more')
    // 点 +N 展开面板：三层结构（口径头 → 条目卡 → 尾注），逐条展示编号/频道/状态
    fireEvent.click(within(first).getByRole('button', { name: '查看全部 2 條綁定瀑布流' }))
    const panel = await screen.findByRole('tooltip')
    expect(within(panel).getByText('綁定瀑布流')).toBeInTheDocument()
    expect(within(panel).getByText('2 條')).toBeInTheDocument()
    const wfItems = panel.querySelectorAll<HTMLElement>('.organic__wf-item')
    expect(wfItems).toHaveLength(2)
    expect(within(panel).getByText('外賣首頁瀑布流')).toBeInTheDocument()
    expect(within(panel).getByText('PB001')).toBeInTheDocument()
    expect(within(panel).getByText('外賣停用瀑布流')).toBeInTheDocument()
    expect(within(panel).getByText('PB005')).toBeInTheDocument()
    // 兩條均歸類美食外賣：每條条目卡各一個頻道 chip
    expect(within(panel).getAllByText('美食外賣')).toHaveLength(2)
    // 停用标记只跟着已停用那条，不串到启用条目上
    expect(within(wfItems[1]).getByText('停用')).toBeInTheDocument()
    expect(wfItems[1].className).toContain('organic__wf-item--disabled')
    expect(within(wfItems[0]).queryByText('停用')).toBeNull()
    // 頻道集合列去重後單值；品牌取算法自身配置
    expect(within(first).getByText('美食外賣')).toBeInTheDocument()
    expect(within(first).getByText('閃蜂')).toBeInTheDocument()
    expect(within(first).getByText('SFZR001')).toBeInTheDocument()
    for (const row of bodyRows()) expect(within(row).getByText('外賣首頁瀑布流(PB001)')).toBeInTheDocument()
  })
  it('未綁定瀑布流的算法同樣出榜：綁定列與頻道列顯示無', async () => {
    await mount('board', '?algo=SFZR003')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    const first = bodyRows()[0]
    // 綁定瀑布流、業務頻道兩列都如實顯示「無」，不猜頻道也不阻断出榜
    expect(within(first).getAllByText('無')).toHaveLength(2)
    // 品牌取算法自身配置
    expect(within(first).getByText('閃蜂')).toBeInTheDocument()
    expect(within(first).getByText('SFZR003')).toBeInTheDocument()
  })
  it('只帶瀑布流的舊链接：自動補出綁定算法並出榜', async () => {
    await mount('board', '?wf=PB002')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    await waitFor(() => expect(routeParam('algo')).toBe('SFZR002'))
    expect(screen.getByRole('combobox', { name: '自然流量算法' }).closest('label')).toHaveTextContent('超市自然流量(SFZR002)')
  })
  it('瀑布流未綁算法時空態指向瀑布流配置，不誤報算法庫問題', async () => {
    await mount('board', '?wf=PB003')
    expect(bodyRows()).toHaveLength(0)
    expect(await screen.findByText('該瀑布流未綁定自然流量算法，請改選算法，或到「瀑布流策略」為其補綁')).toBeInTheDocument()
  })
  it('選瀑布流帶出算法後改選其它算法會清空瀑布流', async () => {
    await mount('board', '?wf=PB002')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    fireEvent.click(within(openDropdown('自然流量算法')).getByText('外賣自然流量(SFZR001)'))
    // PB002 绑的是 SFZR002，改選 SFZR001 後瀑布流草稿被清空，但未查询前 URL 不變
    const wfLabel = screen.getByRole('combobox', { name: '瀑布流' }).closest('label')!
    expect(wfLabel).not.toHaveTextContent('超市首頁瀑布流')
    expect(wfLabel).toHaveTextContent('可選，選後帶出其算法')
    expect(routeParam('wf')).toBe('PB002')
  })
  it('導出全量榜單：含綁定瀑布流、頻道集合與演示性質標記', async () => {
    await mount('board', '?algo=SFZR002&regions=1,6')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    fireEvent.click(screen.getByRole('button', { name: /導出/ }))
    expect(exportMock).toHaveBeenCalledTimes(1)
    const [filename, fields, data] = exportMock.mock.calls[0] as [string, { title: string }[], Record<string, unknown>[]]
    expect(filename).toBe('商家權重分_SFZR002')
    expect(fields.map(field => field.title)).toEqual(['排名', '算法ID', '算法名稱', '綁定瀑布流', '集團ID', '集團名稱', '門店ID', '門店名稱', '所屬品牌', '業務頻道', '運營商圈', '商業維度分', '店鋪維度分', '平台維度分', '綜合得分', '榜單口徑', '資料性質'])
    // 导出不只当前页：跟当前筛选条件走的全量榜單
    const snapshot = realSnapshot('mFood')
    const expected = snapshot.stores.filter(s => s.regionId != null && [1, 6].includes(s.regionId)).length
    expect(data).toHaveLength(expected)
    expect(data[0]).toMatchObject({
      rank: 1, algoCode: 'SFZR002', algoName: '超市自然流量',
      wfBindings: '超市首頁瀑布流(PB002)、超市分類瀑布流(PB004)',
      brand: 'mFood', channel: '超市百貨',
      scope: '算法 SFZR002 · 綁定瀑布流 2 條 · 業務頻道 超市百貨',
      dataNature: '真實門店資料，虛擬分數與排名',
    })
  })
  it('勾选后只导出所选门店，未勾选导出全量，可一键清空选择', async () => {
    await mount('board', '?algo=SFZR001')
    await waitFor(() => expect(bodyRows()).toHaveLength(20))
    fireEvent.click(within(bodyRows()[0]).getByRole('checkbox'))
    fireEvent.click(within(bodyRows()[1]).getByRole('checkbox'))
    expect(screen.getByRole('button', { name: /導出\(2\)/ })).toBeInTheDocument()
    expect(screen.getByText(/已選 2 家，導出僅含所選/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /導出\(2\)/ }))
    expect(exportMock).toHaveBeenCalledTimes(1)
    const selected = exportMock.mock.calls[0][2] as Record<string, unknown>[]
    expect(selected).toHaveLength(2)
    expect(selected.map(row => row.rank)).toEqual([1, 2])
    // 清空选择后回到「不勾选=全量」口径
    fireEvent.click(screen.getByRole('button', { name: /清空選擇/ }))
    expect(screen.queryByRole('button', { name: /導出\(2\)/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /導出/ }))  // 已無勾選，按钮回到「導出」
    const snapshot = realSnapshot()
    const all = exportMock.mock.calls[1][2] as Record<string, unknown>[]
    expect(all).toHaveLength(snapshot.stores.filter(s => s.totalScore != null).length)
  })
  it('無導出權限時不顯示導出按鈕，字段設置仍可用', async () => {
    permissions.export = false
    await mount('board', '?algo=SFZR002')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    expect(screen.queryByRole('button', { name: /導出/ })).toBeNull()
    expect(document.querySelector('.table-column-config-btn')).toBeTruthy()
  })
  it('字段設置保存後列顯隱與順序立即生效', async () => {
    // 用户配置：隱藏業務頻道，並把綜合得分提到排名第二
    localStorage.setItem('table-config-merchant-score-insight', JSON.stringify([
      { key: 'rank', title: '排名', visible: true, locked: 'head' },
      { key: 'total', title: '綜合得分', visible: true, locked: null },
      { key: 'algo', title: '算法ID/名稱', visible: true, locked: null },
      { key: 'merchantIdName', title: '集團ID/名稱', visible: true, locked: null },
      { key: 'storeIdName', title: '門店ID/名稱', visible: true, locked: null },
      { key: 'brand', title: '所屬品牌', visible: true, locked: null },
      { key: 'channel', title: '業務頻道', visible: false, locked: null },
      { key: 'region', title: '運營商圈', visible: true, locked: null },
      { key: 'commercial', title: '商業維度分', visible: true, locked: null },
      { key: 'storeScore', title: '店鋪維度分', visible: true, locked: null },
      { key: 'platform', title: '平台維度分', visible: true, locked: null },
      { key: 'wfBindings', title: '綁定瀑布流', visible: true, locked: null },
      { key: 'action', title: '操作', visible: true, locked: 'tail' },
    ]))
    await mount('board', '?algo=SFZR002')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    const headers = Array.from(document.querySelectorAll('.ant-table-thead th')).map(th => th.textContent?.trim())
    expect(headers).toEqual(['', '排名', '綜合得分', '算法ID/名稱', '集團ID/名稱', '門店ID/名稱', '所屬品牌', '運營商圈', '商業維度分', '店鋪維度分', '平台維度分', '綁定瀑布流', '操作'])
  })
  it('排名按筛选结果从1连续编号，展示三个维度的得分与名次徽章', async () => {
    await mount('board', '?algo=SFZR001')
    await waitFor(() => expect(bodyRows()).toHaveLength(20))
    const first = bodyRows()[0]
    expect(within(first).getByText('1')).toBeInTheDocument()
    expect(within(first).getByText(realSnapshot().stores[0].storeId)).toBeInTheDocument()
    expect(first.textContent).toContain('接口門店')
    expect(first.textContent).not.toContain('示範店')
    const scoreCells = first.querySelectorAll('td')
    // 13 列中第 9~12 列为三个维度分与综合得分
    for (const index of [8, 9, 10, 11]) expect(scoreCells[index].textContent).toMatch(/^\d+\.\d{2}$/)
    expect(within(bodyRows()[1]).getByText('2')).toBeInTheDocument()
    expect(bodyRows()[0].querySelector('.organic__rank-medal--gold')).toBeTruthy()
    expect(bodyRows()[1].querySelector('.organic__rank-medal--silver')).toBeTruthy()
    expect(bodyRows()[2].querySelector('.organic__rank-medal--bronze')).toBeTruthy()
    expect(bodyRows()[9].querySelector('.organic__rank-pill')).toBeTruthy()
    expect(bodyRows()[10].querySelector('.organic__rank-medal, .organic__rank-pill')).toBeNull()
    const snapshot = realSnapshot()
    const ranked = snapshot.stores.filter(s => s.totalScore != null)
    expect(screen.getByText(`共 ${ranked.length} 家參排名門店`)).toBeInTheDocument()
  })
  it('区域筛选只收窄榜单并重置名次，不出现非本区域门店', async () => {
    const snapshot = realSnapshot()
    const expected = snapshot.stores.filter(s => s.regionId != null && [1, 6].includes(s.regionId))
    await mount('board', '?algo=SFZR001&regions=1,6')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    expect(screen.getByText(`共 ${expected.length} 家參排名門店`)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /查\s*詢/ }))
    await waitFor(() => expect(routeParam('regions')).toBe('1,6'))
    expect(bodyRows()[0].textContent).toContain(expected[0].storeId)
  })
  it('门店下拉筛选按ID精确收窄并重新编号，重置后回到必选引导', async () => {
    await mount('board', '?algo=SFZR001&store=DEMO-003')
    await waitFor(() => expect(bodyRows()).toHaveLength(1))
    expect(within(bodyRows()[0]).getByText('DEMO-003')).toBeInTheDocument()
    expect(within(bodyRows()[0]).getByText('1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /重\s*置/ }))
    await waitFor(() => expect(bodyRows()).toHaveLength(0))
    expect(screen.getByText('請先選擇自然流量算法後再查看排名')).toBeInTheDocument()
    expect(routeParam('store')).toBeNull()
  })
  it('集团下拉筛选按ID精确收窄', async () => {
    await mount('board', '?algo=SFZR001&merchant=GROUP-3')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    for (const row of bodyRows()) expect(row.textContent).toContain('GROUP-3')
  })
  it('名次區間先重新編號再收窄', async () => {
    await mount('board', '?algo=SFZR002&rankMin=2&rankMax=3')
    await waitFor(() => expect(bodyRows()).toHaveLength(2))
    expect(within(bodyRows()[0]).getByText('2')).toBeInTheDocument()
    expect(within(bodyRows()[1]).getByText('3')).toBeInTheDocument()
  })
  it('詳情展示三个维度得分与逐项原因，返回后保留区域筛选', async () => {
    await mount('board', '?algo=SFZR001&regions=1,6')
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    fireEvent.click(screen.getAllByRole('button', { name: '詳情' })[0])
    expect(await screen.findByRole('heading', { name: '門店計分詳情' })).toBeInTheDocument()
    expect(screen.getByText('綜合得分＝商業維度＋店鋪維度＋平台維度')).toBeInTheDocument()
    expect(screen.getAllByText('商業維度').length).toBeGreaterThan(0)
    expect(screen.getAllByText('店鋪維度').length).toBeGreaterThan(0)
    expect(screen.getAllByText('平台維度').length).toBeGreaterThan(0)
    // 逐項得分改为维度页签（无全部维度），默认只展示当前维度的 1 张规则表
    const ruleGroup = document.querySelector<HTMLElement>('.organic__rule-group')!
    expect(within(ruleGroup).getAllByRole('table')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /返\s*回/ }))
    expect(await screen.findByRole('combobox', { name: '門店ID/名稱' })).toBeInTheDocument()
    expect(routeParam('regions')).toBe('1,6')
  })
  it('真实门店详情不复用样例活动、金额、订单或命中原因', async () => {
    await mount('board', '?algo=SFZR001&view=detail&storeId=DEMO-090')
    await screen.findByRole('heading', { name: '門店計分詳情' })
    expect(screen.getByText('GROUP-30 / 接口集團 GROUP-30')).toBeInTheDocument()
    const couponRow = bodyRows().find(row => row.textContent?.includes('COM_03'))!
    fireEvent.click(couponRow.querySelector('.ant-table-row-expand-icon')!)
    expect(await screen.findByText('虛擬展示分數')).toBeInTheDocument()
    expect(screen.getByText(/尚無此計分項的真實業務指標或活動記錄/)).toBeInTheDocument()
    expect(screen.queryByText('滿25減10')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('ACT-202610')
    expect(document.body.textContent).not.toContain('樣例門店未報名')
  })
  it('不在真实接口返回范围内的门店不能用演示快照补出详情', async () => {
    await mount('board', '?algo=SFZR001&view=detail&storeId=DEMO-109')
    expect(await screen.findByText('找不到門店')).toBeInTheDocument()
    expect(document.querySelector('.organic__total-box')).toBeNull()
    expect(screen.queryByText('第0名')).not.toBeInTheDocument()
  })
  it('无查看权限时不展示排名列表', async () => {
    permissions.view = false
    await mount()
    expect(screen.getByText('沒有查看權限')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

describe('真实门店与虚拟分数隔离', () => {
  it('分数按门店、品牌与频道稳定生成，不随数组顺序或刷新变化', () => {
    // STB_02「營業狀態」2026-01 与商家侧同步下架（organic:retire-stb02-v1），沙盒虚拟分改用店鋪綜合分 STB_03 验证同一门店+品牌+频道下的可重现性
    const value = virtualRuleScore('S1', 'flashBee', 1, 'STB_03')
    expect(virtualRuleScore('S1', 'flashBee', 1, 'STB_03')).toBe(value)
    expect(virtualRuleScore('S1', 'mFood', 1, 'STB_03')).not.toBe(value)
    expect(virtualRuleScore('S1', 'flashBee', 2, 'STB_03')).not.toBe(value)
    const stores = sourceStores().slice(0, 3)
    const first = createMerchantScoreSnapshot(stores, DEFAULT_ORGANIC_SCORE_RULES, 'flashBee', 1)
    const reversed = createMerchantScoreSnapshot([...stores].reverse(), DEFAULT_ORGANIC_SCORE_RULES, 'flashBee', 1)
    expect(first.stores.map(store => [store.storeCode, store.totalScore])).toEqual(reversed.stores.map(store => [store.storeCode, store.totalScore]))
  })

  it('门店身份、集团、商圈及营业状态来自接口，缺失字段不生成样例值', () => {
    const source = { id: 1, storeCode: 'REAL-1', storeName: '實際門店', groupId: 2,
      groupCode: 'REAL-G', groupName: '實際集團', brand: 'flashBee', businessStatus: 2 }
    const snapshot = createMerchantScoreSnapshot([source], DEFAULT_ORGANIC_SCORE_RULES, 'flashBee', 1)
    expect(snapshot.stores[0]).toMatchObject({ storeName: source.storeName, merchantId: source.groupCode,
      merchantName: source.groupName, regionId: null, regionRank: null, realStore: source })
    // STB_02 已从 DEFAULT_ORGANIC_SCORE_RULES 下架，快照 catalog 不应再包含该项；
    // 门店 businessStatus 仍从接口真实传递，仅不再映射为单独的权重分行。
    expect(snapshot.stores[0].rules.find(rule => rule.ruleCode === 'STB_02')).toBeUndefined()
    expect(snapshot.stores[0].realStore?.businessStatus).toBe(2)
    for (const rule of snapshot.stores[0].rules) {
      expect(rule.activity).toBeUndefined()
      expect(rule.parts).toBeUndefined()
      expect(rule.matchedTier).toBeNull()
      expect(rule.sampleSize).toBeNull()
    }
    expect(snapshot.stores[0].totalScore).toBeCloseTo(snapshot.stores[0].dimensions.reduce((sum, item) => sum + (item.rawScore ?? 0), 0))
  })

  it('分页取全真实门店，而不是只对第一页或样例门店排榜', async () => {
    const stores = sourceStores().slice(0, 2)
    storesMock.mockReset().mockResolvedValueOnce({ records: [stores[0]], total: 2 })
      .mockResolvedValueOnce({ records: [stores[1]], total: 2 })
    expect(await loadRealScoreStores('flashBee', 1)).toEqual(stores)
    expect(storesMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 2, brand: 'flashBee', bizType: 'delivery' }))
  })

  it('离开页面后停止旧口径的后续分页请求', async () => {
    let active = true
    storesMock.mockReset().mockResolvedValue({ records: [sourceStores()[0]], total: 2 })
    const pending = loadRealScoreStores('flashBee', 1, () => active)
    active = false
    await expect(pending).rejects.toThrow('Cancelled store request')
    expect(storesMock).toHaveBeenCalledTimes(1)
  })

  it('接口失败或分页不全不回退到样例数据', async () => {
    storesMock.mockReset().mockRejectedValueOnce(new Error('403'))
    await expect(loadRealScoreStores('flashBee', 1)).rejects.toThrow('403')
    storesMock.mockReset().mockResolvedValueOnce({ records: [sourceStores()[0]], total: 2 })
      .mockResolvedValueOnce({ records: [], total: 2 })
    await expect(loadRealScoreStores('flashBee', 1)).rejects.toThrow('Incomplete store response')
  })

  it('真实数据失败显示错误，不展示演示排名，重试后恢复真实门店', async () => {
    storesMock.mockRejectedValueOnce(new Error('403'))
    await mount('board', '?algo=SFZR001')
    expect(await screen.findByText('真實門店資料載入失敗，未使用演示榜單替代')).toBeInTheDocument()
    expect(bodyRows()).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '重新載入' }))
    await waitFor(() => expect(bodyRows().length).toBeGreaterThan(0))
    expect(bodyRows()[0].textContent).toContain('接口門店')
  })
})

describe('定位模拟交互', () => {
  it('任意手填坐标立即隐藏B结果，应用后明确待接入，重置恢复', async () => {
    await mount('simulation')
    expect(screen.getByRole('heading', { name: '定位排名模擬' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /導出演示對比/ })).toBeEnabled()
    fireEvent.change(screen.getByRole('spinbutton', { name: '經度 lng' }), { target: { value: '113.56' } })
    expect(await screen.findByText('B點已更改，結果尚未更新')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /導出演示對比/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /應用位置/ }))
    expect(screen.getByText('該位置待接入真實試算')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重置A/B點' }))
    expect(screen.queryByText('該位置待接入真實試算')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /導出演示對比/ })).toBeEnabled()
  })
  it('地图选点与输入框同步；越界无法应用', async () => {
    await mount('simulation')
    fireEvent.click(await screen.findByRole('button', { name: '地圖點選新位置' }))
    expect(screen.getByRole('spinbutton', { name: '緯度 lat' })).toHaveValue('22.1800')
    fireEvent.change(screen.getByRole('spinbutton', { name: '緯度 lat' }), { target: { value: '91' } })
    fireEvent.click(screen.getByRole('button', { name: /應用位置/ }))
    expect(screen.getByText('緯度須為 -90～90，經度須為 -180～180')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /將此位置設為A點/ })).toBeDisabled()
  })
  it('切完整场景显示资格变化；切回单因素恢复', async () => {
    await mount('simulation', '?storeId=DEMO-108')
    fireEvent.change(screen.getByLabelText('對比門店搜尋'), { target: { value: 'DEMO-108' } })
    fireEvent.click(screen.getByText('完整場景'))
    await waitFor(() => expect(screen.getAllByText('退出').length).toBeGreaterThan(0))
    const notes = Array.from(document.querySelectorAll<HTMLElement>('.organic__deduction-note')).map(el => el.textContent)
    expect(notes.some(text => text?.includes('ranked → filtered'))).toBe(true)
    fireEvent.click(screen.getByText('僅距離變化'))
    expect(screen.queryByText('退出')).not.toBeInTheDocument()
  })
  it('距离模式仅改变PLT_01，不把其他分项变化混入结果', async () => {
    await mount('simulation', '?storeId=DEMO-001&scene=normal')
    const row = screen.getByRole('row', { name: /DEMO-001/ })
    expect(within(row).getByText('距離衰減（PLT_01）')).toBeInTheDocument()
    expect(within(row).queryByText(/配送範圍/)).not.toBeInTheDocument()
    expect(within(row).queryByText(/資格變化/)).not.toBeInTheDocument()
  })
})
