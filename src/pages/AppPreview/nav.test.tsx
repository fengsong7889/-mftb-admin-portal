/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { StrictMode, type ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMobileNav, type MerchantScreen } from './nav'

beforeEach(() => { history.replaceState({}, ''); vi.spyOn(history, 'go').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('手机导航当前页状态与返回链路', () => {
  it('更新日期/视图不增加历史，也不清空订单列表前一层', () => {
    const push = vi.spyOn(history, 'pushState')
    const { result } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'orders' }))
    act(() => result.current.push({ key: 'orderDetail', orderNo: 'ORDER1' }))
    expect(result.current.stack).toHaveLength(2)
    act(() => result.current.updateCurrent?.({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19', promotionPeriod: { range: 'custom', from: '2026-12-17', to: '2026-12-19' } }))
    expect(result.current.stack).toHaveLength(2)
    expect(result.current.stack[0]).toEqual({ key: 'orders' })
    expect(result.current.current).toMatchObject({ section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19', promotionPeriod: { range: 'custom', from: '2026-12-17', to: '2026-12-19' } })
    expect(push).toHaveBeenCalledOnce()
    expect(history.go).not.toHaveBeenCalled()
    expect(result.current.canGoBack).toBe(true)
  })

  it('路径页回退时恢复原订单的日期和视图，不需要重新选择', () => {
    const { result } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'orders' }))
    act(() => result.current.push({ key: 'orderDetail', orderNo: 'ORDER1' }))
    act(() => {
      result.current.updateCurrent?.({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19', promotionPeriod: { range: 'custom', from: '2026-12-17', to: '2026-12-19' } })
      result.current.push({ key: 'promotionPaths', orderNo: 'ORDER1', recordKeys: ['R1'], date: '2026-12-19', dateFrom: '2026-12-17', dateTo: '2026-12-19' })
    })
    expect(result.current.stack).toHaveLength(3)
    act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { navDepth: 2 } })))
    expect(result.current.stack).toHaveLength(2)
    expect(result.current.current).toEqual({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19', promotionPeriod: { range: 'custom', from: '2026-12-17', to: '2026-12-19' } })
  })

  it('返回就地退一层：随后 popstate 落在更深的脏条目也不会吞点击（重挂载/栈历史脱钩回归）', () => {
    // 复现切门店时 MerchantShell 重挂载：新 hook 栈只 2 层，浏览器却停在上一实例压入的 navDepth=9 脏条目
    const backSpy = vi.spyOn(history, 'back').mockImplementation(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { navDepth: 9 } }))
    })
    const { result } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'orders' }))
    act(() => result.current.push({ key: 'orderDetail', orderNo: 'ORDER1' }))
    expect(result.current.stack).toHaveLength(2)

    act(() => result.current.back())

    // 点一次就退一层；那条脏 popstate 被 suppress 吞掉，不会再退到空栈
    expect(result.current.stack).toHaveLength(1)
    expect(result.current.current).toEqual({ key: 'orders' })
    expect(backSpy).toHaveBeenCalledOnce()
  })

  it('连点两次返回：每次各退一层，不会因异步 popstate 而多退或吞掉', () => {
    const pending: Event[] = []
    vi.spyOn(history, 'back').mockImplementation(() => {
      pending.push(new PopStateEvent('popstate', { state: { navDepth: 1 } }))
    })
    const { result } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'orders' }))
    act(() => {
      result.current.push({ key: 'orderDetail', orderNo: 'ORDER1' })
      result.current.push({ key: 'promotionPaths', orderNo: 'ORDER1' })
    })
    expect(result.current.stack).toHaveLength(3)

    act(() => result.current.back())
    act(() => result.current.back())

    // 两次点击就地各退一层 → 已到根屏（若仍依赖 popstate 回环，这里会因脏条目被吞一次）
    expect(result.current.stack).toHaveLength(1)
    // 两条待处理的 popstate 全部被 suppress 吞掉，不会把栈退到空
    act(() => { pending.forEach((e) => window.dispatchEvent(e)) })
    expect(result.current.stack).toHaveLength(1)
  })

  it('既有成功页 replace 清栈语义仍保留，不能与展示状态更新混用', () => {
    const { result } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'orders' }))
    act(() => result.current.push({ key: 'orderDetail', orderNo: 'ORDER1' }))
    act(() => result.current.replace({ key: 'success', orderNo: 'ORDER1', amount: 200 }))
    expect(result.current.stack).toEqual([{ key: 'success', orderNo: 'ORDER1', amount: 200 }])
    expect(result.current.canGoBack).toBe(false)
    expect(history.go).toHaveBeenCalledWith(-1)
  })

  it('StrictMode 下压栈和展示状态更新不重复写浏览器历史', () => {
    const push = vi.spyOn(history, 'pushState')
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>
    const { result } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'orders' }), { wrapper })
    act(() => result.current.push({ key: 'orderDetail', orderNo: 'ORDER1' }))
    act(() => result.current.updateCurrent?.({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion' }))
    expect(push).toHaveBeenCalledOnce()
    expect(result.current.stack).toHaveLength(2)
  })
})
