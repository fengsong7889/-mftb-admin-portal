/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import dayjs from 'dayjs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import zhTW from '@/i18n/locales/zh-TW.json'
import MerchantGiftDetail from './MerchantGiftDetail'

const api = vi.hoisted(() => ({
  availableSummary: vi.fn(),
  recordsByStore: vi.fn(),
  consume: vi.fn(),
}))

const AD_TYPE_NAMES: Record<number, string> = {
  [AlgorithmType.NEW_STORE_AD]: '新店廣告',
  [AlgorithmType.HOT_REVIVE_AD]: '盤活復蘇',
  [AlgorithmType.POPULAR_MERCHANT_KA]: '人氣商家',
  [AlgorithmType.GOLDEN_SIGNBOARD]: '金字招牌',
  [AlgorithmType.TRAFFIC_AD]: '投流廣告',
}

function resolveValue(source: unknown, parts: string[]): unknown {
  return parts.reduce<unknown>((value, part) => (
    value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined
  ), source)
}

function translate(key: string, namespace: string | string[], options?: Record<string, unknown>) {
  const requested = options?.ns
  const namespaces = typeof requested === 'string' ? [requested]
    : Array.isArray(requested) ? requested
      : Array.isArray(namespace) ? namespace : [namespace]
  let value: unknown
  for (const current of namespaces) {
    const parts = current === 'translation' ? key.split('.') : [current, ...key.split('.')]
    value = resolveValue(zhTW, parts)
    if (typeof value === 'string') break
  }
  if (typeof value !== 'string') return key
  return Object.entries(options ?? {}).reduce((text, [name, replacement]) => (
    text.replaceAll(`{{${name}}}`, String(replacement ?? ''))
  ), value)
}

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', initReactI18next: () => undefined },
  useTranslation: (namespace?: string | string[]) => ({
    t: (key: string, options?: Record<string, unknown>) => translate(key, namespace ?? 'translation', options),
  }),
}))
vi.mock('@/api/gift', () => ({
  fetchGiftAvailableSummary: api.availableSummary,
  fetchGiftRecordsByStore: api.recordsByStore,
  fetchGiftConsume: api.consume,
}))
vi.mock('@/hooks/useSystemRules', () => ({
  getSystemRuleValue: () => 15,
}))
vi.mock('./adCatalog', () => ({
  adTypeName: (type: number) => AD_TYPE_NAMES[type] ?? String(type),
}))
vi.mock('./MerchantDateRangeSheet', () => ({
  default: ({ onConfirm }: { onConfirm: (from: string, to: string) => void }) => (
    <button type="button" data-testid="date-sheet" onClick={() => onConfirm('2025-01-01', '2025-01-31')}>選擇模擬日期</button>
  ),
}))

const TODAY = dayjs().format('YYYY-MM-DD')
const SOON = dayjs().add(10, 'day').format('YYYY-MM-DD')

function incomingRecord() {
  return {
    id: 101,
    giftId: 'GIFT-001',
    storeId: 7,
    adType: 'popular_merchant',
    totalDays: 5,
    usedDays: 2,
    remainingDays: 3,
    giftDate: TODAY,
    expireDate: SOON,
    status: 1,
  }
}

function consumeRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 201,
    giftId: 'GIFT-001',
    storeId: 7,
    adType: 'popular_merchant',
    tradeType: 'ad_purchase',
    algorithmName: '推廣測試訂單',
    balanceChange: -2,
    changeDate: TODAY,
    orderNo: 'AD-20261226-001',
    remainingDays: 3,
    ...overrides,
  }
}

describe('MerchantGiftDetail 赠送账户与明细筛选', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.availableSummary.mockResolvedValue({
      totalDays: 5,
      totalExposures: 0,
      items: [{ adType: 'popular_merchant', available: 5, unit: 'day' }],
    })
    api.recordsByStore.mockImplementation(({ adType }: { adType: string }) => (
      Promise.resolve(adType === 'popular_merchant' ? [incomingRecord()] : [])
    ))
    api.consume.mockResolvedValue({ records: [consumeRecord()], total: 1 })
  })

  it('顶部展示天数与曝光次数，曝光为零时显示 0', async () => {
    render(<MerchantGiftDetail storeId={7} />)
    await screen.findByText('可用贈送')
    await waitFor(() => expect(api.consume).toHaveBeenCalledWith(expect.objectContaining({ storeId: 7 })))
    expect(api.consume.mock.calls[0]?.[0]?.tradeType).toBeUndefined()
    expect(api.consume.mock.calls[0]?.[0]?.tradeTypes).toBeUndefined()

    const totals = [...document.querySelectorAll('.ap-gd-total b')].map((node) => node.textContent)
    expect(totals[0]).toContain('5')
    expect(totals[1]).toContain('0')
    expect(screen.getByText('即將到期')).toBeInTheDocument()
    expect(screen.getByText('+5 天')).toBeInTheDocument()
    expect(screen.getByText('推廣測試訂單')).toBeInTheDocument()
  })

  it('团购入口（businessType=2）三处取数都带业务，且只查团购在售的广告类型', async () => {
    render(<MerchantGiftDetail storeId={7} businessType={2} />)
    await screen.findByText('可用贈送')

    // 可用赠送汇总、逐笔到账、消费流水必须全部按业务取数：否则「到店商户通」会报出外卖侧的额度
    expect(api.availableSummary).toHaveBeenCalledWith(7, 2)
    await waitFor(() => expect(api.recordsByStore).toHaveBeenCalled())
    const queriedAdTypes = api.recordsByStore.mock.calls.map(([params]) => params.adType)
    expect(queriedAdTypes).toEqual(expect.arrayContaining(['popular_merchant', 'traffic_ad']))
    expect(queriedAdTypes).toHaveLength(2)
    expect(api.recordsByStore.mock.calls.every(([params]) => params.businessType === 2)).toBe(true)
    await waitFor(() => expect(api.consume).toHaveBeenCalledWith(expect.objectContaining({ storeId: 7, businessType: 2 })))
  })

  it('点击广告账户只展示该账户明细，再次点击恢复全部', async () => {
    render(<MerchantGiftDetail storeId={7} />)
    const traffic = await screen.findByRole('tab', { name: /投流廣告/ })
    await waitFor(() => expect(document.querySelectorAll('.ap-bd-row')).toHaveLength(2))

    fireEvent.click(traffic)
    expect(traffic).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('button', { name: '查看全部' })).toBeInTheDocument()
    await waitFor(() => expect(api.consume).toHaveBeenLastCalledWith(expect.objectContaining({ adType: 'traffic_ad' })))
    expect(document.querySelectorAll('.ap-bd-row')).toHaveLength(0)

    fireEvent.click(traffic)
    expect(traffic).toHaveAttribute('aria-selected', 'false')
    await waitFor(() => expect(document.querySelectorAll('.ap-bd-row')).toHaveLength(2))
  })

  it('筛选面板可同步快捷区选择并自定义日期', async () => {
    render(<MerchantGiftDetail storeId={7} />)
    await waitFor(() => expect(document.querySelectorAll('.ap-bd-row')).toHaveLength(2))

    fireEvent.click(screen.getByRole('button', { name: /篩\s*選/ }))
    const dialog = screen.getByRole('dialog', { name: '篩選額度明細' })
    expect(within(dialog).getByText('明細類型')).toBeInTheDocument()
    expect(within(dialog).getByText('廣告類型')).toBeInTheDocument()
    expect(within(dialog).getByText('交易日期')).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('tab', { name: '自定義' }))
    const dateTrigger = dialog.querySelector<HTMLButtonElement>('.ap-fin-custom-date-trigger')
    expect(dateTrigger).not.toBeNull()
    fireEvent.click(dateTrigger as HTMLButtonElement)
    fireEvent.click(await screen.findByTestId('date-sheet'))
    fireEvent.click(within(dialog).getByRole('button', { name: /確\s*定/ }))

    await waitFor(() => expect(api.consume).toHaveBeenLastCalledWith(expect.objectContaining({
      startDate: '2025-01-01',
      endDate: '2025-01-31',
    })))
    await waitFor(() => expect(document.querySelectorAll('.ap-bd-row')).toHaveLength(0))
  })

  it.each([
    ['消費', 'ad_purchase', undefined],
    ['扣除', 'manual_deduct', undefined],
    ['過期', 'auto_expire', undefined],
    ['退回', undefined, 'ad_refund_restore,ad_refund'],
  ] as const)('快捷筛选 %s 传递对应交易类型条件', async (label, tradeType, tradeTypes) => {
    render(<MerchantGiftDetail storeId={7} />)
    const chip = await screen.findByRole('tab', { name: label })
    fireEvent.click(chip)
    await waitFor(() => expect(api.consume).toHaveBeenLastCalledWith(expect.objectContaining({
      storeId: 7,
      tradeType,
      tradeTypes,
    })))
  })

  it('筛选面板展示全部六类明细类型', async () => {
    render(<MerchantGiftDetail storeId={7} />)
    await waitFor(() => expect(document.querySelectorAll('.ap-bd-row')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: /篩\s*選/ }))
    const dialog = screen.getByRole('dialog', { name: '篩選額度明細' })
    const typeSection = within(dialog).getByText('明細類型').parentElement as HTMLElement
    for (const label of ['全部', '贈送', '消費', '扣除', '過期', '退回']) {
      expect(within(typeSection).getByRole('button', { name: label })).toBeInTheDocument()
    }
  })

  it('展示消费、手动扣除、过期、退回四类流水标签与金额方向', async () => {
    api.consume.mockResolvedValue({
      records: [
        consumeRecord(),
        consumeRecord({ id: 202, tradeType: 'manual_deduct', balanceChange: -3, algorithmName: '手動扣除', remark: '手動扣除測試' }),
        consumeRecord({ id: 203, tradeType: 'auto_expire', balanceChange: -5, algorithmName: '過期批次', remark: '過期失效' }),
        consumeRecord({ id: 204, tradeType: 'ad_refund_restore', balanceChange: 1, algorithmName: '退款回補', orderNo: 'REFUND-1' }),
      ],
      total: 4,
    })
    const { container } = render(<MerchantGiftDetail storeId={7} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-bd-row')).toHaveLength(5))

    expect(container.querySelector('.ap-ledger-tag.is-in')?.textContent).toBe('贈送')
    expect(container.querySelector('.ap-ledger-tag.is-consume')?.textContent).toBe('消費')
    expect(container.querySelector('.ap-ledger-tag.is-deduct')?.textContent).toBe('扣除')
    expect(container.querySelector('.ap-ledger-tag.is-expire')?.textContent).toBe('過期')
    expect(container.querySelector('.ap-ledger-tag.is-refund')?.textContent).toBe('退回')
    expect(screen.getByText('-2 天')).toBeInTheDocument()
    expect(screen.getByText('-3 天')).toBeInTheDocument()
    expect(screen.getByText('-5 天')).toBeInTheDocument()
    expect(screen.getByText('+1 天')).toBeInTheDocument()
    const deductRow = container.querySelector('.ap-ledger-tag.is-deduct')?.closest('.ap-bd-row') as HTMLElement
    const detailText = deductRow.querySelector('.ap-bd-detail')?.textContent ?? ''
    expect(detailText).toContain('贈送編號')
    expect(detailText).toContain('廣告類型')
    expect(detailText).toContain('變動時間')
    expect(deductRow.querySelectorAll('.ap-bd-detail > div')).toHaveLength(3)
    expect(detailText).not.toContain('訂單編號')
    expect(detailText).not.toContain('備註')
    expect(detailText).not.toContain('變動後餘額')
  })

  it('到账明细只展示商家关注的到账、到期与赠送编号', async () => {
    const { container } = render(<MerchantGiftDetail storeId={7} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-bd-row')).toHaveLength(2))
    const incomingRow = [...container.querySelectorAll('.ap-bd-row')]
      .find((row) => row.querySelector('.ap-bd-title')?.textContent === '人氣商家') as HTMLElement

    expect(incomingRow.querySelector('.ap-bd-detail')?.textContent).toContain('GIFT-001')
    expect(incomingRow.querySelector('.ap-bd-detail')?.textContent).toContain(TODAY.replaceAll('-', '/'))
    expect(incomingRow.querySelector('.ap-bd-detail')?.textContent).toContain(SOON.replaceAll('-', '/'))
    expect(incomingRow.querySelectorAll('.ap-bd-detail > div')).toHaveLength(3)
    expect(incomingRow.querySelector('.ap-bd-detail > div dt')?.textContent).toBe('贈送編號')
  })

  it('已过期的到账记录不再叠加已过期标签，避免与过期流水误导', async () => {
    const expiredDay = dayjs().subtract(1, 'day').format('YYYY-MM-DD')
    api.recordsByStore.mockImplementation(({ adType }: { adType: string }) => (
      Promise.resolve(adType === 'popular_merchant'
        ? [{ ...incomingRecord(), expireDate: expiredDay }]
        : [])
    ))
    const { container } = render(<MerchantGiftDetail storeId={7} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-bd-row')).toHaveLength(2))
    expect(screen.queryByText('已過期')).not.toBeInTheDocument()
    const incomingRow = [...container.querySelectorAll('.ap-bd-row')]
      .find((row) => row.querySelector('.ap-bd-title')?.textContent === '人氣商家') as HTMLElement
    expect(incomingRow.querySelector('.ap-bd-summary')?.textContent).toContain('贈送')
  })
})
