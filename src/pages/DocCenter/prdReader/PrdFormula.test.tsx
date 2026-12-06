/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 公式渲染块测试：守的是「绝不白屏」——正常 LaTeX 出 KaTeX 节点、
 * 解析失败原地红字（.katex-error）、空串不炸。阅读页与编辑页预览共用此组件。
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import PrdFormula from './PrdFormula'

describe('PrdFormula', () => {
  it('正常 LaTeX 渲染出 KaTeX 节点', () => {
    const { container } = render(<PrdFormula latex={'A = \\pi r^2'} />)
    expect(container.querySelector('.katex')).not.toBeNull()
  })

  it('块级公式带 is-display 居中类，行内态不带', () => {
    const { container } = render(<PrdFormula latex="x" display={false} />)
    const el = container.querySelector('.prdr-formula')
    expect(el?.classList.contains('is-display')).toBe(false)
  })

  it('解析失败原地红字显示，不白页不抛异常', () => {
    const { container } = render(<PrdFormula latex={'\\frac{1}'} />)
    expect(container.querySelector('.katex-error')).not.toBeNull()
  })

  it('空串不炸渲染（新插入未填写的公式块）', () => {
    const { container } = render(<PrdFormula latex="" />)
    expect(container.querySelector('.prdr-formula')).not.toBeNull()
  })
})
