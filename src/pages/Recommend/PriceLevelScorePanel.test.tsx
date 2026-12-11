/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PriceLevelScorePanel from './PriceLevelScorePanel'
import {
  PRICE_LEVELS, DEFAULT_PRICE_LEVEL_SCORE_CONFIG,
  computePriceLevelScore, normalizePriceLevelScoreConfig, priceLevelText, validatePriceLevelScoreConfig,
  type PriceLevelScoreConfig,
} from './organicTrafficConfig'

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

const CONFIG: PriceLevelScoreConfig = {
  items: [
    { levelValue: 'lowest', levelName: '至低', score: 30 },
    { levelValue: 'parity', levelName: '持平', score: 10 },
  ],
}
const DESCRIPTION = '當前檔位命中已配置的至低／持平即得該檔加分'
const PANEL_ARIA = '全澳格價分檔位加分配置'

function mount(props: Partial<React.ComponentProps<typeof PriceLevelScorePanel>> = {}) {
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <PriceLevelScorePanel ruleName="全澳格價" config={CONFIG} hasSavedConfig description={DESCRIPTION}
      onSave={() => undefined} {...props} />
  </ConfigProvider>)
  return within(screen.getByLabelText(PANEL_ARIA))
}

/** 进入编辑态并返回面板作用域 */
function mountEditing(props: Partial<React.ComponentProps<typeof PriceLevelScorePanel>> = {}) {
  const panel = mount(props)
  fireEvent.click(panel.getByRole('button', { name: '編輯' }))
  return within(screen.getByLabelText(PANEL_ARIA))
}

/** antd Select 在 jsdom 里靠 mouseDown 展开，再点下拉选项；按 role 定位避免多命中 */
const levelSelect = (rowIndex: number) => screen.getByRole('combobox', { name: `第 ${rowIndex} 行價格檔位` })
const openLevelDropdown = (rowIndex: number) => {
  fireEvent.mouseDown(levelSelect(rowIndex))
  const dropdown = document.querySelector<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
  expect(dropdown, '下拉未展開').toBeTruthy()
  return dropdown as HTMLElement
}
const pickLevel = (rowIndex: number, label: string) => fireEvent.click(within(openLevelDropdown(rowIndex)).getByText(label))

beforeEach(() => { vi.clearAllMocks() })

describe('全澳格價分檔位計分純函數', () => {
  it('價格檔位枚舉固定兩檔：至低／持平', () => {
    expect(PRICE_LEVELS.map(l => l.value)).toEqual(['lowest', 'parity'])
    expect(PRICE_LEVELS.map(l => l.label)).toEqual(['至低', '持平'])
    expect(priceLevelText('lowest')).toBe('至低')
    // 未知编码退回原始值，界面不出现空白
    expect(priceLevelText('HIGHEST')).toBe('HIGHEST')
  })

  it('按當前檔位命中一檔即停，不累加、不兜底', () => {
    expect(computePriceLevelScore(CONFIG, 'lowest')).toMatchObject({ total: 30, unconfigured: false })
    expect(computePriceLevelScore(CONFIG, 'parity').total).toBe(10)
    // 业务系统传了档位但后台未配分值：0 分并标记待补配
    const partial: PriceLevelScoreConfig = { items: [{ levelValue: 'lowest', levelName: '至低', score: 30 }] }
    expect(computePriceLevelScore(partial, 'parity')).toMatchObject({ total: 0, unconfigured: true })
    expect(computePriceLevelScore(CONFIG, undefined)).toMatchObject({ total: 0, unconfigured: false })
  })

  it('校驗攔住未選檔位、重複檔位與越界分值', () => {
    expect(validatePriceLevelScoreConfig(CONFIG)).toBeNull()
    expect(validatePriceLevelScoreConfig({ items: [{ levelValue: '', levelName: '', score: 10 }] })).toContain('請選擇價格檔位')
    expect(validatePriceLevelScoreConfig({ items: [CONFIG.items[0], CONFIG.items[0]] })).toContain('重複配置')
    expect(validatePriceLevelScoreConfig({ items: [{ levelValue: 'lowest', levelName: '至低', score: -1 }] })).toContain('0～1000')
    expect(validatePriceLevelScoreConfig({ items: [{ levelValue: 'lowest', levelName: '至低', score: 12.5 }] })).toContain('0～1000')
  })

  it('歸一化丢弃非法行，缺名稱快照時回查枚舉', () => {
    const raw = JSON.stringify({ items: [
      { levelValue: 'parity', score: '20' },
      { levelValue: '', score: 10 },
      { levelValue: 'lowest', levelName: '至低', score: null },
    ] })
    expect(normalizePriceLevelScoreConfig(raw)).toEqual({ items: [{ levelValue: 'parity', levelName: '持平', score: 20 }] })
    expect(normalizePriceLevelScoreConfig('不是JSON').items).toEqual([])
    expect(normalizePriceLevelScoreConfig(undefined).items).toEqual([])
  })

  it('默认模板预填至低 30 / 持平 10 两档', () => {
    expect(DEFAULT_PRICE_LEVEL_SCORE_CONFIG.items).toEqual([
      { levelValue: 'lowest', levelName: '至低', score: 30 },
      { levelValue: 'parity', levelName: '持平', score: 10 },
    ])
  })
})

describe('全澳格價分檔位計分面板', () => {
  it('只读态按档位列出至低／持平两行，不走单一固定分入口', () => {
    const panel = mount()
    expect(panel.getByText('計分明細')).toBeInTheDocument()
    expect(panel.getByText('分檔位加分 · 按當前價格檔位命中一檔即停')).toBeInTheDocument()
    expect(panel.getByText('至低')).toBeInTheDocument()
    expect(panel.getByText('持平')).toBeInTheDocument()
    expect(document.querySelectorAll('.organic-score-panel .organic-score-row')).toHaveLength(2)
    // 只读态不给分值输入框
    expect(panel.queryByRole('spinbutton')).toBeNull()
  })

  it('编辑态：默认两档全满禁用添加，删一档后可重新添加并上抛保存', () => {
    const onSave = vi.fn()
    const body = mountEditing({ onSave })
    expect(body.getByText('已配置檔位（2/2）')).toBeInTheDocument()
    // 两档都用满，添加入口关闭
    expect(body.getByRole('button', { name: /全部檔位已配置/ })).toBeDisabled()

    // 删除第 2 行（持平）→ 1/2，添加随之可用
    fireEvent.click(body.getByRole('button', { name: '刪除第 2 行' }))
    expect(body.getByText('已配置檔位（1/2）')).toBeInTheDocument()
    const addBtn = body.getByRole('button', { name: /添加檔位/ })
    expect(addBtn).not.toBeDisabled()
    fireEvent.click(addBtn)

    // 新增第 2 行为空，选持平（至低已被第 1 行占用）
    pickLevel(2, '持平')
    fireEvent.change(body.getByRole('spinbutton', { name: '第 2 行檔位分值' }), { target: { value: '20' } })
    fireEvent.click(body.getByRole('button', { name: '保存' }))
    expect(onSave).toHaveBeenCalledTimes(1)
    const [next, desc] = onSave.mock.calls[0] as [PriceLevelScoreConfig, string]
    expect(next.items).toEqual([
      { levelValue: 'lowest', levelName: '至低', score: 30 },
      { levelValue: 'parity', levelName: '持平', score: 20 },
    ])
    expect(desc).toBe(DESCRIPTION)
  })

  it('取消编辑不保存，回到已保存配置', () => {
    const onSave = vi.fn()
    const body = mountEditing({ onSave })
    fireEvent.click(body.getByRole('button', { name: '刪除第 2 行' }))
    fireEvent.click(body.getByRole('button', { name: /取\s*消/ }))
    expect(onSave).not.toHaveBeenCalled()
    const panel = within(screen.getByLabelText(PANEL_ARIA))
    expect(panel.queryByText(/已配置檔位（/)).toBeNull()
    expect(document.querySelectorAll('.organic-score-panel .organic-score-row')).toHaveLength(2)
  })

  it('同一档位不得重复：已被其他行选中的档位在下拉里禁用', () => {
    mountEditing()
    // 第 1 行是至低，其下拉里至低可选、持平被第 2 行占用而禁用
    const dropdown = openLevelDropdown(1)
    const optionClass = (label: string) => (within(dropdown).getByText(label)
      .closest('.ant-select-item-option') as HTMLElement).className
    expect(optionClass('至低')).not.toContain('ant-select-item-option-disabled')
    expect(optionClass('持平')).toContain('ant-select-item-option-disabled')
  })

  it('未选档位就保存会被拦住，不回调父级', () => {
    const onSave = vi.fn()
    const body = mountEditing({ onSave })
    fireEvent.click(body.getByRole('button', { name: '刪除第 2 行' }))
    fireEvent.click(body.getByRole('button', { name: /添加檔位/ }))
    // 第 2 行档位未选，直接保存必须被拦
    fireEvent.click(body.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(within(document.querySelector<HTMLElement>('.ant-alert')!).getByText('第 2 行請選擇價格檔位')).toBeInTheDocument()
  })

  it('试算按当前档位给分，未配置档位明确提示不计分', () => {
    const partial: PriceLevelScoreConfig = { items: [{ levelValue: 'lowest', levelName: '至低', score: 30 }] }
    const panel = mount({ config: partial })
    fireEvent.click(panel.getByRole('button', { name: '試算當前價格檔位' }))
    const dialog = screen.getByRole('dialog')
    // 默认落在至低：命中 30 分
    expect(within(dialog).getByLabelText('單項總得分')).toHaveTextContent('30 分')
    // 切到未配置的持平：0 分并提示补配
    fireEvent.click(within(dialog).getByLabelText('持平（未配置，不計分）'))
    expect(within(dialog).getByText('檔位「持平」未配置分值，本次不計分')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('單項總得分')).toHaveTextContent('0 分')
  })

  it('面板文案全部走语言包：渲染结果里不出现未解析的 key', () => {
    mount()
    expect(document.body.textContent).not.toContain('organicTrafficScore.priceLevel.')
    expect(screen.getByText('計分明細')).toBeInTheDocument()
  })
})
