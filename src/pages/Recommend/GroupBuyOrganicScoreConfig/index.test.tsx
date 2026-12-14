/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GroupBuyOrganicScoreConfig from './index'
import { GROUP_BUY_ORGANIC_RULES, mergeGroupBuyOrganicRules } from './catalog'
import { ScoreDimension } from '../organicTrafficConfig'
import { ServiceStatus } from '@mftb/contracts/recommendConstants'

// 用真实 zh-TW 文案渲染：既验证 t() 确实接到了语言包，也让断言读得懂而不是一串 key
type LocaleNode = string | { [key: string]: LocaleNode }
vi.mock('react-i18next', async () => {
  const zh = (await import('@/i18n/locales/zh-TW.json')).default as unknown as LocaleNode
  const resolve = (key: string, vars?: Record<string, unknown>): string => {
    const node = key.split('.').reduce<LocaleNode | undefined>((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), zh)
    const text = typeof node === 'string' ? node : key
    return vars ? text.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(vars[name] ?? '')) : text
  }
  return { useTranslation: () => ({ t: resolve }) }
})
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  message: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() },
}))
// 活動加分的候選來自算法庫列表：本測試只關心計分項本身，不依賴接口
vi.mock('@/api/adPromotion', () => ({ fetchAdAlgorithms: vi.fn().mockResolvedValue({ records: [] }) }))

/** 受控外殼：把草稿回灌給組件，貼近算法頁面的真實接線 */
function Harness({ initial = {}, onChange, readOnly = false }: {
  initial?: Record<string, unknown>
  onChange?: (next: Record<string, unknown>) => void
  readOnly?: boolean
}) {
  const [value, setValue] = useState<Record<string, unknown>>(initial)
  return (
    <ConfigProvider theme={{ token: { motion: false } }}>
      <GroupBuyOrganicScoreConfig readOnly={readOnly} value={value}
        onChange={next => { setValue(next); onChange?.(next) }} />
    </ConfigProvider>
  )
}

type DraftChange = (next: Record<string, unknown>) => void

const mount = (props: Omit<Parameters<typeof Harness>[0], 'onChange'> = {}) => {
  const onChange = vi.fn<DraftChange>()
  render(<Harness {...props} onChange={onChange} />)
  return onChange
}

const openTab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }))
const expandRule = (name: string) => fireEvent.click(screen.getByText(name))

beforeEach(() => { vi.clearAllMocks() })

describe('團購到店 · 門店計分目錄', () => {
  it('三個維度共 12 項，編碼按維度從 01 起連續並帶 GB_ 前綴', () => {
    expect(GROUP_BUY_ORGANIC_RULES.map(rule => rule.id)).toEqual([
      'GB_COM_01', 'GB_COM_02', 'GB_COM_03', 'GB_COM_04', 'GB_COM_05',
      'GB_STB_01', 'GB_STB_02', 'GB_STB_03', 'GB_STB_04', 'GB_STB_05',
      'GB_PLT_01', 'GB_PLT_02',
    ])
    expect(GROUP_BUY_ORGANIC_RULES.filter(rule => rule.dimension === ScoreDimension.COMMERCIAL)).toHaveLength(5)
    expect(GROUP_BUY_ORGANIC_RULES.filter(rule => rule.dimension === ScoreDimension.STORE)).toHaveLength(5)
    expect(GROUP_BUY_ORGANIC_RULES.filter(rule => rule.dimension === ScoreDimension.PLATFORM)).toHaveLength(2)
  })

  it('神券補貼歸商業維度，店鋪維度不再有該項', () => {
    const subsidy = GROUP_BUY_ORGANIC_RULES.find(rule => rule.name === '神券補貼')!
    expect(subsidy.id).toBe('GB_COM_05')
    expect(subsidy.dimension).toBe(ScoreDimension.COMMERCIAL)
    expect(GROUP_BUY_ORGANIC_RULES.filter(rule => rule.dimension === ScoreDimension.STORE).map(rule => rule.name))
      .not.toContain('神券補貼')
  })

  it('複製項記錄外賣來源編碼，新增項標記待接入且不帶編輯面板', () => {
    expect(GROUP_BUY_ORGANIC_RULES.filter(rule => rule.sourceRuleId).map(rule => [rule.id, rule.sourceRuleId])).toEqual([
      ['GB_COM_04', 'COM_07'],
      ['GB_STB_03', 'STB_03'],
      ['GB_STB_04', 'STB_02'],
      ['GB_STB_05', 'STB_09'],
      ['GB_PLT_01', 'PLT_01'],
      ['GB_PLT_02', 'PLT_PRICE'],
    ])
    const pending = GROUP_BUY_ORGANIC_RULES.filter(rule => rule.pending)
    expect(pending.map(rule => rule.id)).toEqual(['GB_COM_01', 'GB_COM_02', 'GB_COM_03', 'GB_COM_05', 'GB_STB_01', 'GB_STB_02'])
    expect(pending.every(rule => !rule.panel)).toBe(true)
  })

  it('店鋪維度不含全澳至低；全澳格價說明走團購口徑', () => {
    expect(GROUP_BUY_ORGANIC_RULES.some(rule => rule.name === '全澳至低')).toBe(false)
    const price = GROUP_BUY_ORGANIC_RULES.find(rule => rule.id === 'GB_PLT_02')!
    expect(price.description).toContain('團購價格')
    expect(price.description).not.toContain('外賣價格')
  })

  it('草稿只覆寫可編輯字段：目錄字段不被改名改維度，未知編碼一律丟棄', () => {
    const merged = mergeGroupBuyOrganicRules({
      rules: [
        { id: 'GB_STB_03', name: '店鋪綜合分', dimension: 9, status: ServiceStatus.DISABLED, description: '草稿說明' },
        { id: 'GB_UNKNOWN', name: '外來項' },
      ],
    })
    expect(merged).toHaveLength(GROUP_BUY_ORGANIC_RULES.length)
    expect(merged.some(rule => rule.id === 'GB_UNKNOWN')).toBe(false)
    const star = merged.find(rule => rule.id === 'GB_STB_03')!
    expect(star.name).toBe('店鋪綜合分')
    expect(star.dimension).toBe(ScoreDimension.STORE)
    expect(star.status).toBe(ServiceStatus.DISABLED)
    expect(star.description).toBe('草稿說明')
  })

  it('舊目錄版本的草稿（編碼對得上但名稱對不上）整條丟棄，不會套到別的計分項上', () => {
    // 神券補貼從 GB_STB_04 移到 GB_COM_05、營業狀態從 GB_STB_05 移到 GB_STB_04：
    // 舊草稿裡的 GB_STB_05 是營業狀態，新目錄的 GB_STB_05 是活動加分，必須丟棄而不是張冠李戴
    const merged = mergeGroupBuyOrganicRules({
      rules: [
        { id: 'GB_STB_05', name: '營業狀態', status: ServiceStatus.DISABLED, description: '舊草稿' },
        { id: 'GB_STB_04', name: '神券補貼', description: '舊草稿' },
      ],
    })
    const activity = merged.find(rule => rule.id === 'GB_STB_05')!
    expect(activity.name).toBe('活動加分')
    expect(activity.status).toBe(ServiceStatus.ENABLED)
    expect(activity.description).not.toBe('舊草稿')
    const businessState = merged.find(rule => rule.id === 'GB_STB_04')!
    expect(businessState.name).toBe('營業狀態')
    expect(businessState.status).toBe(ServiceStatus.ENABLED)
  })
})

describe('團購到店 · 門店計分編輯器', () => {
  it('三個維度分頁計數與目錄一致', () => {
    mount()
    expect(screen.getByRole('tab', { name: /商業維度/ })).toHaveTextContent('(5)')
    expect(screen.getByRole('tab', { name: /店鋪維度/ })).toHaveTextContent('(5)')
    expect(screen.getByRole('tab', { name: /平台維度/ })).toHaveTextContent('(2)')
  })

  it('新增項只佔位：展開後提示待接入，沒有編輯入口', () => {
    mount()
    expandRule('人氣商家')
    expect(screen.getByText('計分口徑與配置項待確認後接入')).toBeInTheDocument()
    // 商業維度四個新增項都只帶「配置待接入」角標，不給啟停開關
    expect(screen.getAllByText('配置待接入')).toHaveLength(4)
    expect(screen.queryByRole('button', { name: '編輯' })).toBeNull()
  })

  it('距離衰減只有滿分與衰減係數，不出現外賣的分時段配置', () => {
    mount()
    openTab(/平台維度/)
    expandRule('距離衰減')
    expect(screen.getByText('滿分')).toBeInTheDocument()
    expect(screen.getAllByText('衰減係數').length).toBeGreaterThan(0)
    // 外賣按五餐段配滿分，團購不分時段：既不能出現時段名稱，也不能出現分時段面板的試算入口
    expect(screen.queryByText('早餐')).toBeNull()
    expect(screen.queryByText('午餐')).toBeNull()
    expect(screen.queryByRole('button', { name: '算法口徑與試算' })).toBeNull()
  })

  it('距離衰減編輯保存後把新滿分寫進草稿並回到只讀', async () => {
    const onChange = mount()
    openTab(/平台維度/)
    expandRule('距離衰減')
    fireEvent.click(screen.getByRole('button', { name: '編輯' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '距離衰減滿分' }), { target: { value: '80' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const draft = onChange.mock.calls.at(-1)![0] as { rules: Array<{ id: string; score: number }> }
    expect(draft.rules.find(rule => rule.id === 'GB_PLT_01')!.score).toBe(80)
    // 保存後退出內聯編輯，只讀態不再有輸入框
    await waitFor(() => expect(screen.queryByRole('spinbutton', { name: '距離衰減滿分' })).toBeNull())
  })

  it('距離衰減未填衰減係數時被攔下，不寫草稿', () => {
    const onChange = mount()
    openTab(/平台維度/)
    expandRule('距離衰減')
    fireEvent.click(screen.getByRole('button', { name: '編輯' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '距離衰減係數' }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('複製項展開後渲染外賣同名計分面板', () => {
    mount()
    expandRule('平台官方神券')
    expect(screen.getByLabelText('平台官方神券計分配置')).toBeInTheDocument()
    openTab(/平台維度/)
    expandRule('全澳格價')
    expect(screen.getByLabelText('全澳格價分檔位加分配置')).toBeInTheDocument()
  })

  it('啟停需二次確認，確認後才把狀態寫進草稿', async () => {
    const onChange = mount()
    // 商業維度只有平台官方神券帶啟停開關，新增項不給開關
    fireEvent.click(screen.getByRole('switch'))
    // antd 會在兩個漢字之間插入空格，按鈕可訪問名用正則匹配
    fireEvent.click(await screen.findByRole('button', { name: /確\s*定/ }))
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const draft = onChange.mock.calls.at(-1)![0] as { rules: Array<{ id: string; status: ServiceStatus }> }
    expect(draft.rules.find(rule => rule.id === 'GB_COM_04')!.status).toBe(ServiceStatus.DISABLED)
  })

  it('只讀詳情態不提供編輯入口，啟停開關被禁用', () => {
    mount({ readOnly: true })
    // 展開前只有卡片頭部的啟停開關；展開後面板自帶的只讀開關不參與這個斷言
    expect(screen.getByRole('switch')).toBeDisabled()
    expandRule('平台官方神券')
    expect(screen.queryByRole('button', { name: '編輯' })).toBeNull()
  })
})
