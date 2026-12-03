/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Tooltip } from 'antd'
import type { TooltipProps } from 'antd'

/**
 * 单行截断文本：只在真的放不下时才出省略号与悬浮全名。
 * <p>
 * 团购商品名普遍很长（例：「【19店適用】100元代金券（新花城超級市場）【新】」），
 * 直接渲染会把格子、购物车行、商品卡片撑成十几行、排版错乱；这里统一收成一行，
 * 全名交给悬浮层。未超宽的名称不弹悬浮，避免短名称也被打扰。
 * 格子内 / 购物车列 / 當前所選 / 已选商品池卡片 / 支付明细共用本组件，保证口径一致。
 */
export default function TruncatedText({ text, style, placement = 'top' }: {
  text?: string
  /** 调用方控制字号/颜色/宽度；三件截断属性由组件兜底写入，不接受覆盖 */
  style?: CSSProperties
  placement?: TooltipProps['placement']
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [truncated, setTruncated] = useState(false)

  const measure = useCallback(() => {
    const el = ref.current
    // +1 容差：亚像素取整会让本来放得下的文本刚好溢出 1px，误判成截断就多弹一层悬浮
    if (el) setTruncated(el.scrollWidth > el.clientWidth + 1)
  }, [])

  useEffect(() => { measure() }, [text, measure])

  if (!text) return null
  return <Tooltip title={truncated ? text : ''} placement={placement} mouseEnterDelay={0.15} overlayStyle={{ maxWidth: 360 }}>
    <span
      ref={ref}
      onMouseEnter={measure}
      style={{ display: 'block', ...style, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
    >
      {text}
    </span>
  </Tooltip>
}
