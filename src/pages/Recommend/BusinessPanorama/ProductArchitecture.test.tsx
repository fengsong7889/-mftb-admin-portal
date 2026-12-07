/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProductArchitecture from './ProductArchitecture'
import BusinessPanorama from './index'
import {
  ARCH_LEGEND,
  ARCH_MAINLINE,
  ARCH_NAV,
  SECTION_COMMERCE,
  SECTION_ENGINE,
  SECTION_FULFILL,
  SECTION_GOVERN,
  SECTION_SCENE,
  SECTION_SUPPORT,
  STATUS_TEXT,
  type StatusKind,
} from './architecture'

/**
 * 广告产品架构图测试：
 * 1) 数据完整性——九类支撑系统、三类数据资产、既有产品与规划广告一个都不能丢；
 * 2) 关系有效性——分区锚点、支撑系统关联 ID 必须指向真实分区；
 * 3) 表达口径——返回≠曝光、候选分池、资金与权益分账；
 * 4) 交互入口——锚点导航、打印、返回顶部；
 * 5) 页签集成——架构图页签默认不挂载流程图，切页签不回归。
 */

vi.mock('../AlgorithmFlow', () => ({
  default: () => <div data-testid="algorithm-flow">flow</div>,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(() => {
  window.print = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
})

const SECTION_IDS = [
  SECTION_SCENE.head.id,
  SECTION_COMMERCE.head.id,
  SECTION_ENGINE.head.id,
  SECTION_FULFILL.head.id,
  SECTION_SUPPORT.head.id,
  SECTION_GOVERN.head.id,
]

describe('架构图数据完整性', () => {
  it('九类业务支撑系统全部保留并带稳定 ID', () => {
    const ids = SECTION_SUPPORT.systems.map(s => s.id)
    expect(ids).toEqual(['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09'])
    // 关键系统不得被简化或丢弃
    const titles = SECTION_SUPPORT.systems.map(s => s.title).join(' ')
    for (const name of ['神策系统', '极马系统', '基础业务系统', '财务结算', '审批中心', '商户通', '权限管控', '消费者用户端', '用户管理与画像']) {
      expect(titles).toContain(name)
    }
  })

  it('三类数据资产保留', () => {
    expect(SECTION_SUPPORT.dataDeps.map(d => d.id)).toEqual(['D01', 'D02', 'D03'])
  })

  it('既有 11 个产品与全域相似策略都在矩阵里', () => {
    const titles = SECTION_SCENE.products.map(p => p.title)
    for (const name of ['无敌星星', '盘活复苏', '新店广告', '品牌商家（KA）', '联盟商家', '金字招牌', '投流广告', '猜你喜欢', '自然流量', '人气商家', '时段推荐', '全域相似策略']) {
      expect(titles).toContain(name)
    }
  })

  it('搜索类与品牌类展示广告逐个成卡且标规划', () => {
    const planned = SECTION_SCENE.products.filter(p => p.status === 'plan').map(p => p.title)
    for (const name of ['置顶广告', '底纹词', '热搜词', '开屏广告', '弹窗广告', 'Banner 广告']) {
      expect(planned).toContain(name)
    }
  })

  it('产品矩阵共 18 项（12 既有 + 6 规划）', () => {
    expect(SECTION_SCENE.products).toHaveLength(18)
  })

  it('商家推广工具链保留（含实验沙盘）', () => {
    const text = SECTION_SCENE.toolsNote.map(s => s.value).join('')
    expect(text).toContain('实验沙盘')
    expect(text).toContain('词库管理')
  })
})

describe('关系与锚点有效性', () => {
  it('分区锚点与导航一一对应', () => {
    expect(ARCH_NAV.map(n => n.id)).toEqual(SECTION_IDS)
  })

  it('支撑系统与数据的关联 ID 都指向真实分区', () => {
    const all = [...SECTION_SUPPORT.systems, ...SECTION_SUPPORT.dataDeps]
    for (const dep of all) {
      expect(dep.links.length).toBeGreaterThan(0)
      for (const link of dep.links) {
        expect(SECTION_IDS).toContain(link.id)
        expect(link.label.trim()).not.toBe('')
      }
    }
  })

  it('主线六步齐全', () => {
    expect(ARCH_MAINLINE).toHaveLength(6)
  })
})

describe('状态角标非空', () => {
  it('四种状态都有文案', () => {
    for (const kind of ['verified', 'mixed', 'designed', 'plan'] as StatusKind[]) {
      expect(STATUS_TEXT[kind].trim()).not.toBe('')
    }
    expect(ARCH_LEGEND.statusLegend).toEqual(['verified', 'mixed', 'designed', 'plan'])
  })

  it('渲染后不存在空角标', () => {
    const { container } = render(<ProductArchitecture />)
    const labels = container.querySelectorAll('.label')
    expect(labels.length).toBeGreaterThan(0)
    labels.forEach(node => expect(node.textContent?.trim()).not.toBe(''))
  })
})

describe('投放与履约口径', () => {
  it('候选分池：付费 / 专属权益 / 自然', () => {
    expect(SECTION_ENGINE.pools.map(p => p.title)).toEqual(['付费候选', '专属权益候选', '自然候选'])
  })

  it('在线主链六步且明确「返回 ≠ 曝光」', () => {
    expect(SECTION_ENGINE.stages).toHaveLength(6)
    const last = SECTION_ENGINE.stages[5]
    expect(last.title).toBe('返回结果')
    expect(last.blocks.map(b => b.b).join(' ')).toContain('返回 ≠ 曝光')
  })

  it('资金与权益分账：购买扣款 / 履约扣权益 / 退款回补', () => {
    expect(SECTION_FULFILL.ledgers.map(l => l.title)).toEqual(['购买扣款 / 冻结', '履约扣权益', '退款回补'])
  })

  it('异步事件链四段', () => {
    expect(SECTION_FULFILL.asyncChain.map(n => n.title)).toEqual([
      '端侧展示 / 行为', '事件校验与去重', '可信履约计量', '效果分析度量',
    ])
  })
})

describe('渲染与交互入口', () => {
  it('六个分区全部渲染', () => {
    render(<ProductArchitecture />)
    for (const id of SECTION_IDS) {
      expect(document.getElementById(id)).not.toBeNull()
    }
    expect(screen.getByText('广告产品架构图')).toBeInTheDocument()
  })

  it('导航按钮点击触发滚动', () => {
    render(<ProductArchitecture />)
    // 「在线投放」同时是支撑系统关联按钮名，需限定在导航容器内
    const nav = screen.getByRole('navigation', { name: '图表导航' })
    fireEvent.click(within(nav).getByRole('button', { name: '在线投放' }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })

  it('打印入口可用', () => {
    render(<ProductArchitecture />)
    fireEvent.click(screen.getByRole('button', { name: /打印/ }))
    expect(window.print).toHaveBeenCalled()
  })

  it('返回顶部按钮存在', () => {
    render(<ProductArchitecture />)
    expect(screen.getByRole('button', { name: /返回顶部/ })).toBeInTheDocument()
  })

  it('前置图例含三种连线语义', () => {
    const { container } = render(<ProductArchitecture />)
    expect(container.querySelector('.lg-solid')).not.toBeNull()
    expect(container.querySelector('.lg-dashed')).not.toBeNull()
    expect(container.querySelector('.lg-dotted')).not.toBeNull()
  })
})

describe('页签集成不回归', () => {
  it('架构图页签默认不挂载流程图，且页签齐全', () => {
    render(
      <MemoryRouter initialEntries={['/business-panorama?view=architecture']}>
        <BusinessPanorama />
      </MemoryRouter>,
    )
    // 架构图内容可见
    expect(screen.getByText('广告产品架构图')).toBeInTheDocument()
    // 流程图未挂载（避免无谓渲染与编辑态丢失）
    expect(screen.queryByTestId('algorithm-flow')).toBeNull()
    // 两个页签都在
    expect(screen.getByText('recommend.panoramaTabArchitecture')).toBeInTheDocument()
    expect(screen.getByText('recommend.panoramaTabFlow')).toBeInTheDocument()
  })

  it('切到流程页签后挂载流程图且架构图仍保留', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/business-panorama?view=architecture']}>
        <BusinessPanorama />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByText('recommend.panoramaTabFlow'))
    expect(screen.getByTestId('algorithm-flow')).toBeInTheDocument()
    // 架构图视图仍在 DOM（display:none），切回不丢状态
    expect(within(container).getByText('广告产品架构图')).toBeInTheDocument()
  })
})
