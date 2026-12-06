/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 数学公式渲染块（KaTeX）。阅读页正文块与编辑页预览共用。
 *
 * 设计要点：
 * - `katex.render` 直写 ref 容器，不走 `dangerouslySetInnerHTML`（禁止清单）；
 * - `throwOnError:false`：LaTeX 解析失败原地红字显示源码片段，不炸页不空白；
 * - 同步渲染：隐藏测量器与页卡同构挂载时即产出真实高度，分页预算可直接读几何；
 * - 输出继承 `currentColor`，深浅主题零改动适配。
 */
import { useEffect, useRef } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'

interface PrdFormulaProps {
  /** LaTeX 源码（PrdBlock.text，type='math' 时） */
  latex: string
  /** 块级居中独行（display mode）；缺省 true */
  display?: boolean
  className?: string
  readerBlockId?: string
  searchHitId?: string
}

export default function PrdFormula({ latex, display = true, className, readerBlockId, searchHitId }: PrdFormulaProps) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    try {
      // 先自行清空再渲染：katex.render 内部会重写容器，但若容器曾被外部摘走/改写，
      // 留一行空串归零可保证本轮输出只来自本组件，不依赖 katex 的清理时机
      el.innerHTML = ''
      // output:'html'：不额外挂 MathML 副本，测量几何与翻页动画更稳定
      katex.render(latex || '', el, { displayMode: display, throwOnError: false, output: 'html' })
    } catch {
      // KaTeX 内部异常（非解析错误）兜底：退化为纯文本，绝不白屏
      el.textContent = latex
    }
  }, [latex, display])
  return (
    <div
      ref={ref}
      data-reader-block-id={readerBlockId}
      data-search-hit={searchHitId}
      className={`prdr-formula${display ? ' is-display' : ''}${className ? ` ${className}` : ''}`}
    />
  )
}
