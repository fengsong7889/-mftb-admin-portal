/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { afterEach, beforeEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider, Modal } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import TagDecaySettings from './index'
import { TAG_DECAY_FIELDS } from './store'
import i18n from '@/i18n'
import { fetchTagDecayPolicy, updateTagDecayPolicy, type TagDecayValues } from '@/api/tagDecay'
import { clearSessionCaches } from '@/utils/sessionCaches'
import { policyFixture } from './testFixtures'

const auth = vi.hoisted(() => ({ user: { username: 'tag-decay-test' }, hasPermission: vi.fn(() => true), hasMenuPermission: vi.fn(() => true) }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
// 使用真实语言包与插值，API 保持隔离，不能由 defaultValue 替身掩盖缺译。
vi.mock('@/api/tagDecay', async original => ({ ...await original<typeof import('@/api/tagDecay')>(), fetchTagDecayPolicy: vi.fn(), updateTagDecayPolicy: vi.fn() }))
let server = policyFixture()
beforeAll(async () => { configure({ asyncUtilTimeout: 5000 }); await i18n.changeLanguage('zh-TW') })
beforeEach(() => {
  // 命令式确认框挂在独立 Portal 上，RTL 清理不会卸载它；每个用例开始前必须显式销毁。
  Modal.destroyAll()
  clearSessionCaches()
  server = policyFixture()
  auth.hasPermission.mockReturnValue(true)
  vi.mocked(fetchTagDecayPolicy).mockReset().mockImplementation(async () => structuredClone(server))
  vi.mocked(updateTagDecayPolicy).mockReset().mockImplementation(async (scope, request) => {
    if (server.revision !== request.expectedRevision) throw new Error('規則已更新')
    server = scope === 'global' ? { ...server, revision: server.revision + 1, values: request.values as TagDecayValues }
      : { ...server, revision: server.revision + 1, channelOverrides: { ...server.channelOverrides, [scope]: request.values } }
    return structuredClone(server)
  })
})
afterEach(() => Modal.destroyAll())
afterAll(() => configure({ asyncUtilTimeout: 1000 }))

async function mount() {
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}>
    <MemoryRouter initialEntries={['/promotion-algorithm?settings=tag-decay']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <TagDecaySettings />
    </MemoryRouter>
  </ConfigProvider>)
  await screen.findByRole('spinbutton', { name: '商家衰變週期' })
  return view
}

/** 命令式确认框关闭时有退场动画残留，按标题取当前那一个，避免命中上一个用例的离场节点。 */
async function dialogOf(title: string) {
  const titles = await screen.findAllByText(title)
  const dialog = titles.at(-1)?.closest('.ant-modal-confirm') as HTMLElement
  expect(dialog).not.toBeNull()
  return within(dialog)
}

describe('全局标签衰变页 UI', () => {
  it('加分规则双栏展示商家/用户口径并凸显关键数字', async () => {
    await mount()
    expect(screen.getByRole('heading', { name: '標籤加分規則' })).toBeInTheDocument()
    expect(screen.getAllByText('商家側・供給熱度')).toHaveLength(2)
    expect(screen.getAllByText('用戶側・偏好強度')).toHaveLength(2)
    expect(screen.getByText('供給畫像')).toBeInTheDocument()
    expect(screen.getByText('偏好畫像')).toBeInTheDocument()
    // +1／僅已完成／線性 等关键口径以品牌色数字徽标凸显，商家与用户各一组
    expect(screen.getAllByText('+1').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('僅已完成').length).toBeGreaterThanOrEqual(2)
    // 锁定非对称计分：商家走量、用户同类去重·异类累计（薯条＋薯片＋土豆丝→土豆+3）
    expect(screen.getAllByText('走量').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('同類去重')).toBeInTheDocument()
    expect(screen.getByText('+3')).toBeInTheDocument()
    expect(screen.getByText('每件完成商品')).toBeInTheDocument()
    expect(screen.getByText('每種商品')).toBeInTheDocument()
    expect(screen.getByText(/原始累計與推薦有效分分離/)).toBeInTheDocument()
  })

  it('两侧分别配置完整参数，闲置项留空不启用', async () => {
    const { container } = await mount()
    const grids = container.querySelectorAll('.tag-decay-fields')
    expect(grids.length).toBe(2)
    expect(container.querySelectorAll('.tag-decay-param')).toHaveLength(8)
    expect(screen.getByRole('spinbutton', { name: '商家衰變週期' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '商家無新增清理' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '用戶衰變週期' })).toBeInTheDocument()
    // B 饱和上限作为可配置项显式展示
    expect(screen.getByRole('spinbutton', { name: '商家有效分上限' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '用戶有效分上限' })).toBeInTheDocument()
    expect(screen.getByText(/飽和壓縮上限已作為配置保存/)).toBeInTheDocument()
    expect(screen.getAllByPlaceholderText('不啟用清理')).toHaveLength(2)
  })

  it('试算弹窗为宽敞模块化弹层，快捷案例与重置即时重算', async () => {
    await mount()
    fireEvent.click(screen.getAllByRole('button', { name: '衰變試算' })[0])
    expect(await screen.findByText('標籤有效分衰變試算 · 美食外賣')).toBeInTheDocument()
    // 三个模块分区（对齐自然流量计分面板），而非单行拥挤输入
    expect(screen.getByRole('heading', { name: '試算輸入' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '衰減推演' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '口徑說明' })).toBeInTheDocument()
    // 统一宽输入的可访问名
    expect(screen.getByRole('spinbutton', { name: '初始分' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '經過天數 t' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '距最後有效訂單新增' })).toBeInTheDocument()
    // 快捷案例：闲置清理边界 → 清零口径
    fireEvent.click(screen.getByRole('button', { name: '閒置清理邊界' }))
    await waitFor(() => expect(screen.getByText(/閒置達到 30 天，清零後/)).toBeInTheDocument())
    // 重置 → 回到周期衰减口径
    fireEvent.click(screen.getByRole('button', { name: '重置試算' }))
    await waitFor(() => expect(screen.getByText(/週期衰減後.*有效分/)).toBeInTheDocument())
  })

  it('默认只读，持编辑权限者点「编辑」后方可调整', async () => {
    await mount()
    const decayField = screen.getByRole('spinbutton', { name: '商家衰變週期' })
    expect(decayField).toBeDisabled()
    expect(screen.queryByRole('button', { name: /保\s*存/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /編輯/ }))
    expect(screen.getByRole('spinbutton', { name: '商家衰變週期' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /保\s*存/ })).toBeInTheDocument()
  })

  it('无编辑权限时不显示编辑入口，字段保持只读', async () => {
    auth.hasPermission.mockReturnValue(false)
    await mount()
    expect(screen.queryByRole('button', { name: /編輯/ })).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '商家衰變週期' })).toBeDisabled()
  })

  it('保存前先弹二次确认', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /編\s*輯/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '商家衰變週期' }), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    expect((await screen.findAllByText('確認保存全局預設？')).length).toBeGreaterThan(0)
    expect(updateTagDecayPolicy).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '返回編輯' }))
  })

  it('频道覆盖只提交差量，保存后重载仍保留，并可恢复继承', async () => {
    await mount()
    fireEvent.click(screen.getByRole('tab', { name: /團購到店/ }))
    fireEvent.click(screen.getByRole('button', { name: /編\s*輯團購到店/ }))
    const field = screen.getByRole('spinbutton', { name: '用戶衰變週期' })
    expect(field).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: '覆寫用戶衰變週期' }))
    fireEvent.change(field, { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: /保\s*存團購到店/ }))
    const confirm = await dialogOf('確認保存團購到店？')
    fireEvent.click(confirm.getByRole('button', { name: /確認保存/ }))
    await waitFor(() => expect(updateTagDecayPolicy).toHaveBeenCalledWith(3, { expectedRevision: 1, values: { userDecayDays: 45 } }))
    await waitFor(() => expect(screen.getByRole('button', { name: /編\s*輯團購到店/ })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '重新載入' }))
    await waitFor(() => expect(fetchTagDecayPolicy).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: '用戶衰變週期' })).toHaveValue('45'))
    fireEvent.click(screen.getByRole('button', { name: /編\s*輯團購到店/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: '覆寫用戶衰變週期' }))
    expect(screen.getByRole('spinbutton', { name: '用戶衰變週期' })).toHaveValue('14')
  })

  it('切换频道有未保存提醒，取消后保留草稿且不写 API', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /編\s*輯全局預設/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '用戶衰變週期' }), { target: { value: '28' } })
    fireEvent.click(screen.getByRole('tab', { name: /超市百貨/ }))
    const dialog = await dialogOf('放棄尚未保存的變更？')
    expect(dialog.getByText(/全局預設有 1 項變更尚未保存/)).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: '繼續編輯' }))
    expect(screen.getByRole('spinbutton', { name: '用戶衰變週期' })).toHaveValue('28')
    expect(updateTagDecayPolicy).not.toHaveBeenCalled()
  })

  it('衰变菜单用到的每个 i18n key 都已同时收录进 zh-TW 与 en', () => {
    const readRecommend = (lang: string) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `frontend/packages/i18n/src/i18n/locales/${lang}.json`), 'utf8')).recommend as Record<string, unknown>
    const leaf = (node: unknown, dotted: string) => dotted.split('.').reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], node)
    const source = ['index.tsx', 'store.ts'].map(f => fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Recommend/TagDecaySettings', f), 'utf8')).join('\n')
    // check:i18n 的引用解析只认 t('…') 字面量；Trans 的 i18nKey 与模板拼接的动态 key 靠本用例守住。
    const used = new Set<string>()
    for (const m of source.matchAll(/'recommend\.tagDecay\.([a-zA-Z0-9_.]+)'/g)) used.add(m[1])
    for (const m of source.matchAll(/i18nKey="recommend\.tagDecay\.([a-zA-Z0-9_.]+)"/g)) used.add(m[1])
    expect(used.size).toBeGreaterThan(60)
    for (const lang of ['zh-TW', 'en'] as const) {
      const ns = readRecommend(lang).tagDecay as Record<string, unknown>
      for (const key of used) expect(leaf(ns, key), `${lang} 缺 recommend.tagDecay.${key}`).toBeTruthy()
      // 字段 label 由 decayFieldKey 模板拼接，显式枚举逐个校验；单位复用全站既有键，不另造译法
      for (const name of Object.keys(TAG_DECAY_FIELDS)) expect(leaf(ns, `field.${name}`), `${lang} 缺 recommend.tagDecay.field.${name}`).toBeTruthy()
      expect(leaf(readRecommend(lang), 'scoreUnit'), `${lang} 缺 recommend.scoreUnit`).toBeTruthy()
      expect(leaf(readRecommend(lang), 'dayUnit'), `${lang} 缺 recommend.dayUnit`).toBeTruthy()
    }
    // 加分规则富文本必须保留 <c> 插槽，否则句中高亮会随翻译丢失
    expect(leaf(readRecommend('zh-TW').tagDecay, 'rules.m2Body')).toContain('<c>')
    expect(leaf(readRecommend('en').tagDecay, 'rules.u2Body')).toContain('<c>')
  })
})