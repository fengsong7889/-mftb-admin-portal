/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import dayjs from 'dayjs'
import BalanceDetail from './BalanceDetail'

const api = vi.hoisted(() => ({
  fetchFinAccountBalance: vi.fn(),
  fetchMerchantFinDetails: vi.fn(),
}))
const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }))
const session = vi.hoisted(() => ({
  groupCode: 'G1', groupName: '閃蜂集團', currencyCode: 'MOP', ready: true,
  stores: [{ storeCode: 'MD000009', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團', brand: 'mFood,flashBee' }] as Record<string, unknown>[],
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { count?: number }) => {
      if (key === 'statOutOrderHint') return '優先消耗**實收充值**，再消耗**贈送額度**'
      return opts?.count == null ? key : `${key}:${opts.count}`
    },
  }),
}))
vi.mock('@/api/finance', async () => ({
  // splitWalletBalance 必须用真实实现：拆分口径（虚拟 − 实收 = 赠送）是本页要钉住的业务规则，不能测 mock 自己的减法
  ...(await vi.importActual<typeof import('@/api/finance')>('@/api/finance')),
  fetchFinAccountBalance: api.fetchFinAccountBalance,
  fetchMerchantFinDetails: api.fetchMerchantFinDetails,
}))
vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({ useMerchantSession: () => session }))
vi.mock('@/components/DetailPageHeader', () => ({ default: () => null }))
vi.mock('@/components/BrandTag', () => ({ default: ({ value }: { value: unknown }) => <span data-testid="brand-tag">{String(value)}</span> }))
vi.mock('@/hooks/useColumnConfig', () => ({
  useColumnConfig: () => ({ configComponent: <div data-testid="column-config" />, applyConfig: (columns: unknown[]) => columns }),
}))
vi.mock('./csvExport', async () => {
  const actual = await vi.importActual<typeof import('./csvExport')>('./csvExport')
  return { ...actual, downloadCsv: csv.downloadCsv }
})

const row = (id: number, tradeType: string, virtualChange: number) => ({
  id, detailId: `D${id}`, tradeTime: '2026-12-20 10:00:00', tradeType, changeType: '廣告消費',
  groupId: 'JT000001', groupName: '騰訊集團', brand: 'flashBee',
  storeId: 'MD000009', storeName: '澳門總店', channel: '美食外賣',
  virtualChange, actualChange: null, batchNo: 'B1', flowNo: `F${id}`, remark: '',
})

const page = (records: ReturnType<typeof row>[], total: number, virtualIn: number, virtualOut: number) => ({
  records, total, summary: { count: total, virtualIn, virtualOut },
})

/** URL 探針：品牌切換寫回 URL 的行為用它斷言 */
function Probe() {
  const location = useLocation()
  return <div data-testid="probe">{location.pathname}{location.search}</div>
}

function renderDetail(entry = '/promotion-sales-config/credits') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <BalanceDetail embedded />
      <Probe />
    </MemoryRouter>,
  )
}

/** 查詢區下拉順序固定：集團(0) → 品牌(1) → 門店(2) → 業務頻道(3) → 交易類型(4) → 扣款方式(5) */
const openSelect = (container: HTMLElement, index: number) => {
  fireEvent.mouseDown(container.querySelectorAll('.ant-select-selector')[index] as HTMLElement)
}

beforeEach(() => {
  vi.clearAllMocks()
  session.groupCode = 'G1'
  session.stores = [{ storeCode: 'MD000009', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團', brand: 'mFood,flashBee' }]
  api.fetchFinAccountBalance.mockImplementation((groupId: string, brand: string) => Promise.resolve({
    groupId, brand, exists: true, virtualBalance: brand === 'mFood' ? 1000 : 49041.93,
    // mFood：600 实收 + 400 赠送；flashBee：30,000 实收 + 19,041.93 赠送（两数相加即总额）
    actualBalance: brand === 'mFood' ? 600 : 30000, status: 'normal',
  }))
  api.fetchMerchantFinDetails.mockResolvedValue(page([row(1, '充值', 1000), row(2, '消費', -200)], 2, 1000, 200))
})

describe('推广金明细（列表页规范 + 品牌全部/频道筛选 + 商家口径列）', () => {
  it('自上而下为查询区 → 统计卡片 → 操作区 → 表格，统计卡片不得前置到查询区之上', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalled())
    const search = container.querySelector('.search-section') as HTMLElement
    const stats = container.querySelector('.merchant-ledger-stats') as HTMLElement
    const action = container.querySelector('.action-section') as HTMLElement
    const table = container.querySelector('.ant-table') as HTMLElement
    expect(search.compareDocumentPosition(stats) & 4).toBeTruthy()
    expect(stats.compareDocumentPosition(action) & 4).toBeTruthy()
    expect(action.compareDocumentPosition(table) & 4).toBeTruthy()
  })

  it('品牌默认「全部」：不带 brand 取数合并授权品牌，两张品牌总额卡 mFood 在前且不带币种单位', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(1))
    expect(api.fetchMerchantFinDetails).toHaveBeenCalledWith(expect.objectContaining({
      groupId: 'G1', brand: undefined, currencyCode: 'MOP', page: 1, size: 20,
      tradeFrom: dayjs().subtract(29, 'day').format('YYYY-MM-DD'), tradeTo: dayjs().format('YYYY-MM-DD'),
    }))
    expect(api.fetchFinAccountBalance).toHaveBeenCalledWith('G1', 'mFood')
    expect(api.fetchFinAccountBalance).toHaveBeenCalledWith('G1', 'flashBee')
    const tags = container.querySelectorAll('.merchant-ledger-stat [data-testid="brand-tag"]')
    expect(Array.from(tags).map(node => node.textContent)).toEqual(['mFood', 'flashBee'])
    const stats = within(container.querySelector('.merchant-ledger-stats') as HTMLElement)
    // mFood 总额卡与入账卡同值：用 getAllByText 避免多匹配歧义
    expect((await stats.findAllByText('1,000.00')).length).toBeGreaterThanOrEqual(2)
    expect(stats.getByText('49,041.93')).toBeInTheDocument()
    expect(stats.getByText('200.00')).toBeInTheDocument()
    // 币种单位与流水笔数卡彻底清除
    expect(container.textContent).not.toContain('MOP')
    expect(screen.queryByText('statFlowCount')).not.toBeInTheDocument()
    // 底部描述去除（仅支出卡保留消耗顺序口径，写在数字下方）；入賬標題帶（含贈送）
    expect(screen.queryByText('sharedWalletHint')).not.toBeInTheDocument()
    expect(screen.queryByText('statFilterHint')).not.toBeInTheDocument()
    expect(stats.getByText('statVirtualIn（giftIncluded）')).toBeInTheDocument()
    const orderHint = container.querySelector('.merchant-ledger-stat--danger em') as HTMLElement
    expect(orderHint.textContent).toBe('優先消耗實收充值，再消耗贈送額度')
    expect(orderHint.querySelector('.merchant-ledger-stat__order-keyword')?.textContent).toBe('優先')
    expect(orderHint.querySelector('.merchant-ledger-stat__order-keyword--then')?.textContent).toBe('再')
    expect(orderHint.querySelector('.merchant-ledger-stat__emphasis')?.textContent).toBe('實收充值')
  })

  it('切单品牌只查该品牌且只留该品牌总额卡；切回全部删除 URL brand 参数', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(1))
    openSelect(container, 1)
    fireEvent.click(await screen.findByText('mFood', { selector: '.ant-select-item-option-content' }))
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(2))
    expect(api.fetchMerchantFinDetails).toHaveBeenLastCalledWith(expect.objectContaining({ brand: 'mFood', page: 1 }))
    expect(screen.getByTestId('probe').textContent).toBe('/promotion-sales-config/credits?walletBrand=mFood')
    expect(container.querySelectorAll('.merchant-ledger-stat [data-testid="brand-tag"]').length).toBe(1)
    openSelect(container, 1)
    fireEvent.click(await screen.findByText('all', { selector: '.ant-select-item-option-content' }))
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(3))
    expect(api.fetchMerchantFinDetails).toHaveBeenLastCalledWith(expect.objectContaining({ brand: undefined }))
    expect(screen.getByTestId('probe').textContent).toBe('/promotion-sales-config/credits')
  })

  it('业务频道筛选服务端分页前过滤：字典标签进查询参数，重置清空', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(1))
    openSelect(container, 3)
    fireEvent.click(await screen.findByText('團購到店', { selector: '.ant-select-item-option-content' }))
    expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByText('search'))
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(2))
    expect(api.fetchMerchantFinDetails).toHaveBeenLastCalledWith(expect.objectContaining({ channel: '團購到店', page: 1 }))
    await userEvent.click(screen.getByText('reset'))
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(3))
    expect(api.fetchMerchantFinDetails).toHaveBeenLastCalledWith(expect.objectContaining({ channel: undefined }))
  })

  it('集團/門店雙行单元格 ID 在上名称在下，品牌走 BrandTag；内部字段列与勾选项彻底移除', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalled())
    const detailHeader = screen.getAllByText('colDetailId')[0].closest('th') as HTMLElement
    expect(detailHeader.className).toContain('merchant-fin-nowrap')
    // 第一列雙行是集團（JT000001/騰訊集團），第二列是門店（MD000009/澳門總店）
    const subs = container.querySelectorAll('.merchant-fin-cell__sub')
    expect(Array.from(subs).slice(0, 2).map(s => s.textContent)).toEqual(['JT000001', 'MD000009'])
    // Space vertical 每个子节点包一层 ant-space-item：名称在下一个 item 里
    expect(subs[0].closest('.ant-space-item')?.nextElementSibling?.textContent).toBe('騰訊集團')
    expect(subs[1].closest('.ant-space-item')?.nextElementSibling?.textContent).toBe('澳門總店')
    const brandTags = container.querySelectorAll('.ant-table-tbody [data-testid="brand-tag"]')
    expect(brandTags[0].textContent).toBe('flashBee')
    for (const key of ['colVirtualChange', 'colActualChange', 'colBatchNo', 'colFlowNo']) {
      expect(screen.queryByText(key)).not.toBeInTheDocument()
    }
    // 表头与查询区标签同名键会出现多处：用 getAllByText 断言存在
    expect(screen.getAllByText('colChangeAmount').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('colStoreIdName').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('colGroup').length).toBeGreaterThanOrEqual(2)
  })

  it('筛选草稿不立即取数，按「查询」后表格与统计卡片同时换口径', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(1))
    openSelect(container, 4)
    fireEvent.click(await screen.findByText('tradeTypeConsume', { selector: '.ant-select-item-option-content' }))
    expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(1)
    api.fetchMerchantFinDetails.mockResolvedValue(page([row(2, '消費', -200)], 1, 0, 200))
    await userEvent.click(screen.getByText('search'))
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(2))
    expect(api.fetchMerchantFinDetails).toHaveBeenLastCalledWith(expect.objectContaining({ tradeType: '消費', page: 1 }))
    expect(await screen.findByText('0.00')).toBeInTheDocument()
  })

  it('导出与表格同口径：btn-export 样式在操作区左侧，内容不含内部字段', async () => {
    renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalledTimes(1))
    const exportBtn = screen.getByText('export').closest('button') as HTMLElement
    expect(exportBtn.className).toContain('btn-export')
    expect(exportBtn.closest('.action-section-left')).toBeTruthy()
    await userEvent.click(exportBtn)
    await waitFor(() => expect(csv.downloadCsv).toHaveBeenCalledTimes(1))
    expect(api.fetchMerchantFinDetails).toHaveBeenLastCalledWith(expect.objectContaining({ groupId: 'G1', brand: undefined, page: 1, size: 2 }))
    const [fileName, content] = csv.downloadCsv.mock.calls[0] as [string, string]
    expect(fileName).toContain('balanceDetail')
    expect(content).toContain('D1')
    expect(content).toContain('澳門總店（MD000009）')
    expect(content).not.toContain('B1')
    expect(content).not.toContain('F1')
  })

  it('品牌总额接口失败显示「--」并给重试入口，不伪造零', async () => {
    api.fetchFinAccountBalance.mockResolvedValue(null)
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchFinAccountBalance).toHaveBeenCalledTimes(2))
    const stats = within(container.querySelector('.merchant-ledger-stats') as HTMLElement)
    expect(stats.getAllByText('--').length).toBeGreaterThanOrEqual(2)
    expect(stats.getAllByText('retry').length).toBe(2)
    expect(screen.queryByText('0.00')).not.toBeInTheDocument()
  })

  it('流水接口失败时统计卡片显示「--」并给重试入口，不伪造零', async () => {
    api.fetchMerchantFinDetails.mockRejectedValue(new Error('network'))
    renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalled())
    expect(await screen.findByText('loadFailed')).toBeInTheDocument()
    expect(screen.getAllByText('--').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('retry')).toBeInTheDocument()
  })

  /**
   * 实收／赠送剩余（2026-01-02 用户定版）：取「财务结算系统 > 账户余额」同一口径 ——
   * 实收剩余即实收余额，赠送剩余＝虚拟总额 − 实收；两数相加必须回到卡上的总额，
   * 否则说明与充值链路（虚拟充值 − 实收充值 = 赠送金额）脱钩。
   */
  it('品牌总额卡下方拆出实收剩余与赠送剩余，两数相加等于总额', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchFinAccountBalance).toHaveBeenCalledWith('G1', 'flashBee'))
    const cards = Array.from(container.querySelectorAll('.merchant-ledger-stat--brand'))
    expect(cards).toHaveLength(2)
    const readCard = (card: Element) => ({
      total: card.querySelector('.merchant-ledger-stat__head + b')?.textContent ?? '',
      split: Array.from(card.querySelectorAll('.merchant-ledger-stat__split-item')).map(item => ({
        label: item.querySelector('i')?.textContent,
        value: item.querySelector('b')?.textContent,
      })),
    })
    expect(readCard(cards[0])).toEqual({
      total: '1,000.00',
      split: [{ label: 'actualRemaining', value: '600.00' }, { label: 'giftRemaining', value: '400.00' }],
    })
    expect(readCard(cards[1])).toEqual({
      total: '49,041.93',
      split: [{ label: 'actualRemaining', value: '30,000.00' }, { label: 'giftRemaining', value: '19,041.93' }],
    })
    // 口径必须可对商户解释：每张品牌卡各挂一个说明入口（长文本走 HelpPopover，不用 Tooltip）
    expect(container.querySelectorAll('.merchant-ledger-stat--brand [aria-label="remainingSplitHelpTitle"]')).toHaveLength(2)
  })

  /** 旧后端未下发实收字段：如实显示 --，不得把「取不到」当成 0 实收／全额赠送 */
  it('余额缺实收字段时拆分显示 --，不影响总额呈现', async () => {
    api.fetchFinAccountBalance.mockResolvedValue({ groupId: 'G1', brand: 'mFood', exists: true, virtualBalance: 1000, status: 'normal' })
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchFinAccountBalance).toHaveBeenCalled())
    const cards = Array.from(container.querySelectorAll('.merchant-ledger-stat--brand'))
    expect(cards).toHaveLength(2)
    cards.forEach(card => {
      expect(card.querySelector('.merchant-ledger-stat__head + b')?.textContent).toBe('1,000.00')
      expect(Array.from(card.querySelectorAll('.merchant-ledger-stat__split-item b')).map(node => node.textContent)).toEqual(['--', '--'])
    })
  })
})