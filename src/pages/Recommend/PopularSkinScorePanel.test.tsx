/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ConfigProvider, Form } from 'antd'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PopularSkinScorePanel from './PopularSkinScorePanel'
import {
  DEFAULT_POPULAR_SKIN_SCORE_CONFIG, computePopularSkinScore, normalizePopularSkinScoreConfig,
  validatePopularSkinScoreConfig, type PopularSkinScoreConfig,
} from './organicTrafficConfig'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  message: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() },
}))

/** 展示模式与皮膚等級文案均複用銷售定價既有 i18n key；測試的 t mock 返回 key，故斷言用 key 串 */
const SMALL = 'recommend.popularSkin.smallImageTab'
const LARGE = 'recommend.popularSkin.largeImageTab'
const CLASSIC = 'recommend.popularSkin.skinTierClassic'
const ULTIMATE = 'recommend.popularSkin.skinTierUltimate'
const cell = (mode: string, tier: string) => `${mode} · ${tier}`

const CONFIG: PopularSkinScoreConfig = {
  items: [
    { displayMode: 'small', tier: 'classic', score: 10 },
    { displayMode: 'small', tier: 'ultimate', score: 40 },
    { displayMode: 'large', tier: 'classic', score: 30 },
  ],
}
const DESCRIPTION = '商家購買人氣商家皮膚後，按當前生效訂單所持皮膚的展示模式與等級計分'

function mount(props: Partial<React.ComponentProps<typeof PopularSkinScorePanel>> = {}) {
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <PopularSkinScorePanel ruleName="人氣商家" config={CONFIG} hasSavedConfig description={DESCRIPTION}
      onSave={() => undefined} {...props} />
  </ConfigProvider>)
  return within(screen.getByLabelText('人氣商家計分配置'))
}

beforeEach(() => { vi.clearAllMocks() })

describe('人氣商家皮膚計分純函數', () => {
  it('同時持有多套皮膚只取得分最高的一檔，不累加', () => {
    const both = computePopularSkinScore(CONFIG, [
      { displayMode: 'small', tier: 'ultimate' },
      { displayMode: 'large', tier: 'classic' },
    ])
    expect(both.total).toBe(40)
    expect(both.best).toMatchObject({ displayMode: 'small', tier: 'ultimate' })
    expect(both.matched).toHaveLength(2)
    // 只持有一檔就只算那一檔
    expect(computePopularSkinScore(CONFIG, [{ displayMode: 'large', tier: 'classic' }]).total).toBe(30)
    // 一套都沒持有 → 0 分
    expect(computePopularSkinScore(CONFIG, []).total).toBe(0)
    // 重複傳入同一格不重複計分
    const dup = computePopularSkinScore(CONFIG, [
      { displayMode: 'small', tier: 'ultimate' },
      { displayMode: 'small', tier: 'ultimate' },
    ])
    expect(dup.matched).toHaveLength(1)
    expect(dup.total).toBe(40)
  })

  it('未配置分值的格子不計分，並回傳待補配清單（不設兜底分）', () => {
    const partial = computePopularSkinScore(CONFIG, [{ displayMode: 'large', tier: 'ultimate' }])
    expect(partial.total).toBe(0)
    expect(partial.best).toBeNull()
    expect(partial.unconfigured).toEqual([{ displayMode: 'large', tier: 'ultimate' }])
    // 默認配置為空清單：全部由運營自行配置
    expect(DEFAULT_POPULAR_SKIN_SCORE_CONFIG.items).toEqual([])
  })

  it('同分時取配置順序在前的一檔，結果不隨持有順序漂移', () => {
    const cfg: PopularSkinScoreConfig = {
      items: [
        { displayMode: 'large', tier: 'classic', score: 20 },
        { displayMode: 'small', tier: 'classic', score: 20 },
      ],
    }
    const result = computePopularSkinScore(cfg, [
      { displayMode: 'small', tier: 'classic' },
      { displayMode: 'large', tier: 'classic' },
    ])
    expect(result.total).toBe(20)
    expect(result.best).toMatchObject({ displayMode: 'large', tier: 'classic' })
  })

  it('校驗拒絕重複格子與越界分值', () => {
    expect(validatePopularSkinScoreConfig(CONFIG)).toBeNull()
    expect(validatePopularSkinScoreConfig({ items: [] })).toBeNull()
    expect(validatePopularSkinScoreConfig({
      items: [
        { displayMode: 'small', tier: 'classic', score: 10 },
        { displayMode: 'small', tier: 'classic', score: 5 },
      ],
    })).toContain('重複配置')
    expect(validatePopularSkinScoreConfig({ items: [{ displayMode: 'small', tier: 'classic', score: 1001 }] })).toContain('0～1000')
    expect(validatePopularSkinScoreConfig({ items: [{ displayMode: 'large', tier: 'ultimate', score: 1.5 }] })).toContain('0～1000')
  })

  it('讀取歸一化：解析 JSON 字符串、丟棄非法行與重複格子', () => {
    const raw = JSON.stringify({
      items: [
        { displayMode: 'small', tier: 'classic', score: 10 },
        { displayMode: 'small', tier: 'classic', score: 99 }, // 重複格子：丟棄
        { displayMode: 'huge', tier: 'classic', score: 10 }, // 未知展示模式：丟棄
        { displayMode: 'large', tier: 'diamond', score: 10 }, // 未知等級：丟棄
        { displayMode: 'large', tier: 'ultimate', score: 1.5 }, // 非整數：丟棄
        { displayMode: 'large', tier: 'flagship', score: 2000 }, // 越界：丟棄
        { displayMode: 'large', tier: 'ultimate', score: 80 },
      ],
    })
    expect(normalizePopularSkinScoreConfig(raw).items).toEqual([
      { displayMode: 'small', tier: 'classic', score: 10 },
      { displayMode: 'large', tier: 'ultimate', score: 80 },
    ])
    // 非法輸入一律回空清單，不猜分值
    expect(normalizePopularSkinScoreConfig('not json')).toEqual({ items: [] })
    expect(normalizePopularSkinScoreConfig(null)).toEqual({ items: [] })
    expect(normalizePopularSkinScoreConfig({ items: 'oops' } as unknown as Partial<PopularSkinScoreConfig>)).toEqual({ items: [] })
  })
})

describe('人氣商家皮膚計分面板', () => {
  it('只讀態按二維表展示格子分值，未配置格子標註不計分', () => {
    const panel = mount({ updatedBy: 'system', updatedAt: '2026-12-16 10:00:00' })
    expect(panel.getByText('皮膚等級計分 · 命中取最高一檔不累加')).toBeInTheDocument()
    expect(panel.getByText('皮膚等級分值明細')).toBeInTheDocument()
    // 8 格里配了 3 格，其餘 5 格必須標「未配置 · 不計分」
    expect(panel.getAllByText('未配置 · 不計分')).toHaveLength(5)
    expect(panel.getByText('+40 分')).toBeInTheDocument()
    expect(panel.getByText(/公式：得分 = 當前生效訂單所持皮膚中已配置分值的最高一檔/)).toBeInTheDocument()
    expect(panel.getByText(/僅對在投放期內的標籤計分|當前生效（投放期內、未退款）訂單/)).toBeInTheDocument()
    // 評分說明與其他計分项一样在详情尾部展示
    expect(panel.getByText(DESCRIPTION)).toBeInTheDocument()
    expect(panel.getByText('修改人：')).toBeInTheDocument()
  })

  it('未配置任何格子時給空態引導', () => {
    const panel = mount({ config: DEFAULT_POPULAR_SKIN_SCORE_CONFIG, hasSavedConfig: false })
    expect(panel.getByText(/尚未配置任何皮膚分值/)).toBeInTheDocument()
  })

  it('試算按勾選的持有皮膚取最高一檔，並提示未配置的皮膚不計分', () => {
    const panel = mount()
    fireEvent.click(panel.getByRole('button', { hidden: true, name: '算法口徑與試算' }))
    const dialog = within(screen.getByRole('dialog'))
    // 默認持有「小圖·至尊 + 大圖·經典」→ 取最高 40，不累加
    expect(dialog.getByLabelText('單項總得分')).toHaveTextContent('40 分')
    expect(dialog.getByText(/最高一檔，計入/)).toBeInTheDocument()
    expect(dialog.getByText(/（未計入）/)).toBeInTheDocument()
    // 取消最高一檔 → 剩大圖·經典 30 分
    fireEvent.click(dialog.getByRole('checkbox', { name: `${cell(SMALL, ULTIMATE)}（+40 分）` }))
    expect(dialog.getByLabelText('單項總得分')).toHaveTextContent('30 分')
    // 勾選未配置的格子 → 不計分並提示補配
    fireEvent.click(dialog.getByRole('checkbox', { name: `${cell(LARGE, ULTIMATE)}（未配置，不計分）` }))
    expect(dialog.getByLabelText('單項總得分')).toHaveTextContent('30 分')
    expect(dialog.getByText(/以下皮膚商家已持有但未配置分值/)).toBeInTheDocument()
  })

  it('編輯態留空＝未配置；保存時上拋配置與評分說明', () => {
    const onSave = vi.fn()
    const panel = mount({ config: { items: [] }, onSave })
    fireEvent.click(panel.getByRole('button', { hidden: true, name: /[编編]\s*[辑輯]/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: `${cell(SMALL, ULTIMATE)} 分值` }), { target: { value: '55' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: `${cell(LARGE, CLASSIC)} 分值` }), { target: { value: '35' } })
    fireEvent.click(screen.getByRole('button', { hidden: true, name: /保\s*存/ }))
    expect(onSave).toHaveBeenCalledWith({
      items: [
        { displayMode: 'small', tier: 'ultimate', score: 55 },
        { displayMode: 'large', tier: 'classic', score: 35 },
      ],
    }, DESCRIPTION)
  })

  it('評分說明為空時攔截保存', () => {
    const onSave = vi.fn()
    const panel = mount({ config: { items: [] }, description: '', onSave })
    fireEvent.click(panel.getByRole('button', { hidden: true, name: /[编編]\s*[辑輯]/ }))
    fireEvent.click(screen.getByRole('button', { hidden: true, name: /保\s*存/ }))
    expect(onSave).not.toHaveBeenCalled()
  })

  it('详情只读模式（父级 Form disabled）下仍可试算，且无编辑入口', () => {
    render(<ConfigProvider theme={{ token: { motion: false } }}>
      <Form disabled>
        <PopularSkinScorePanel ruleName="人氣商家" config={CONFIG} hasSavedConfig description={DESCRIPTION}
          readOnly updatedBy="system" onSave={() => undefined} />
      </Form>
    </ConfigProvider>)
    const panel = within(screen.getByLabelText('人氣商家計分配置'))
    expect(panel.queryByRole('button', { hidden: true, name: /[编編]\s*[辑輯]/ })).not.toBeInTheDocument()
    fireEvent.click(panel.getByRole('button', { hidden: true, name: '算法口徑與試算' }))
    expect(within(screen.getByRole('dialog')).getByLabelText('單項總得分')).toHaveTextContent('40 分')
  })
})
