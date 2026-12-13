/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 快照大图全屏查看器（Lightbox）：左页长图缩略后细节不可读，点击弹出原始分辨率查看。
 *
 * 交互：滚轮/触控板捏合（ctrl/meta + wheel）缩放、普通滚轮上下滚动适配长图、
 * 双击在「适应宽度 / 100%」间切换、工具栏 ±/适应/1:1、Esc 或点击蒙层退出。
 * 缩放直接写 img 尺寸（非 transform），滚动容器度量与真实像素一致，长图滚动不漂移。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import {
  CloseOutlined, ColumnWidthOutlined, ExpandOutlined, MinusOutlined, PlusOutlined,
} from '@ant-design/icons'

const MIN_SCALE = 0.2
const MAX_SCALE = 4

interface PrdImageLightboxProps {
  src: string
  caption?: string
  onClose: () => void
}

export default function PrdImageLightbox({ src, caption, onClose }: PrdImageLightboxProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [natural, setNatural] = useState({ w: 0, h: 0 })
  const [scale, setScale] = useState<number | null>(null) // null = 适应宽度（待自然尺寸就绪）
  const [fitted, setFitted] = useState(false)

  const clamp = (v: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, v))

  /* 自然尺寸就绪后默认适应宽度（长图不超出视口，细节靠放大查看） */
  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    setNatural({ w: img.naturalWidth, h: img.naturalHeight })
    const box = scrollRef.current
    const avail = box ? box.clientWidth - 48 : img.naturalWidth
    setScale(s => s ?? clamp(Math.min(1, avail / img.naturalWidth)))
    setFitted(true)
  }

  /* 非被动 wheel：捏合（ctrl/meta）缩放需 preventDefault，普通滚轮留给容器滚动 */
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      setFitted(false)
      setScale(s => clamp((s ?? 1) * (e.deltaY < 0 ? 1.15 : 0.87)))
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const zoomBy = (factor: number) => { setFitted(false); setScale(s => clamp((s ?? 1) * factor)) }
  const fitWidth = useCallback(() => {
    const box = scrollRef.current
    if (!box || !natural.w) return
    setScale(clamp(Math.min(1, (box.clientWidth - 48) / natural.w)))
    setFitted(true)
  }, [natural.w])
  const toggleFit = () => {
    if (fitted) { setScale(1); setFitted(false) }
    else fitWidth()
  }

  const shown = scale ?? 1

  return (
    <div
      className="prdr-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={caption ? `配圖預覽：${caption}` : '配圖預覽'}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="prdr-lightbox-bar" onClick={e => e.stopPropagation()}>
        <span className="prdr-lightbox-cap" title={caption}>{caption || '章節配圖'}</span>
        <span className="prdr-lightbox-ops">
          <Button size="small" type="text" aria-label="縮小" icon={<MinusOutlined />} onClick={() => zoomBy(0.85)} />
          <span className="prdr-lightbox-pct">{Math.round(shown * 100)}%</span>
          <Button size="small" type="text" aria-label="放大" icon={<PlusOutlined />} onClick={() => zoomBy(1.18)} />
          <Button size="small" type="text" aria-label="適應寬度" icon={<ColumnWidthOutlined />} onClick={fitWidth}>適應</Button>
          <Button size="small" type="text" aria-label="原始尺寸" icon={<ExpandOutlined />} onClick={() => { setScale(1); setFitted(false) }}>1:1</Button>
          <Button size="small" type="text" aria-label="關閉預覽" icon={<CloseOutlined />} onClick={onClose} />
        </span>
      </div>
      <div className="prdr-lightbox-scroll" ref={scrollRef}>
        <div
          className="prdr-lightbox-canvas"
          style={natural.w > 0 ? { width: Math.round(natural.w * shown), height: Math.round(natural.h * shown) } : undefined}
        >
          <img src={src} alt={caption || '章節配圖'} draggable={false} onLoad={onLoad} onDoubleClick={toggleFit} />
        </div>
      </div>
    </div>
  )
}