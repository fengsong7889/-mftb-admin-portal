/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef, useState } from 'react'

/**
 * 实际阅读时长：仅前台且60秒内有交互才累计。
 * 预览、后台、空闲暂停；不能作为已读/签收/绩效依据。
 * 不逐秒写库——本地累计，组件卸载或超时时一次性回调。
 */
export function useReadingTime(versionId: string, isPreview: boolean, enabled: boolean) {
  const [seconds, setSeconds] = useState(0)
  const lastActivity = useRef(Date.now())
  const accumulated = useRef(0)
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (!versionId || !enabled) { setSeconds(0); accumulated.current = 0; return }
    const bump = () => { lastActivity.current = Date.now() }
    const events: (keyof DocumentEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'scroll']
    events.forEach(evt => document.addEventListener(evt, bump, { passive: true }))
    tickRef.current = setInterval(() => {
      if (document.visibilityState !== 'visible' || isPreview) return
      if (Date.now() - lastActivity.current > 60_000) return
      accumulated.current += 1
      setSeconds(accumulated.current)
    }, 1000)
    return () => {
      events.forEach(evt => document.removeEventListener(evt, bump))
      if (tickRef.current) clearInterval(tickRef.current)
    }
  }, [versionId, isPreview, enabled])

  // 切换版本时重置
  useEffect(() => { accumulated.current = 0; setSeconds(0); lastActivity.current = Date.now() }, [versionId])

  const minutes = Math.floor(seconds / 60)
  const display = minutes > 0 ? `${minutes} 分鐘` : `${seconds} 秒`
  return { seconds, minutes, display }
}
