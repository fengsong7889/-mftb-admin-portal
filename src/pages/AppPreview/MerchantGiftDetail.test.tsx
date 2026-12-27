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

function consumeRecord() {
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
    await waitFor(() => expect(api.consume).toHaveBeenCalledWith(expect.objectContaining({
      storeId: 7,
      tradeType: 'ad_purchase',
    })))

    const totals = [...document.querySelectorAll('.ap-gd-total b')].map((node) => node.textContent)
    expect(totals[0]).toContain('5')
    expect(totals[1]).toContain('0')
    expect(screen.getByText('即將到期')).toBeInTheDocument()
    expect(screen.getByText('+5 天')).toBeInTheDocument()
    expect(screen.getByText('推廣測試訂單')).toBeInTheDocument()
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
    const dialog = screen.getByRole('dialog', { name: '篩選贈送明細' })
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

  it('到账明细只展示商家关注的到账、到期与赠送编号', async () => {
    const { container } = render(<MerchantGiftDetail storeId={7} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-bd-row')).toHaveLength(2))
    const incomingRow = [...container.querySelectorAll('.ap-bd-row')]
      .find((row) => row.querySelector('.ap-bd-title')?.textContent === '人氣商家') as HTMLElement

    expect(incomingRow.querySelector('.ap-bd-detail')?.textContent).toContain('GIFT-001')
    expect(incomingRow.querySelector('.ap-bd-detail')?.textContent).toContain(TODAY.replaceAll('-', '/'))
    expect(incomingRow.querySelector('.ap-bd-detail')?.textContent).toContain(SOON.replaceAll('-', '/'))
    expect(incomingRow.querySelectorAll('.ap-bd-detail > div')).toHaveLength(3)
  })
})
