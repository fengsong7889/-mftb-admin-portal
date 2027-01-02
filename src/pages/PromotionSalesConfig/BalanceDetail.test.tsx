/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { readFileSync } from 'node:fs'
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

/** 分品牌汇总行（服务端 GROUP BY brand 的结果形状） */
interface BrandRowFixture {
  brand: string
  virtualIn: number
  actualIn?: number
  virtualOut: number
  actualOut?: number
}

/**
 * 汇总 fixture：给了 brandRows 就同时回 actualIn/actualOut/byBrand（总额由各行累加，
 * 与后端同一条聚合 SQL 一致）；不给则模拟旧后端只回总额——拆分行必须显示 --。
 */
const page = (records: ReturnType<typeof row>[], total: number, virtualIn: number, virtualOut: number, brandRows?: BrandRowFixture[]) => ({
  records,
  total,
  summary: brandRows
    ? {
      count: total, virtualIn, virtualOut, byBrand: brandRows,
      actualIn: brandRows.reduce((sum, item) => sum + (item.actualIn ?? 0), 0),
      actualOut: brandRows.reduce((sum, item) => sum + (item.actualOut ?? 0), 0),
    }
    : { count: total, virtualIn, virtualOut },
})

/** 默认分品牌流水：mFood 入賬 1,000（實收 600）/ 支出 200（實收 120）；flashBee 本区间无流水 */
const BRAND_ROWS: BrandRowFixture[] = [
  { brand: 'mFood', virtualIn: 1000, actualIn: 600, virtualOut: 200, actualOut: 120 },
  { brand: 'flashBee', virtualIn: 0, actualIn: 0, virtualOut: 0, actualOut: 0 },
]

/** 拆分行读数：「纯文字品牌名 : 实收/赠送」，与组件里的 __brand-line 结构对应 */
const readSplitLines = (card: Element) => Array.from(card.querySelectorAll('.merchant-ledger-stat__brand-line')).map(line => (
  `${line.querySelector('.merchant-ledger-stat__brand-name')?.textContent ?? ''}:`
  + Array.from(line.querySelectorAll('.merchant-ledger-stat__pair b')).map(node => node.textContent).join('/')
))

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
  api.fetchMerchantFinDetails.mockResolvedValue(page([row(1, '充值', 1000), row(2, '消費', -200)], 2, 1000, 200, BRAND_ROWS))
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
    // 品牌标签只数总额卡（入账/支出卡的分品牌行是流水口径，不计入本断言）
    const tags = container.querySelectorAll('.merchant-ledger-stat--brand [data-testid="brand-tag"]')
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
    // 四张卡的括号统一半角、括号内容统一走 __hint 小字（用户定版：含赠送也要跟着缩）
    const inflowTitle = container.querySelector('.merchant-ledger-stat--success .merchant-ledger-stat__title') as HTMLElement
    expect(inflowTitle.textContent).toBe('statVirtualIn(giftIncluded)')
    expect(container.querySelectorAll('.merchant-ledger-stat__title')).toHaveLength(4)
    // 「(含贈送)」走独立强调标签（三张卡），长口径说明仍走 __hint（仅支出卡）
    expect(container.querySelectorAll('.merchant-ledger-stat__gift-flag')).toHaveLength(3)
    expect(container.querySelectorAll('.merchant-ledger-stat__title .merchant-ledger-stat__hint')).toHaveLength(1)
    container.querySelectorAll('.merchant-ledger-stat__title').forEach(title => {
      expect(title.textContent).not.toContain('（')
    })
    expect(container.querySelector('.merchant-ledger-stat--brand .merchant-ledger-stat__head')?.textContent)
      .toBe('mFoodvirtualPromo(giftIncluded)')
    // 消耗顺序口径已收进标题括号（用户定版），不再占数字下方一行
    const orderHint = container.querySelector('.merchant-ledger-stat__title.is-hinted') as HTMLElement
    expect(orderHint.textContent).toBe('statVirtualOut(優先消耗實收充值，再消耗贈送額度)')
    expect(container.querySelectorAll('.merchant-ledger-stat--danger em')).toHaveLength(0)
    // 标题一律单行：nowrap + 括号内小字随视口缩放 + 栅格最小列宽 320px（挤不下先减列而不是折行）
    // jsdom 不算布局，所以 DOM 结构与样式表声明要两侧同时钉住
    expect(orderHint.querySelector('.merchant-ledger-stat__hint')).not.toBeNull()
    const ledgerCss = readFileSync('src/pages/PromotionSalesConfig/LedgerStats.css', 'utf8')
    const titleRule = ledgerCss.match(/\.merchant-ledger-stat \.merchant-ledger-stat__title \{([^}]*)\}/)?.[1] ?? ''
    expect(titleRule).toMatch('font-size: 12px')
    expect(titleRule).toMatch('white-space: nowrap')
    const dangerTitle = ledgerCss.match(/\.merchant-ledger-stat \.merchant-ledger-stat__title\.is-hinted \{([^}]*)\}/)?.[1] ?? ''
    // 标题已 nowrap，再留 flex-wrap 等于两个机制互斥（实际靠不上），必须不再开启
    expect(dangerTitle).not.toMatch('flex-wrap')
    expect(ledgerCss).toMatch(/__hint \{ display: inline; font-size: clamp\(9\.5px, 0\.8vw, 11px\); \}/)
    // 全局 span 规则是 display:block，不显式写 inline 会把「(含贈送)」顶到第二行（用户实测反馈）
    expect(ledgerCss).toMatch(/\.merchant-ledger-stat span \{ display: block/)
    // 只有推廣金明細页改用 flex 权重分配（支出卡 grow 最大），保障 14 寸笔记本四张一排；
    // 赠送明细/权重分明细页共用的 .merchant-ledger-stats 仍是原来的等分栅格
    expect(container.querySelector('.merchant-ledger-stats')?.className).toContain('merchant-ledger-stats--wallet')
    const walletRow = ledgerCss.match(/\.merchant-ledger-stats--wallet \{([^}]*)\}/)?.[1] ?? ''
    expect(walletRow).toMatch('display: flex')
    expect(walletRow).toMatch('flex-wrap: wrap')
    expect(ledgerCss).toMatch(/\.merchant-ledger-stats--wallet \.merchant-ledger-stat \{ flex: 1 1 220px; min-width: 0; padding: 12px 14px; \}/)
    expect(ledgerCss).toMatch(/\.merchant-ledger-stats--wallet \.merchant-ledger-stat--danger \{ flex-grow: 1\.8; \}/)
    expect(ledgerCss).not.toMatch(/--wallet \{ grid-template-columns/)
    expect(ledgerCss).toMatch(/\.merchant-ledger-stats \{[\s\S]*?minmax\(240px, 1fr\)/)
    // 列头只写一次标签，行内不再重复；列宽用定宽保证两行右缘齐平
    expect(ledgerCss).toMatch(/__legend \{ display: flex; justify-content: flex-end; gap: 6px; margin-top: 6px; \}/)
    expect(ledgerCss).toMatch(/__legend i \{[^}]*width: 62px;[^}]*text-align: right;/)
    expect(ledgerCss).toMatch(/__brand-name \{[^}]*width: 40px;[^}]*text-align: right;/)
    expect(ledgerCss).toMatch(/__pair b \{[^}]*width: 62px;[^}]*text-align: right;/)
    expect(ledgerCss).not.toMatch(/__pair i \{/)
    // 括号必须包含在强调段内（而不是留在 12px 标题层），否则括号会比内部文字大一号
    expect(inflowTitle.querySelector('.merchant-ledger-stat__gift-flag')?.textContent).toBe('(giftIncluded)')
    // 强调声明：品牌橙加粗 + 透底描边（不填底色，否则在橙/绿卡底上糊成一块），且必须显式 inline
    const giftFlag = ledgerCss.match(/__gift-flag \{([^}]*)\}/)?.[1] ?? ''
    expect(giftFlag).toMatch('display: inline')
    expect(giftFlag).toMatch('color: var(--brand-deep)')
    expect(giftFlag).toMatch('border: 1px solid var(--brand-border)')
    expect(giftFlag).toMatch('font-weight: 600')
    expect(giftFlag).not.toMatch('background:')
    expect(giftFlag).not.toMatch(/#[0-9a-fA-F]{3,6}|rgba?\(/)
    // 选器必须走独立修饰类：不能命中同 CSS 下赠送/权重分页面的卡片，也不能连品牌拆分行一起居中
    expect(ledgerCss).not.toMatch(/\.merchant-ledger-stat > span/)
    expect(ledgerCss).not.toMatch(/\.merchant-ledger-stat--danger > span/)
    // 列对齐声明：品牌名与数字定宽右对齐（「閃蜂」两字与 mFood 右缘齐平，行首不左错位）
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
    expect(container.querySelectorAll('.merchant-ledger-stat--brand [data-testid="brand-tag"]').length).toBe(1)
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
    // 钱包取不到时品牌卡不得出现 0.00（入賬/支出卡的 flashBee 零流水行属真实 0，不在此列）
    container.querySelectorAll('.merchant-ledger-stat--brand').forEach(card => {
      expect(card.textContent).not.toContain('0.00')
    })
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

  /**
   * 筛选区间入账卡按品牌各拆一行实收／赠送（与品牌总额卡同一 splitActualGift 口径）：
   * 列头只写一次标签，品牌行只放数字（行宽收到 ~176px 才能四张一排）；
   * 每品牌「实收 + 赠送」回到该品牌入賬，不另加合计行（卡片大数字已是合计）。
   */
  it('筛选区间入账卡按品牌拆实收到账与赠送到账，不单加合计行', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalled())
    const card = container.querySelector('.merchant-ledger-stat--success') as HTMLElement
    expect(card.querySelector('b')?.textContent).toBe('1,000.00')
    expect(Array.from(card.querySelectorAll('.merchant-ledger-stat__legend i')).map(node => node.textContent))
      .toEqual(['actualInflow', 'giftInflow'])
    expect(readSplitLines(card)).toEqual([
      'mFood:600.00/400.00',
      '閃蜂:0.00/0.00',
    ])
    // 两行品牌名用纯文字，不再挂 BrandTag 胶囊；也不另加合计行
    expect(card.querySelectorAll('[data-testid="brand-tag"]')).toHaveLength(0)
    expect(card.querySelectorAll('.merchant-ledger-stat__brands')).toHaveLength(1)
  })

  /** 支出卡同样拆品牌：实收扣减 + 赠送扣减 = 该品牌支出，回到卡片总额 */
  it('筛选区间支出卡按品牌拆实收扣减与赠送扣减', async () => {
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalled())
    const card = container.querySelector('.merchant-ledger-stat--danger') as HTMLElement
    expect(card.querySelector('b')?.textContent).toBe('200.00')
    expect(Array.from(card.querySelectorAll('.merchant-ledger-stat__legend i')).map(node => node.textContent))
      .toEqual(['actualDeduct', 'giftDeduct'])
    expect(readSplitLines(card)).toEqual([
      'mFood:120.00/80.00',
      '閃蜂:0.00/0.00',
    ])
  })

  /** 单品牌口径下服务端只回该品牌行，拆分行也只剩一行 */
  it('选定单品牌时只留该品牌拆分行', async () => {
    api.fetchMerchantFinDetails.mockResolvedValue(page([row(1, '充值', 1000), row(2, '消費', -200)], 2, 1000, 200, [BRAND_ROWS[0]]))
    renderDetail('/promotion-sales-config/credits?walletBrand=mFood')
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalled())
    const card = document.querySelector('.merchant-ledger-stat--success') as HTMLElement
    expect(readSplitLines(card)).toEqual(['mFood:600.00/400.00'])
  })

  /** 旧后端未回 byBrand 与 actualIn：每行如实显示 --，不影响入账/支出总额 */
  it('入账缺分品牌实收字段时拆分为 --，不影响总额', async () => {
    api.fetchMerchantFinDetails.mockResolvedValue(page([row(1, '充值', 1000)], 1, 1000, 200))
    const { container } = renderDetail()
    await waitFor(() => expect(api.fetchMerchantFinDetails).toHaveBeenCalled())
    const inflow = container.querySelector('.merchant-ledger-stat--success') as HTMLElement
    expect(inflow.querySelector('b')?.textContent).toBe('1,000.00')
    expect(readSplitLines(inflow)).toEqual(['mFood:--/--', '閃蜂:--/--'])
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