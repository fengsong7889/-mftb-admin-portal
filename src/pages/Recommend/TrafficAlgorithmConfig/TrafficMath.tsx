/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef } from 'react'
import katex from 'katex'
import { ClockCircleOutlined, InfoCircleOutlined } from '@ant-design/icons'
import { DOC_SOURCE, FORMULA_SPECS, type FormulaId } from './trafficFormulaSpec'
import 'katex/dist/katex.min.css'
import './TrafficMath.css'

/** 公式统一交给 KaTeX 渲染，与需求文档阅读页同一渲染方式。
 * 不再用 Unicode 上下标拼装公式，避免「下划线当角标」「除号当分式」的视觉错位。 */
export function TrafficMath({ latex, display = true, className }: { latex: string; display?: boolean; className?: string }) {
  const ref = useRef<HTMLElement | null>(null)
  // 块级与行内共用一个 ref 回调，避免为两种宿主元素各维护一份引用。
  const setRef = (el: HTMLDivElement | HTMLSpanElement | null) => { ref.current = el }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    try {
      // 与文档阅读页同法：先清空再渲染，解析失败原地退回源码文本，不白屏。
      el.innerHTML = ''
      katex.render(latex, el, { displayMode: display, throwOnError: false, output: 'html' })
    } catch {
      el.textContent = latex
    }
  }, [latex, display])
  const cls = `traffic-math${display ? ' traffic-math--display' : ' traffic-math--inline'}${className ? ` ${className}` : ''}`
  return display
    ? <div ref={setRef} className={cls} />
    : <span ref={setRef} className={cls} />
}

/** 文档公式块：公式 + 符号表 + 条件 + 文档标准算例 + 文档待修订项。
 * 全景、配置页问号说明、试算弹窗共用同一份内容，避免三处各自抄写漂移。 */
export function DocFormulaBlock({ specId, showExample = true, showPending = true }: {
  specId: FormulaId
  showExample?: boolean
  showPending?: boolean
}) {
  const spec = FORMULA_SPECS[specId]
  return (
    <div className="traffic-doc-formula">
      <div className="traffic-doc-formula__head">
        <span className="traffic-doc-formula__origin">{DOC_SOURCE.version} · {spec.section}</span>
        <strong>{spec.title}</strong>
      </div>
      <TrafficMath latex={spec.latex} />
      <dl className="traffic-doc-formula__symbols">
        {spec.symbols.map(item => <div key={item.symbol}><dt>{item.symbol}</dt><dd>{item.meaning}</dd></div>)}
      </dl>
      {spec.conditions.length > 0 && (
        <ul className="traffic-doc-formula__conditions">{spec.conditions.map(item => <li key={item}>{item}</li>)}</ul>
      )}
      {showExample && spec.example && (
        <div className="traffic-doc-formula__example">
          <h5>文档标准算例</h5>
          <p><b>输入</b>{spec.example.input}</p>
          <ol>{spec.example.steps.map(step => <li key={step}>{step}</li>)}</ol>
          <p className="traffic-doc-formula__result"><b>输出</b>{spec.example.result}</p>
        </div>
      )}
      {showPending && spec.pending?.map(item => (
        <p key={item} className="traffic-doc-formula__pending"><InfoCircleOutlined aria-hidden />{item}</p>
      ))}
      {showPending && spec.planned?.map(item => (
        <p key={item} className="traffic-doc-formula__planned"><ClockCircleOutlined aria-hidden />规划中（未实现）：{item}</p>
      ))}
    </div>
  )
}
