/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import zhTW from '@/i18n/locales/zh-TW.json'
import MerchantBalanceDetail from './MerchantBalanceDetail'

const api = vi.hoisted(() => ({
  balance: vi.fn(),
  details: vi.fn(),
}))

const AD_TYPE_NAMES: Record<number, string> = {
  [AlgorithmType.INVINCIBLE_STAR]: '無敵星星',
  [AlgorithmType.HOT_REVIVE_AD]: '盤活復蘇',
  [AlgorithmType.NEW_STORE_AD]: '新店廣告',
  [AlgorithmType.POPULAR_MERCHANT_KA]: '人氣商家',
  [AlgorithmType.TRAFFIC_AD]: '投流廣告',
  [AlgorithmType.GOLDEN_SIGNBOARD]: '金字招牌',
}

function resolveValue(source: unknown, parts: string[]): unknown {
  return parts.reduce<unknown>((value, part) => (
    value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined
  ), source)
}

function translate(key: string, options?: Record<string, unknown>) {
  const value = resolveValue(zhTW, key.split('.'))
  if (typeof value !== 'string') return key
  return Object.entries(options ?? {}).reduce((text, [name, replacement]) => (
    text.replaceAll(`{{${name}}}`, String(replacement ?? ''))
  ), value)
}

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', initReactI18next: () => undefined },
  useTranslation: () => ({
    t: translate,
    i18n: {
      options: { resources: {} },
      languages: ['zh-TW'],
      getResource: () => undefined,
    },
  }),
}))
vi.mock('@/api/finance', async () => ({
  // 保留真实 splitWalletBalance：账户屏的实收/赠送拆分必须跑真实口径
  ...(await vi.importActual<typeof import('@/api/finance')>('@/api/finance')),
  fetchFinAccountBalance: api.balance,
  fetchFinDetails: api.details,
}))
vi.mock('./merchantContext', () => ({
  useMerchant: () => ({ brand: 'shanfeng' }),
}))
vi.mock('./adCatalog', () => ({
  PURCHASABLE_TYPES: [
    AlgorithmType.INVINCIBLE_STAR,
    AlgorithmType.HOT_REVIVE_AD,
    AlgorithmType.NEW_STORE_AD,
    AlgorithmType.POPULAR_MERCHANT_KA,
    AlgorithmType.TRAFFIC_AD,
    AlgorithmType.GOLDEN_SIGNBOARD,
  ],
  adTypeName: (type: number) => AD_TYPE_NAMES[type] ?? String(type),
}))
vi.mock('./MerchantDateRangeSheet', () => ({
  default: ({ onConfirm }: { onConfirm: (from: string, to: string) => void }) => (
    <button type="button" data-testid="date-sheet" onClick={() => onConfirm('2026-01-01', '2026-01-31')}>選擇模擬日期</button>
  ),
}))

describe('MerchantBalanceDetail 筛选参数', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.balance.mockResolvedValue({ virtualBalance: 1000, actualBalance: 600 })
    api.details.mockResolvedValue({
      records: [{
        id: 1,
        detailId: 'MX001',
        groupId: 'G1',
        groupName: '測試集團',
        brand: 'flashBee',
        storeId: 'S1',
        storeName: '測試門店',
        channel: '外賣',
        tradeType: '扣款',
        changeType: '消費扣款',
        tradeTime: '2026-12-26 10:00:00',
        virtualChange: -100,
        actualChange: null,
        batchNo: '--',
        flowNo: 'DD001',
        bd: '--',
        remark: '',
      }],
      total: 1,
    })
  })

  /** 账户屏总额下方必须同时告知实收/赠送剩余（与「财务结算系统 > 账户余额」两列同源） */
  it('账户屏 Hero 下方拆出实收剩余与赠送剩余', async () => {
    render(<MerchantBalanceDetail groupCode="G1" />)
    await waitFor(() => expect(api.balance).toHaveBeenCalled())
    const account = (await screen.findByText('虛擬推廣金')).closest('.ap-promo-account') as HTMLElement
    expect(Array.from(account.querySelectorAll('.ap-promo-hero-split-item')).map(item => (
      `${item.querySelector('i')?.textContent}:${item.querySelector('b')?.textContent}`
    ))).toEqual(['實收剩餘:600.00', '贈送剩餘:400.00'])
  })

  it('推广金广告类型筛选不包含仅使用赠送天数的新店广告', async () => {
    render(<MerchantBalanceDetail groupCode="G1" />)
    fireEvent.click(await screen.findByRole('button', { name: /篩\s*選/ }))
    const dialog = screen.getByRole('dialog', { name: '篩選交易記錄' })

    expect(within(dialog).getByText('無敵星星')).toBeInTheDocument()
    expect(within(dialog).getByText('盤活復蘇')).toBeInTheDocument()
    expect(within(dialog).queryByText('新店廣告')).not.toBeInTheDocument()
  })

  it('选择消费扣款后强制查询扣款流水并传递扣款方式', async () => {
    render(<MerchantBalanceDetail groupCode="G1" />)
    await waitFor(() => expect(api.details).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /篩\s*選/ }))
    const dialog = screen.getByRole('dialog', { name: '篩選交易記錄' })

    fireEvent.click(within(dialog).getByRole('button', { name: '消費扣款' }))
    fireEvent.click(within(dialog).getByRole('button', { name: /確\s*定/ }))

    await waitFor(() => expect(api.details).toHaveBeenLastCalledWith(expect.objectContaining({
      groupId: 'G1',
      brand: 'flashBee',
      tradeType: '扣款',
      deductMethod: 'consume',
    })))
  })

  it('快捷交易类型切换会清除不适用的广告类型与扣款方式', async () => {
    render(<MerchantBalanceDetail groupCode="G1" />)
    await waitFor(() => expect(api.details).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /篩\s*選/ }))
    const dialog = screen.getByRole('dialog', { name: '篩選交易記錄' })
    fireEvent.click(within(dialog).getByRole('button', { name: '消費扣款' }))
    fireEvent.click(within(dialog).getByRole('button', { name: /確\s*定/ }))

    fireEvent.click(screen.getByRole('tab', { name: /充\s*值/ }))
    await waitFor(() => expect(api.details).toHaveBeenLastCalledWith(expect.objectContaining({
      tradeType: '充值',
    })))
    const latest = api.details.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(latest.deductMethod).toBeUndefined()
    expect(latest.changeType).toBeUndefined()
  })
})
