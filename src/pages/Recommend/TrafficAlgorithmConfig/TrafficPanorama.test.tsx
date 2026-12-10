/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import TrafficPanorama from './TrafficPanorama'
import { buildPanoramaLayers, buildPanoramaModules, layerNumber } from './panoramaModel'
import { buildPanoramaLessons } from './panoramaLessons'

/**
 * 全景是只读规则视图：这里钉住「来源 → 准入 → 输出 → 行为反馈 → 标签更新」的闭环结构与口径，
 * 以及「不产生任何写请求 / 不读画像」的边界。用真实 i18n（静态包）断言，避免 mock 掉翻译后 key 拼错无人发现。
 * 关闭 antd 动效：jsdom 下 Modal 退场动画不推进会让已关闭的 role="dialog" 长期残留，断言「关闭后消失」必假红。
 */
const renderPanorama = (onBack = () => {}) => render(
  <ConfigProvider theme={{ token: { motion: false } }}><TrafficPanorama onBack={onBack} /></ConfigProvider>,
)

const openDetail = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  return screen.findByRole('dialog')
}

describe('投流广告 · 算法全景（标签生命周期闭环）', () => {
  beforeEach(async () => { await i18n.changeLanguage('zh-TW') })
  afterEach(async () => {
    vi.restoreAllMocks()
    await i18n.changeLanguage('zh-TW')
  })

  it('层级序号按稳定 ID 派生，8 层 21 个模块，输出契约挂在第 06 层、回环在第 08 层之后', () => {
    expect(layerNumber('source')).toBe('01')
    expect(layerNumber('admission')).toBe('02')
    expect(layerNumber('output')).toBe('06')
    expect(layerNumber('lifecycle')).toBe('08')

    const { container } = renderPanorama()
    const layers = [...container.querySelectorAll('.traffic-layer')]
    expect(layers).toHaveLength(8)
    expect(container.querySelectorAll('.traffic-rule')).toHaveLength(23)

    const nav = screen.getByRole('navigation', { name: '架構層級導航' })
    expect([...within(nav).getAllByRole('button')].map(button => button.textContent)).toEqual([
      '01標籤來源層', '02准入門檻層', '03標籤計算層', '04相似度匹配層', '05排序策略層', '06結果輸出層', '07行為反饋層', '08標籤更新層',
    ])

    // 输出契约必须紧跟输出层，不能落到最后一层（否则新增生命周期层后契约会跑到回环上）
    const outputLayer = layers.find(layer => layer.classList.contains('traffic-layer--output'))
    expect(outputLayer?.nextElementSibling).toBe(container.querySelector('.traffic-panorama__result'))
    // 回环与时间分支在层容器之后，不属于任何一层
    const layersBox = container.querySelector('.traffic-panorama__layers')
    expect(layersBox?.nextElementSibling).toBe(container.querySelector('.traffic-panorama__loop'))
    expect(container.querySelector('.traffic-panorama__loop')?.nextElementSibling).toBe(container.querySelector('.traffic-panorama__time-branch'))

    // 冷启动跳过层号必须随层级派生，不能是写死的旧编号
    expect(container.querySelector('.traffic-panorama__notice')?.textContent).toContain('跳過第 03／04 層，進入第 05 層冷啟動')
  })

  it('完成订单与收藏的标签变化口径：商家按件、用户按种；收藏只作用用户侧且新标签不等于达标', async () => {
    renderPanorama()

    const order = await openDetail('查看完成訂單規則與算例')
    expect(within(order).getByText('商家：3 + 1 = 4 件 → 奶茶 +4 分。')).toBeInTheDocument()
    expect(within(order).getByText('用戶：珍珠奶茶、芋圓奶茶共 2 種不同商品 → 奶茶 +2 分。')).toBeInTheDocument()
    expect(within(order).getByText('不同商品命中同一標籤時，用戶各計 1 次、商家按總件數累加——不是同標籤只計 1 次。')).toBeInTheDocument()
    expect(within(order).getByText(/教學值 1 為預設加分，不代表服務端現值/)).toBeInTheDocument()
    fireEvent.click(within(order).getByRole('button', { name: /關閉詳情/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const favourite = await openDetail('查看收藏商家規則與算例')
    expect(within(favourite).getByText('用戶奶茶 11 分、甜品 1 分；甜品已新增但未達門檻，不進入 B。')).toBeInTheDocument()
    expect(within(favourite).getByText('商家側奶茶、甜品分數不變。')).toBeInTheDocument()
    expect(within(favourite).getByText(/既有策略未定義重複收藏、取消後再收藏的計分週期/)).toBeInTheDocument()
    fireEvent.click(within(favourite).getByRole('button', { name: /關閉詳情/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const lifecycle = await openDetail('查看新標籤建立與分值累加規則與算例')
    const table = within(lifecycle).getByRole('table')
    expect(within(table).getByRole('columnheader', { name: '行為' })).toBeInTheDocument()
    expect(within(table).getByRole('rowheader', { name: '收藏商家' })).toBeInTheDocument()
    expect(within(table).getByText('本策略未定義被收藏加分，保持不變')).toBeInTheDocument()
    expect(within(lifecycle).getByText('新增 ≠ 達標；達標 ≠ 入選')).toBeInTheDocument()
    expect(within(lifecycle).getByText('匿名教學示例，非當前真實配置或真實畫像。')).toBeInTheDocument()
  })

  it('规则出处可区分：标签计分策略既有规则、扩展说明、文档公式三类不混同', async () => {
    renderPanorama()

    const policy = await openDetail('查看商家標籤來源規則與算例')
    expect(within(policy).getByText('標籤計分策略既有規則')).toBeInTheDocument()
    expect(within(policy).queryByText('擴展說明 · 非文檔公式')).toBeNull()
    fireEvent.click(within(policy).getByRole('button', { name: /關閉詳情/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const exploration = await openDetail('查看候選與履約准入公式詳情')
    expect(within(exploration).getAllByText('擴展說明 · 非文檔公式').length).toBeGreaterThanOrEqual(1)
    expect(within(exploration).queryByText('標籤計分策略既有規則')).toBeNull()
    fireEvent.click(within(exploration).getByRole('button', { name: /關閉詳情/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // 衰变卡同时含文档公式与策略说明：两者都必须标出各自出处
    const decay = await openDetail('查看衰變、閒置清理與上限公式詳情')
    // 文档公式标题来自 trafficFormulaSpec（投流 PRD 真源），与策略说明的出处标记并存
    expect(within(decay).getByText('衰减次数')).toBeInTheDocument()
    expect(within(decay).getByText('標籤計分策略既有規則')).toBeInTheDocument()
    expect(within(decay).getByText(/上限已配置保存，尚未接入試算或真實畫像計算/)).toBeInTheDocument()
  })

  it('未接入与未定义边界如实透出，不把配置保存说成真实闭环已上线', async () => {
    const { container } = renderPanorama()
    expect(container.querySelector('.traffic-panorama__notice')?.textContent).toContain('真實訂單事件、畫像重算與推薦執行端尚未接入')

    const boundary = await openDetail('查看不計分行為與邊界規則與算例')
    expect(within(boundary).getByText('曝光、點擊、瀏覽等輕行為不建立也不累加標籤分；僅下單或支付、尚未完成的訂單不產生訂單標籤加分。')).toBeInTheDocument()
    // 模块规则与策略说明各有一句退款口径，措辞不同，需分别钉住
    expect(within(boundary).getByText('取消、全額退款訂單不產生新加分；既有策略未定義已完成訂單事後退款的補償方式，本圖不自行推導扣回規則。')).toBeInTheDocument()
    expect(within(boundary).getByText('取消、全額退款訂單不產生新加分；既有策略未定義已完成訂單事後退款的補償方式，本圖不推導扣回規則。')).toBeInTheDocument()
    expect(within(boundary).getByText(/真實消費者訂單事件、收藏事件、標籤畫像重算與推薦執行端尚未接入/)).toBeInTheDocument()
  })

  it('层跳转有可见反馈；时间分支按钮直接打开衰变详情；页面保持只读且不产生任何请求', async () => {
    const open = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const onBack = vi.fn()
    const { container } = renderPanorama(onBack)

    // 目标层已在视口内时 scrollIntoView 位移极小，必须靠高亮给出反馈
    fireEvent.click(screen.getByRole('button', { name: /回到准入門檻層/ }))
    expect(container.querySelector('.traffic-layer--admission .traffic-layer__heading h2')).toHaveClass('traffic-layer__heading-flash')

    fireEvent.click(screen.getByRole('button', { name: '查看衰變與閒置清理' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('衰减次数')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /關閉詳情/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // 关闭后焦点不得滞留在已卸载的弹层里
    expect(document.activeElement?.closest('.ant-modal')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /返\s?回/ }))
    expect(onBack).toHaveBeenCalledTimes(1)

    // 只读：没有任何可编辑控件；浏览与开关详情都不发请求、不读画像、不扣量
    expect(container.querySelector('input, select, textarea')).toBeNull()
    expect(open).not.toHaveBeenCalled()
  })

  it('切换语言后界面文案与模块数据一起切换（模块级 i18n.t 需随语言重算）', async () => {
    renderPanorama()
    expect(screen.getByRole('heading', { level: 1, name: '投流廣告 · 算法全景' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '01標籤來源層' })).toBeInTheDocument()

    await act(async () => { await i18n.changeLanguage('en') })

    expect(screen.getByRole('heading', { level: 1, name: 'Traffic ads · Algorithm panorama' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '01Tag origin layer' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View rules and examples for Merchant tag origin' })).toBeInTheDocument()
  })

  it.each([['zh-TW', '標籤截斷豁免'], ['zh-CN', '标签截断豁免'], ['en', 'Tag truncation exemption']])('豁免全景展示当前范围、翻译字段和原文基线，切回关闭即恢复：%s', async (language, label) => {
    await i18n.changeLanguage(language)
    const page = (enabled: boolean) => <ConfigProvider theme={{ token: { motion: false } }}>
      <TrafficPanorama values={{ matchingIncludeSubthresholdTags: enabled }} onBack={() => {}} />
    </ConfigProvider>
    const view = render(page(true))
    expect(view.container.querySelector('.traffic-panorama__time-branch')).not.toHaveTextContent(i18n.t('recommend.trafficPanorama.ui.timeBody'))
    expect(screen.getByLabelText(i18n.t('recommend.trafficCfg.truncation.modeAria'))).toHaveTextContent(i18n.t('recommend.trafficCfg.truncation.summaryOn'))
    const dialog = await openDetail(i18n.t('recommend.trafficPanorama.ui.detailFormulaAria', { module: i18n.t('recommend.trafficPanorama.modules.vector.title') }))
    expect(within(dialog).getByText(label)).toBeInTheDocument()
    expect(within(dialog).getByText(i18n.t('recommend.trafficCfg.truncation.onBody'))).toBeInTheDocument()
    expect(dialog).toHaveTextContent(i18n.t('recommend.trafficCfg.truncation.baselineNote'))
    view.rerender(page(false))
    expect(dialog).not.toHaveTextContent(i18n.t('recommend.trafficCfg.truncation.baselineNote'))
    expect(dialog).toHaveTextContent(i18n.t('recommend.trafficCfg.truncation.summaryOff'))
    expect(buildPanoramaModules({ matchingIncludeSubthresholdTags: true }).find(m => m.id === 'coverage'))
      .toEqual(buildPanoramaModules({ matchingIncludeSubthresholdTags: false }).find(m => m.id === 'coverage'))
    expect(view.container.querySelector('.traffic-panorama__time-branch')).toHaveTextContent(i18n.t('recommend.trafficPanorama.ui.timeBody'))
    view.unmount()
  })

  it('数据层按语言生成：层、模块、规则说明三处 key 齐备且不为空', () => {
    const layers = buildPanoramaLayers()
    const modules = buildPanoramaModules({})
    const lessons = buildPanoramaLessons()

    expect(layers).toHaveLength(8)
    expect(modules).toHaveLength(23)
    expect(Object.keys(lessons)).toHaveLength(23)
    expect(layers.find(layer => layer.id === 'output')?.handoff).toBeTruthy()

    const required = [
      ...layers.flatMap(layer => [layer.title, layer.summary, layer.flow]),
      ...modules.flatMap(module => [module.title, module.summary, module.params, module.condition, ...module.details.flatMap(detail => [detail.title, detail.text])]),
    ]
    // 任何一项回落到裸 key 都说明语言包缺键
    expect(required.filter(text => text.startsWith('recommend.trafficPanorama.'))).toEqual([])
    expect(required.every(text => text.trim().length > 0)).toBe(true)
  })
})
