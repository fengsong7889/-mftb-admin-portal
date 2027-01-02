/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { afterEach, beforeEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { configure, fireEvent, render, screen, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import TagDecaySettings from './index'
import { TAG_DECAY_FIELDS, TAG_SCORING_FIELDS } from './store'
import i18n from '@/i18n'
import { fetchTagPolicyV3, updateTagPolicyV3, type TagDecayValues, type TagScoringValues } from '@/api/tagDecay'
import { clearSessionCaches } from '@/utils/sessionCaches'
import { policyFixture } from './testFixtures'

const auth = vi.hoisted(() => ({ user: { username: 'tag-decay-test' }, hasPermission: vi.fn(() => true), hasMenuPermission: vi.fn(() => true) }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
// 使用真实语言包与插值，API 保持隔离，不能由 defaultValue 替身掩盖缺译。
vi.mock('@/api/tagDecay', async original => ({ ...await original<typeof import('@/api/tagDecay')>(), fetchTagPolicyV3: vi.fn(), updateTagPolicyV3: vi.fn() }))
let server = policyFixture()
// useFakeTimers 会替换全局 setTimeout；modalClick 需要真实宏任务让 React 冲刷渲染队列，先保留原生引用。
const realSetTimeout = globalThis.setTimeout

// 假定时器：代价是 RTL findBy 的轮询会被冻住，全部等待统一走 settle（推进虚拟时钟 + 冲刷 promise 链）；
// 收益是 store 的 Date.now 新鲜期/节流判定可复现，用例间不会出现意外的自动重新取数。
beforeAll(async () => { configure({ asyncUtilTimeout: 5000 }); await i18n.changeLanguage('zh-TW') })
beforeEach(() => {
  // Date 必须 fake：store 的新鲜期/节流比较用 Date.now，真实时钟会让残留的自动刷新
  // 在用例间意外重新取数，打乱精确的调用次数断言。
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  clearSessionCaches()
  server = policyFixture()
  auth.hasPermission.mockReturnValue(true)
  vi.mocked(fetchTagPolicyV3).mockReset().mockImplementation(async () => structuredClone(server))
  vi.mocked(updateTagPolicyV3).mockReset().mockImplementation(async (scope, request) => {
    if (server.revision !== request.expectedRevision) throw new Error('規則已更新')
    // JSON 克隆保留显式 null（上限停用），与真实服务端一致：上限为 null 也是有效配置。
    const body = JSON.parse(JSON.stringify(request)) as { values: TagDecayValues; scoringValues: TagScoringValues }
    server = { ...server, revision: server.revision + 1,
      channelValues: { ...server.channelValues, [scope]: body.values },
      channelScoring: { ...server.channelScoring, [scope]: body.scoringValues } }
    return structuredClone(server)
  })
})
afterEach(() => {
  vi.useRealTimers()
})
afterAll(() => configure({ asyncUtilTimeout: 1000 }))

/** 在假定时器下等待条件成立：交替推进虚拟时钟与冲刷微任务，直到断言通过或超时。 */
async function settle(assertion: () => void, timeoutMs = 5000): Promise<void> {
  let elapsed = 0
  for (;;) {
    try { assertion(); return } catch (error) {
      if (elapsed >= timeoutMs) { if (error instanceof Error) throw error; throw new Error(`settle 超时（${timeoutMs}ms 虚拟时间）`, { cause: error }) }
      await vi.advanceTimersByTimeAsync(200)
      elapsed += 200
    }
  }
}

async function mount() {
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}>
    <MemoryRouter initialEntries={['/promotion-algorithm?settings=tag-decay']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <TagDecaySettings />
    </MemoryRouter>
  </ConfigProvider>)
  await settle(() => { screen.getByRole('spinbutton', { name: '商家衰變週期' }) })
  return view
}

/** RTL cleanup 卸载不了命令式弹层 Portal，且 confirm 退场动画依赖已卸载组件的 callback ref 永远走不完，
 * 上个用例的确认框会以 ant-zoom-leave 状态长期滞留 DOM（getByRole 还会因 aria-hidden 整体跳过活动节点）。
 * 统一在查询层过滤退场容器，只保留活动节点。 */
const live = (elements: HTMLElement[]) => elements.filter(element => !element.closest('.ant-zoom-leave, .ant-fade-leave'))

// 新框始终追加在旧框之后：取最后一个活动节点即可，不要求“只剩一个”——
// 上个用例的框可能处于“已 destroyAll 但退场计时器还没被虚拟时钟推进”的中间态。
async function dialogOf(title: string) {
  const found = () => live(screen.getAllByText(title).map(node => node.closest('.ant-modal-confirm') as HTMLElement).filter(Boolean))
  await settle(() => { expect(found().length).toBeGreaterThan(0) })
  return within(found().at(-1)!)
}

const button = (name: RegExp | string) => {
  const matches = live(screen.getAllByRole('button', { name }))
  expect(matches.length).toBeGreaterThan(0)
  return matches[matches.length - 1]
}

/** 点击确认框按钮后 React 把渲染冲刷排在微任务里；测试同步续跑会把它饿住，
 * 组件停留在 confirming=true，后续按钮查询拿到过期 disabled 节点。先让出宏任务再推进虚拟时钟。 */
async function modalClick(element: HTMLElement) {
  click(element)
  await new Promise(resolve => { realSetTimeout(resolve, 0) })
  await vi.advanceTimersByTimeAsync(600)
}

/** jsdom 的 click 会先 focus 目标；store 的焦点监听会因此触发额外自动刷新，
 * 打乱“失败一次、重试成功”这类精确计数断言。页面级用例先 blur 再点，焦点行为由 store.test 专测。 */
const click = (element: HTMLElement) => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  fireEvent.click(element)
}

/** 页面已移除手动「檢查更新」入口，静默检查只能由窗口焦点触发：
 * 先把虚拟时钟推过 60s 新鲜期，再向 window 派发 focus 事件。 */
async function triggerAutoCheck() {
  await vi.advanceTimersByTimeAsync(61_000)
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  fireEvent(window, new Event('focus'))
}

describe('標籤計分策略页 UI（v3 各业务独立）', () => {
  it('商家用户上下分层，固定规则在问号中，加分示例保留两侧不同计数口径', async () => {
    const { container } = await mount()
    const scoring = screen.getByRole('heading', { name: /標籤加分規則/ }).closest('section')!
    const sides = scoring.querySelectorAll('.tag-decay-side')
    expect(sides).toHaveLength(2)
    expect(sides[0]).toHaveTextContent('商家側・供給熱度')
    expect(sides[1]).toHaveTextContent('用戶側・偏好強度')
    expect(container.querySelector('.tag-scoring-grid')).toBeNull()
    expect(container.querySelector('.tag-decay-previews')).toBeNull()
    for (const label of ['售出商品加分', '下單商品加分', '收藏加分']) {
      expect(within(scoring).getByRole('spinbutton', { name: label })).toHaveValue('1')
    }
    // 上限默认停用：不出现次数输入框
    expect(within(scoring).queryByRole('spinbutton', { name: '同訂單商品同標籤加分上限次數' })).toBeNull()
    click(screen.getByLabelText('標籤加分規則說明'))
    await settle(() => { expect(screen.getByText(/僅包含完成訂單商品與收藏商家/)).toBeInTheDocument() })
    // antd 图标会参与可及名计算（calculator加分試算），断言用正则而非全等。
    click(button(/加分試算/))
    await settle(() => { expect(screen.getByText(/標籤加分示例試算/)).toBeInTheDocument() })
    const trial = screen.getAllByText(/標籤加分示例試算/).at(-1)?.closest('.ant-modal-content') as HTMLElement
    expect(trial).not.toBeNull()
    expect(within(trial).getByText('商家：4 件 × 1 分')).toBeInTheDocument()
    expect(within(trial).getByText('+4 分')).toBeInTheDocument()
    expect(within(trial).getByText('用戶：2 種商品 × 1 分')).toBeInTheDocument()
    expect(within(trial).getByText('+2 分')).toBeInTheDocument()
    expect(within(trial).getByText('+1 分')).toBeInTheDocument()
  })

  it('两侧分别配置完整参数，闲置项留空不启用', async () => {
    const { container } = await mount()
    const grids = container.querySelectorAll('.tag-decay-fields')
    expect(grids.length).toBe(5)
    // 15 个参数块：三项加分 + 两项单标签有效分上限 + 一项同订单上限 + 八项衰变（含两项计分窗口）+ 一项内容化冷启动画像
    expect(container.querySelectorAll('.tag-decay-param')).toHaveLength(15)
    expect(screen.getByRole('spinbutton', { name: '商家衰變週期' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '商家無新增清理' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '用戶衰變週期' })).toBeInTheDocument()
    // 单标签上限作为可配置项显式展示（标签含帮助图标，可及名用正则匹配）
    const scoring = screen.getByRole('heading', { name: /標籤加分規則/ }).closest('section')!
    expect(within(scoring).getByRole('spinbutton', { name: /商家單標籤有效分上限/ })).toBeInTheDocument()
    expect(within(scoring).getByRole('spinbutton', { name: /用戶單標籤有效分上限/ })).toBeInTheDocument()
    const decay = screen.getByRole('heading', { name: /美食外賣 · 衰變參數/ }).closest('section')!
    expect(decay.querySelectorAll('.tag-decay-param')).toHaveLength(9)
    // 计分窗口可留空不启用
    expect(within(decay).getByRole('spinbutton', { name: /商家計分窗口/ })).toBeInTheDocument()
    expect(within(decay).getByRole('spinbutton', { name: /用戶計分窗口/ })).toBeInTheDocument()
    expect(screen.getAllByPlaceholderText('不啟用清理')).toHaveLength(2)
    expect(screen.getAllByPlaceholderText('留空＝不啟用')).toHaveLength(2)
    // 去全局后只剩三个业务 Tab，不再提供全局预设
    expect(screen.queryByRole('tab', { name: /全局/ })).toBeNull()
    expect(screen.getAllByRole('tab')).toHaveLength(3)
  })

  it('试算弹窗为宽敞模块化弹层，快捷案例与重置即时重算', async () => {
    await mount()
    click(button(/衰變試算/))
    await settle(() => { expect(screen.getByText('標籤有效分衰變試算 · 美食外賣')).toBeInTheDocument() })
    // 三个模块分区（对齐自然流量计分面板），而非单行拥挤输入
    expect(screen.getByRole('heading', { name: '試算輸入' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '衰減推演' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '口徑說明' })).toBeInTheDocument()
    // 统一宽输入的可访问名
    expect(screen.getByRole('spinbutton', { name: '初始分' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '經過天數 t' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '距最後有效訂單新增' })).toBeInTheDocument()
    // 快捷案例：闲置清理边界 → 清零口径
    click(button('閒置清理邊界'))
    await settle(() => { expect(screen.getByText(/閒置達到 30 天，清零後/)).toBeInTheDocument() })
    // 重置 → 回到周期衰减口径
    click(button(/重置試算/))
    await settle(() => { expect(screen.getByText(/週期衰減後.*有效分/)).toBeInTheDocument() })
  })

  it('默认只读，持编辑权限者点「编辑」后方可调整', async () => {
    await mount()
    const decayField = screen.getByRole('spinbutton', { name: '商家衰變週期' })
    expect(decayField).toBeDisabled()
    expect(screen.queryAllByRole('button', { name: /保\s*存/ })).toHaveLength(0)
    click(button(/編輯/))
    expect(screen.getByRole('spinbutton', { name: '商家衰變週期' })).not.toBeDisabled()
    expect(button(/保\s*存/)).toBeInTheDocument()
  })

  it('无编辑权限时不显示编辑入口，字段保持只读', async () => {
    auth.hasPermission.mockReturnValue(false)
    await mount()
    expect(screen.queryByRole('button', { name: /編輯/ })).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '商家衰變週期' })).toBeDisabled()
  })

  it('保存前先弹二次确认', async () => {
    await mount()
    click(button(/編\s*輯/))
    fireEvent.change(screen.getByRole('spinbutton', { name: '商家衰變週期' }), { target: { value: '12' } })
    click(button(/保\s*存/))
    const confirm = await dialogOf('確認保存美食外賣？')
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
    await modalClick(confirm.getByRole('button', { name: '返回編輯' }))
  })

  it('业务 Tab 提交完整参数，其它业务不受影响', async () => {
    await mount()
    fireEvent.click(screen.getByRole('tab', { name: /團購到店/ }))
    click(button(/編\s*輯團購到店/))
    const field = screen.getByRole('spinbutton', { name: '用戶衰變週期' })
    expect(field).not.toBeDisabled()
    fireEvent.change(field, { target: { value: '45' } })
    click(button(/保\s*存配置/))
    await modalClick((await dialogOf('確認保存團購到店？')).getByRole('button', { name: /確認保存/ }))
    await settle(() => { expect(updateTagPolicyV3).toHaveBeenCalledWith(3, {
      expectedRevision: 1, values: { ...policyFixture().channelValues[3], userDecayDays: 45 },
      scoringValues: policyFixture().channelScoring[3],
    }) })
    // 去全局后没有隐式传递：另外两个业务保持原值
    expect(server.channelValues[1].userDecayDays).toBe(14)
    expect(server.channelValues[2].userDecayDays).toBe(14)
    await triggerAutoCheck()
    await settle(() => { expect(fetchTagPolicyV3).toHaveBeenCalledTimes(2) })
    await settle(() => { expect(screen.getByRole('spinbutton', { name: '用戶衰變週期' })).toHaveValue('45') })
  })

  it('切换业务有未保存提醒，取消后保留草稿且不写 API', async () => {
    await mount()
    click(button(/編\s*輯美食外賣/))
    fireEvent.change(screen.getByRole('spinbutton', { name: '用戶衰變週期' }), { target: { value: '28' } })
    fireEvent.click(screen.getByRole('tab', { name: /超市百貨/ }))
    const dialog = await dialogOf('放棄尚未保存的變更？')
    expect(dialog.getByText(/美食外賣有 1 項變更尚未保存/)).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: '繼續編輯' }))
    expect(screen.getByRole('spinbutton', { name: '用戶衰變週期' })).toHaveValue('28')
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
  })

  it('只修改加分也能保存完整配置，重新读取后仍保留服务端值', async () => {
    await mount()
    click(button(/編輯/))
    fireEvent.change(screen.getByRole('spinbutton', { name: '售出商品加分' }), { target: { value: '5' } })
    click(button(/保存配置/))
    const confirm = await dialogOf('確認保存美食外賣？')
    expect(confirm.getByText('售出商品加分', { selector: 'span' })).toBeInTheDocument()
    expect(confirm.getByText(/僅本業務（美食外賣）/)).toBeInTheDocument()
    await modalClick(confirm.getByRole('button', { name: /確認保存/ }))
    await settle(() => { expect(updateTagPolicyV3).toHaveBeenCalledWith(1, {
      expectedRevision: 1, values: policyFixture().channelValues[1],
      scoringValues: { ...policyFixture().channelScoring[1], merchantOrderItemPoints: 5 },
    }) })
    await settle(() => { expect(button(/編輯/)).toBeInTheDocument() })
    await triggerAutoCheck()
    await settle(() => { expect(fetchTagPolicyV3).toHaveBeenCalledTimes(2) })
    expect(screen.getByRole('spinbutton', { name: '售出商品加分' })).toHaveValue('5')
    expect(server.channelScoring[1].merchantOrderItemPoints).toBe(5)
  })

  it('上限开关随本业务落库：启用写数值、停用写 null，并参与试算', async () => {
    await mount()
    click(button(/編\s*輯/))
    const cap = screen.getByRole('switch', { name: '同訂單商品同標籤加分上限' })
    expect(cap).toHaveAttribute('aria-checked', 'false')
    click(cap)
    const limit = screen.getByRole('spinbutton', { name: '同訂單商品同標籤加分上限次數' })
    expect(limit).toHaveValue('3')
    fireEvent.change(limit, { target: { value: '5' } })
    click(button(/加分試算/))
    await settle(() => {
      const trial = screen.getAllByText(/標籤加分示例試算/).at(-1)?.closest('.ant-modal-content') as HTMLElement
      expect(within(trial).getByText(/上限：5 種/)).toBeInTheDocument()
      expect(within(trial).getByText(/用戶：5 種商品 × 1 分（上限 5 種）/)).toBeInTheDocument()
      expect(within(trial).getByText('+5 分')).toBeInTheDocument()
    })
    click(button(/關\s*閉/))
    click(button(/保\s*存配置/))
    await modalClick((await dialogOf('確認保存美食外賣？')).getByRole('button', { name: /確認保存/ }))
    await settle(() => { expect(updateTagPolicyV3).toHaveBeenLastCalledWith(1, {
      expectedRevision: 1, values: policyFixture().channelValues[1],
      scoringValues: { ...policyFixture().channelScoring[1], userOrderTagCapLimit: 5 },
    }) })
    expect(server.channelScoring[1].userOrderTagCapLimit).toBe(5)
    // 停用上限＝写回 null，不是写 0
    click(button(/編\s*輯/))
    click(screen.getByRole('switch', { name: '同訂單商品同標籤加分上限' }))
    click(button(/保\s*存配置/))
    await modalClick((await dialogOf('確認保存美食外賣？')).getByRole('button', { name: /確認保存/ }))
    await settle(() => { expect(updateTagPolicyV3).toHaveBeenLastCalledWith(1, {
      expectedRevision: 2, values: server.channelValues[1],
      scoringValues: { ...server.channelScoring[1], userOrderTagCapLimit: null },
    }) })
    expect(server.channelScoring[1].userOrderTagCapLimit).toBeNull()
  })

  it('恢复默认把衰变与加分一起回落系统值', async () => {
    await mount()
    fireEvent.click(screen.getByRole('tab', { name: /團購到店/ }))
    click(button(/編\s*輯團購到店/))
    fireEvent.change(screen.getByRole('spinbutton', { name: '收藏加分' }), { target: { value: '9' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: '商家衰變週期' }), { target: { value: '60' } })
    click(button('恢復默認'))
    await modalClick((await dialogOf('將「團購到店」全部恢復為系統默認值？')).getByRole('button', { name: /恢復默認/ }))
    expect(screen.getByRole('spinbutton', { name: '收藏加分' })).toHaveValue('1')
    expect(screen.getByRole('spinbutton', { name: '商家衰變週期' })).toHaveValue('7')
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
  })

  it('自动检查不丢草稿，冲突差异呈现三份值且禁止旧版本保存', async () => {
    await mount()
    click(button(/編輯/))
    fireEvent.change(screen.getByRole('spinbutton', { name: '售出商品加分' }), { target: { value: '7' } })
    server = { ...server, revision: 2, channelScoring: { ...server.channelScoring, 1: { ...server.channelScoring[1], merchantOrderItemPoints: 2 } } }
    await triggerAutoCheck()
    await settle(() => { expect(screen.getByText(/遠端已更新至 V2/)).toBeInTheDocument() })
    expect(screen.getByRole('spinbutton', { name: '售出商品加分' })).toHaveValue('7')
    expect(button(/保存配置/)).toBeDisabled()
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
    click(button('查看差異'))
    await settle(() => { expect(screen.getByText('配置差異 · 美食外賣')).toBeInTheDocument() })
    const diff = screen.getAllByText('配置差異 · 美食外賣').at(-1)?.closest('.ant-modal-content') as HTMLElement
    expect(diff).not.toBeNull()
    const row = within(diff).getByText('售出商品加分').closest('tr')!
    expect(row).toHaveTextContent('1 分')
    expect(row).toHaveTextContent('2 分')
    expect(row).toHaveTextContent('7 分')
    await modalClick(within(diff).getByRole('button', { name: '繼續編輯' }))
    click(button('載入最新版本'))
    await modalClick((await dialogOf('放棄草稿並載入最新版本？')).getByRole('button', { name: /載入最新版本/ }))
    await settle(() => { expect(screen.getByRole('spinbutton', { name: '售出商品加分' })).toHaveValue('2') })
    expect(button(/編輯/)).toBeInTheDocument()
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
  })

  it('后台读取失败保留可编辑草稿，重试成功前禁止保存', async () => {
    await mount()
    click(button(/編輯/))
    fireEvent.change(screen.getByRole('spinbutton', { name: '下單商品加分' }), { target: { value: '6' } })
    vi.mocked(fetchTagPolicyV3).mockRejectedValueOnce(new Error('offline'))
    await triggerAutoCheck()
    await settle(() => { expect(screen.getByText(/更新檢查失敗/)).toBeInTheDocument() })
    expect(screen.getByRole('spinbutton', { name: '下單商品加分' })).toHaveValue('6')
    expect(screen.getByRole('spinbutton', { name: '下單商品加分' })).not.toBeDisabled()
    expect(button(/保存配置/)).toBeDisabled()
    click(button(/重\s?試/))
    await settle(() => { expect(button(/保存配置/)).not.toBeDisabled() })
    expect(screen.getByRole('spinbutton', { name: '下單商品加分' })).toHaveValue('6')
  })

  it('计分菜单用到的每个 i18n key 都已同时收录进 zh-TW 与 en', () => {
    const readRecommend = (lang: string) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `frontend/packages/i18n/src/i18n/locales/${lang}.json`), 'utf8')).recommend as Record<string, unknown>
    const leaf = (node: unknown, dotted: string) => dotted.split('.').reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], node)
    const source = ['index.tsx', 'store.ts'].map(f => fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Recommend/TagDecaySettings', f), 'utf8')).join('\n')
    // check:i18n 的引用解析只认 t('…') 字面量；Trans 的 i18nKey 与模板拼接的动态 key 靠本用例守住。
    const used = new Set<string>()
    for (const m of source.matchAll(/'recommend\.tagDecay\.([a-zA-Z0-9_.]+)'/g)) used.add(m[1])
    for (const m of source.matchAll(/i18nKey="recommend\.tagDecay\.([a-zA-Z0-9_.]+)"/g)) used.add(m[1])
    expect(used.size).toBeGreaterThan(50)
    for (const lang of ['zh-TW', 'en'] as const) {
      const ns = readRecommend(lang).tagDecay as Record<string, unknown>
      for (const key of used) expect(leaf(ns, key), `${lang} 缺 recommend.tagDecay.${key}`).toBeTruthy()
      // 字段 label 由 decayFieldKey 模板拼接，显式枚举逐个校验；单位复用全站既有键，不另造译法
      for (const name of Object.keys(TAG_DECAY_FIELDS)) expect(leaf(ns, `field.${name}`), `${lang} 缺 recommend.tagDecay.field.${name}`).toBeTruthy()
      for (const name of Object.keys(TAG_SCORING_FIELDS)) expect(leaf(ns, `scoring.field.${name}`), `${lang} 缺加分字段 ${name}`).toBeTruthy()
      // 上限不是网格字段，单独守住它的四条文案
      for (const key of ['cap.title', 'cap.unit', 'cap.off', 'cap.limitAria', 'cap.hint', 'cap.note']) {
        expect(leaf(ns, key), `${lang} 缺 recommend.tagDecay.${key}`).toBeTruthy()
      }
      expect(leaf(readRecommend(lang), 'scoreUnit'), `${lang} 缺 recommend.scoreUnit`).toBeTruthy()
      expect(leaf(readRecommend(lang), 'dayUnit'), `${lang} 缺 recommend.dayUnit`).toBeTruthy()
    }
    // 加分规则富文本必须保留 <c> 插槽，否则句中高亮会随翻译丢失
    expect(leaf(readRecommend('zh-TW').tagDecay, 'rules.m2Body')).toContain('<c>')
    expect(leaf(readRecommend('en').tagDecay, 'rules.u2Body')).toContain('<c>')
  })
})
