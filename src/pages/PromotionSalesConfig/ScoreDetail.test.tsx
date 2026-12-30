/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ScoreDetail from './ScoreDetail'

const session = vi.hoisted(() => ({
  stores: [{
    id: 1, storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團',
    brand: 'flashBee', bizChannel: '1,3',
  }] as Record<string, unknown>[],
  storeCode: 'S1',
  groupCode: 'G1',
  brand: 'flashBee',
  loading: false,
  error: null as string | null,
  retry: vi.fn(),
}))
const score = vi.hoisted(() => ({ retry: vi.fn() }))

vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({ useMerchantSession: () => session }))
vi.mock('@/components/AnimatedNumber', () => ({ default: ({ value }: { value: number }) => String(value) }))
vi.mock('@/components/DetailPageHeader', () => ({
  default: ({ title, meta }: { title: string; meta?: string }) => (
    <div data-testid="score-detail-header">{title}{meta && <span>{meta}</span>}</div>
  ),
}))
vi.mock('@/hooks/useColumnConfig', () => ({
  useColumnConfig: () => ({
    applyConfig: (columns: unknown[]) => columns,
    configComponent: <div data-testid="column-config" />,
  }),
}))
vi.mock('@/pages/_shared/ad-promotion/useMerchantPromotionScore', () => ({
  useMerchantPromotionScore: () => ({
    loading: false, failed: false, businessEnabled: true, message: null, retry: score.retry,
    catalog: [{ id: 'COM_01', name: '目錄計分項', description: '目錄說明', dimension: 1, mode: 1, score: 10 }],
    snapshot: { stores: [{
      storeCode: 'S1', storeName: '澳門總店', regionId: 1, totalScore: 88.5, regionRank: 3,
      rules: [{ ruleCode: 'COM_01', rawScore: 12 }],
    }] },
  }),
}))
vi.mock('@/pages/TrafficSandbox/organic/display', () => ({
  merchantRankTrendText: (value: number) => `上升 ${value}`,
  useMerchantRankTrend: () => 1,
}))
vi.mock('react-i18next', () => ({
  useTranslation: (namespace?: string) => ({
    t: (key: string, options?: { defaultValue?: string; count?: number }) => {
      if (key === 'rules.COM_01.name') return 'APP計分項名稱'
      if (key === 'rules.COM_01.description') return 'APP計分項說明'
      if (key === 'ruleDescription') return '通用說明'
      if (namespace === 'waterfall') return key
      return options?.count == null ? key : `${key}:${options.count}`
    },
  }),
}))

function renderScore() {
  return render(
    <MemoryRouter initialEntries={['/promotion-sales-config/score?groupCode=G1&storeCode=S1&brand=flashBee&biz=delivery']}>
      <ScoreDetail />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  session.storeCode = 'S1'
  session.groupCode = 'G1'
  session.brand = 'flashBee'
  session.loading = false
  session.error = null
})

describe('权重分明细页（列表结构 + APP 说明口径）', () => {
  it('顶部返回栏与业务 Tab 位于查询区之前', () => {
    const { container } = renderScore()
    const header = screen.getByTestId('score-detail-header')
    const tabs = container.querySelector('.merchant-score-tabs') as HTMLElement
    const search = container.querySelector('.search-section') as HTMLElement
    expect(header).toBeInTheDocument()
    expect(header.compareDocumentPosition(tabs) & 4).toBeTruthy()
    expect(tabs.compareDocumentPosition(search) & 4).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'bizDelivery' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'bizGroupBuy' })).toBeInTheDocument()
  })

  it('统计卡位于查询区之后，区域排名不展示排名人口', () => {
    const { container } = renderScore()
    const search = container.querySelector('.search-section') as HTMLElement
    const stats = container.querySelector('.merchant-score-stats') as HTMLElement
    expect(search.compareDocumentPosition(stats) & 4).toBeTruthy()
    expect(stats.querySelectorAll('.merchant-ledger-stat')).toHaveLength(3)
    expect(stats.textContent).toContain('88.5')
    expect(stats.textContent).toContain('3')
    expect(stats.textContent).not.toContain('rankPopulation')
  })

  it('说明列使用 merchantApp 命名空间下的相对 rules 键', () => {
    renderScore()
    expect(screen.getByText('APP計分項名稱')).toBeInTheDocument()
    expect(screen.getByText('APP計分項說明')).toBeInTheDocument()
    expect(screen.queryByText('merchantApp.rules.COM_01.description')).not.toBeInTheDocument()
  })

  it('三列表格不渲染列设置按钮', () => {
    const { container } = renderScore()
    expect(container.querySelectorAll('.ant-table-thead th')).toHaveLength(3)
    expect(container.querySelector('.action-section')).toBeNull()
    expect(screen.queryByTestId('column-config')).toBeNull()
  })
})
