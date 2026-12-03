/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 选择推广商品弹窗的「适用门店」单元格契约
 *
 * 1. 门店分属 2 个以上集团时给出「跨集团」标签，单一集团不给；
 * 2. 展示的是该商品绑定的全量可核销门店（含其它集团），+N 面板按集团分段列出全部，不做集团收窄；
 * 3. 无绑定门店时显示空态，不伪造任何门店名。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ProductStoreSummary, { ProductStorePanel } from './ProductStoreSummary'
import { summarizeStoreGroups, type ProductStoreSummaryItem } from './productStoreGroups'

// t() 返回键名（全站惯例）：断言只钉「用了哪个键」，文案由语言包负责
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const MACAU_GROUP = { groupCode: 'JT000001', groupName: '澳門美食集團' }
const ZHUHAI_GROUP = { groupCode: 'JT000002', groupName: '珠海餐飲集團' }

function store(id: string, name: string, group: { groupCode: string; groupName: string }): ProductStoreSummaryItem {
  return { id, name, ...group }
}

describe('ProductStoreSummary', () => {
  it('单一集团商品不出现跨集团标签', () => {
    render(<ProductStoreSummary stores={[
      store('MD00011', '澳門總店', MACAU_GROUP),
      store('MD00012', '黑沙環店', MACAU_GROUP),
    ]} />)
    expect(screen.queryByText('crossGroupTag')).not.toBeInTheDocument()
    expect(screen.getByText('澳門總店')).toBeInTheDocument()
  })

  it('门店跨集团时给出标签，并保留全部集团门店而不是只留当前集团', () => {
    render(<ProductStoreSummary stores={[
      store('MD00011', '澳門總店', MACAU_GROUP),
      store('MD00012', '珠海前山分店', ZHUHAI_GROUP),
    ]} />)
    expect(screen.getByText('crossGroupTag')).toBeInTheDocument()
    expect(screen.getByText('澳門總店')).toBeInTheDocument()
    expect(screen.getByText('珠海前山分店')).toBeInTheDocument()
  })

  it('+N 面板按集团分段列出所有集团的全部门店', async () => {
    render(<ProductStoreSummary previewCount={2} stores={[
      store('MD00011', '澳門總店', MACAU_GROUP),
      store('MD00012', '黑沙環店', MACAU_GROUP),
      store('MD00021', '珠海前山分店', ZHUHAI_GROUP),
      store('MD00022', '珠海拱北店', ZHUHAI_GROUP),
    ]} />)
    fireEvent.click(screen.getByRole('button', { name: '+2' }))
    // 分组标题：两个集团各自成段并带家数
    expect(await screen.findByText('澳門美食集團（2）')).toBeInTheDocument()
    expect(screen.getByText('珠海餐飲集團（2）')).toBeInTheDocument()
    // 面板里是全量而不是“其余门店”：已展开的前 2 家在面板中再次出现
    expect(screen.getAllByText('澳門總店')).toHaveLength(2)
    expect(screen.getByText('珠海前山分店')).toBeInTheDocument()
    expect(screen.getByText('珠海拱北店')).toBeInTheDocument()
  })

  it('无适用门店显示空态，不伪造门店', () => {
    render(<ProductStoreSummary stores={[]} />)
    expect(screen.getByText('noApplicableStore')).toBeInTheDocument()
    expect(screen.queryByText('crossGroupTag')).not.toBeInTheDocument()
  })

  it('卡片与表格同一判定口径：无集团归属的门店不会被误报成跨集团', () => {
    const unaffiliated = summarizeStoreGroups([
      { id: 'MD00011', name: '澳門總店' },
      { id: 'MD00012', name: '黑沙環店' },
    ])
    expect(unaffiliated.crossGroup).toBe(false)
    expect(unaffiliated.groupLabels).toEqual([])
    expect(summarizeStoreGroups([
      store('MD00011', '澳門總店', MACAU_GROUP),
      { id: 'MD00021', name: '珠海前山分店' },
      store('MD00022', '珠海拱北店', ZHUHAI_GROUP),
    ]).crossGroup).toBe(true)
  })

  it('卡片侧复用同一面板：+N 取全量家数并列出所有集团门店，hiddenCount≤0 时不渲染', async () => {
    const { rerender } = render(<ProductStorePanel
      stores={[
        store('MD00011', '澳門總店', MACAU_GROUP),
        store('MD00012', '黑沙環店', MACAU_GROUP),
        store('MD00021', '珠海前山分店', ZHUHAI_GROUP),
        store('MD00022', '珠海拱北店', ZHUHAI_GROUP),
      ]}
      hiddenCount={4}
      placement="bottomLeft"
    />)
    fireEvent.click(screen.getByRole('button', { name: '+4' }))
    expect(await screen.findByText('澳門美食集團（2）')).toBeInTheDocument()
    expect(screen.getByText('珠海餐飲集團（2）')).toBeInTheDocument()
    rerender(<ProductStorePanel stores={[store('MD00011', '澳門總店', MACAU_GROUP)]} hiddenCount={0} />)
    expect(screen.queryByRole('button', { name: /\+\d/ })).not.toBeInTheDocument()
  })
})
