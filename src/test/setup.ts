import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { act } from 'react'
import { afterEach, vi } from 'vitest'

/*
 * waitFor / findBy* 的默认超时是 1000ms。多文件并行时 antd + jsdom 在用例间抢 CPU，
 * 带防抖搜索 + 异步回填的用例（如交接人选取、瀑布流表单）偶发在 1s 内没等到，
 * 表现为“单独跑必过、全量跑随机红测”的假失败（且失败文件会轮换）。
 * 这里只抬高等待上限，不放宽任何断言：健康用例本来就在几十毫秒内命中。
 */
configure({ asyncUtilTimeout: 8000 })

// 每个测试后自动清理 DOM
// antd 的 message / notification 渲染在组件库自建的容器里，RTL 的 cleanup 管不到它们；
// 通知条的自动关闭定时器会在 jsdom 环境销毁之后才触发，React 此时读不到 window，
// 于是全量套件明明 0 个失败用例，仍以「Unhandled Errors」把退出码打成 1（归因文件
// 在 Sidebar / BusinessAiScenePanel 之间轮换，即典型的全局泄漏而非某个用例的问题）。
// 这里在每个用例结束就销毁静态通知，既防跨用例泄漏，也防环境拆除后回调。
// 取成员必须逐个容错：很多用例用 vi.mock('antd', () => ({ ... })) 只导出用到的那几个
// 组件，此时访问未导出的 notification 会被 Vitest 的 mock 拦截器直接抛错。
let antdStatic: Promise<unknown> | null = null
afterEach(async () => {
  cleanup()
  if (typeof window === 'undefined') return
  antdStatic ??= import('antd')
  const mod = await antdStatic as Record<string, unknown>
  // Modal.confirm 全仓 260+ 文件在用，其静态容器同样是不被 RTL 跟踪的 root；
  // 不随之 destroyAll，未落地的关闭 commit 会在 jsdom 销毁后触发，
  // 表现为全量套件随机红测的 window is not defined / Should not already be working。
  const statics: Array<[string, string]> = [
    ['message', 'destroy'],
    ['notification', 'destroy'],
    ['Modal', 'destroyAll'],
  ]
  for (const [member, method] of statics) {
    try {
      const api = mod[member] as Record<string, unknown> | undefined
      const fn = api?.[method]
      if (typeof fn === 'function') (fn as () => void)()
    } catch { /* 该用例只局部 mock 了 antd，拿不到静态方法时跳过清理 */ }
  }
  // destroyAll 走关闭动画，动画中的遮罩（pointer-events:none）会残留到下一用例、
  // 干扰其点击；antd 挂在 body 的这些非 RTL 跟踪容器直接同步拔除，返回干净 DOM。
  document.querySelectorAll('.ant-modal-root, .ant-modal-mask, .ant-modal-wrap').forEach((el) => el.remove())
  // 已排入 React scheduler 的渲染必须在 jsdom 存活时落地：单个 setTimeout(0) 只能顶到
  // 一层宏任务，scheduler 的 MessageChannel 队列会续排新任务，CI 仍有尾部 commit
  // 拖到环境拆除后报 window is not defined。act() 会同步抽干当前全部待发工作，
  // 比猜轮数可靠。IS_REACT_ACT_ENVIRONMENT 由 RTL 已置，重复赋 true 幂等。
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await act(async () => {
    await new Promise((resolve) => { setTimeout(resolve, 0) })
  })
})

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
  }
})()

// 以下两项都是浏览器全局对象，只对 jsdom 用例有意义。
// scripts/lib 下的门禁纯函数单测跑在 node 环境（文件首行 @vitest-environment node），
// 不加这道守卫会让它们在全局 setup 阶段就因 `window is not defined` 直接挂掉。
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {
    value: localStorageMock,
  })

  // Mock matchMedia
  Object.defineProperty(window, 'matchMedia', {
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

// jsdom 没有 ResizeObserver：甘特图等自适应组件在挂载时会用它测量容器宽度
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}
