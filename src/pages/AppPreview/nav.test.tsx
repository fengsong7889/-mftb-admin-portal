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
    act(() => result.current.updateCurrent?.({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19' }))
    expect(result.current.stack).toHaveLength(2)
    expect(result.current.stack[0]).toEqual({ key: 'orders' })
    expect(result.current.current).toMatchObject({ section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19' })
    expect(push).toHaveBeenCalledOnce()
    expect(history.go).not.toHaveBeenCalled()
    expect(result.current.canGoBack).toBe(true)
  })

  it('路径页回退时恢复原订单的日期和视图，不需要重新选择', () => {
    const { result } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'orders' }))
    act(() => result.current.push({ key: 'orderDetail', orderNo: 'ORDER1' }))
    act(() => {
      result.current.updateCurrent?.({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19' })
      result.current.push({ key: 'promotionPaths', orderNo: 'ORDER1', recordKeys: ['R1'], date: '2026-12-19' })
    })
    expect(result.current.stack).toHaveLength(3)
    act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { navDepth: 2 } })))
    expect(result.current.stack).toHaveLength(2)
    expect(result.current.current).toEqual({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion', promotionView: 'list', promotionDate: '2026-12-19' })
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
