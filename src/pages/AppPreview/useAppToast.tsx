/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons'

/** 轻提示类型：info 只有文字；success / fail 在文字上方带图标（与常见 APP Toast 一致） */
export type AppToastType = 'info' | 'success' | 'fail'

interface AppToastState {
  id: number
  content: string
  type: AppToastType
}

/** 默认停留时长：一句话的提示 2 秒内能读完，留一点余量 */
const DEFAULT_DURATION_MS = 2400

/**
 * 壳内轻提示（标准 APP Toast）。
 *
 * 为什么不用 antd message：message 挂在 body 上，提示会出现在浏览器顶部、手机壳之外
 * （2026-12-19 用户反馈，且叠加全局拦截器会弹两条）。APP 内提示必须收在手机屏里，
 * 样式按原生 Toast：屏幕居中、深色半透明、自动消失、不拦截点击。
 *
 * 用法：页面把 toastNode 渲染为 .ap-screen--dialog-host 的直接子节点（与 MerchantBottomSheet 同层），
 * 它会浮在底部面板之上。同一时刻只保留最新一条，新提示顶掉旧提示并重新计时。
 */
export function useAppToast(duration = DEFAULT_DURATION_MS, frozen = false): {
  showToast: (content: string, type?: AppToastType) => void
  toastNode: ReactNode
} {
  const [toast, setToast] = useState<AppToastState | null>(null)
  const timerRef = useRef<number | null>(null)
  const seqRef = useRef(0)

  const showToast = useCallback((content: string, type: AppToastType = 'info') => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current)
    seqRef.current += 1
    setToast({ id: seqRef.current, content, type })
    if (frozen) return
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setToast(null)
    }, duration)
  }, [duration, frozen])

  useEffect(() => () => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current)
  }, [])

  const toastNode = toast ? (
    <div className="ap-toast-layer">
      {/* key 随每条提示变化：连续提示时重新播放入场动画，商家能感知到「又提示了一次」 */}
      <div
        key={toast.id}
        className={`ap-toast${toast.type === 'info' ? '' : ' has-icon'}`}
        role={toast.type === 'fail' ? 'alert' : 'status'}
      >
        {toast.type === 'fail' && <CloseCircleOutlined className="ap-toast-icon" aria-hidden="true" />}
        {toast.type === 'success' && <CheckCircleOutlined className="ap-toast-icon" aria-hidden="true" />}
        <span className="ap-toast-text">{toast.content}</span>
      </div>
    </div>
  ) : null

  return { showToast, toastNode }
}
