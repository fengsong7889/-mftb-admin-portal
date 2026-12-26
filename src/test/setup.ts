import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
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
let antdStatic: Promise<typeof import('antd')> | null = null
afterEach(async () => {
  cleanup()
  if (typeof window === 'undefined') return
  antdStatic ??= import('antd')
  const { message, notification } = await antdStatic
  message.destroy()
  notification.destroy()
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
