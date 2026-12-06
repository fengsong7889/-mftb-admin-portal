/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PrdAnnotation, PrdBlock } from './data'
import { renderBlockNode, renderMarkedText, renderTableRows } from './PrdBlockRenderer'
import { decorationKey, type SearchDecoration } from './search/decorations'
import { findReaderTarget, readerSelectionOffset } from './readerDom'
vi.mock('./PrdImage', () => ({ default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} /> }))
const hit = (start: number, end: number): SearchDecoration => ({ start, end, method: 'literal', hitId: 'hit1', current: true })

describe('统一正文渲染与搜索装饰', () => {
  it('搜索与行内格式、批注重叠仍保留正文和批注点击', () => {
    const block: PrdBlock = { id: 'p', type: 'p', text: '需求管理', formats: [{ start: 0, end: 2, bold: true }] }
    const annotation: PrdAnnotation = { id: 'ann', versionId: 'v', quote: '需求管理', comment: '意见', author: '读者', createdAt: '', likes: [], replies: [], segments: [{ blockId: 'p', start: 0, end: 4 }] }
    const onMark = vi.fn()
    const { container } = render(<div>{renderBlockNode(block, renderMarkedText(block, [annotation], null, onMark, [hit(1, 3)]), block.id)}</div>)
    expect(container.textContent).toBe('需求管理')
    expect(container.querySelectorAll('[data-search-hit="hit1"]')).toHaveLength(2)
    expect(container.querySelector('[style*="font-weight"]')).not.toBeNull()
    fireEvent.click(container.querySelector('[data-search-hit]')!)
    expect(onMark).toHaveBeenCalledWith('ann')
  })
  it('H1到H6沿用h3存储类型，未指定级别仍渲染h3', () => {
    const { container } = render(<div>{([1, 2, 3, 4, 5, 6] as const).map(level => renderBlockNode({ id: `h${level}`, type: 'h3', text: '标题', headingLevel: level }, '标题', String(level)))}{renderBlockNode({ id: 'old', type: 'h3', text: '旧标题' }, '旧标题', 'old')}</div>)
    for (const level of [1, 2, 3, 4, 5, 6]) expect(container.querySelector(`h${level}[data-block-id="h${level}"]`)).not.toBeNull()
    expect(container.querySelector('h3[data-block-id="old"]')).not.toBeNull()
  })
  it('表格续排单元格使用源坐标，高亮不增加批注锚属性', () => {
    const table: PrdBlock = { id: 't', type: 'table', text: '', rows: [['表头'], ['第一行'], ['需求管理']] }
    const decoration = new Map([[decorationKey('cell', { blockId: 't', row: 2, col: 0 }), [hit(0, 2)]]])
    const { container } = render(<div>{renderTableRows(table, 2, 3, 'fragment', decoration)}</div>)
    expect(container.querySelector('[data-reader-cell="2:0"]')?.textContent).toBe('需求管理')
    expect(container.querySelectorAll('[data-search-hit]')).toHaveLength(1)
    expect(container.querySelector('[data-block-id]')).toBeNull()
    expect(container.querySelector('thead')?.textContent).toBe('表头')
    expect(container.textContent).not.toContain('第一行')
  })
  it('图片alt与公式只提供阅读定位，不能误开放文本批注', () => {
    const image: PrdBlock = { id: 'img', type: 'image', text: 'asset:1', caption: '说明', alt: '替代文字' }
    const math: PrdBlock = { id: 'math', type: 'math', text: 'x^2' }
    const decoration = new Map([[decorationKey('alt', { blockId: 'img' }), [hit(0, 2)]], [decorationKey('latex', { blockId: 'math' }), [hit(0, 1)]]])
    const { container } = render(<div>{renderBlockNode(image, '', 'img', undefined, decoration)}{renderBlockNode(math, '', 'math', undefined, decoration)}</div>)
    expect(container.querySelector('img')?.alt).toBe('替代文字')
    expect(container.querySelectorAll('[data-reader-block-id]')).toHaveLength(2)
    expect(container.querySelector('[data-block-id]')).toBeNull()
    expect(container.querySelector('[data-reader-block-id="math"] .katex')).not.toBeNull()
  })
  it('软换行、emoji、列表编号和装饰嵌套不改变选区源偏移', () => {
    const paragraph: PrdBlock = { id: 'p', type: 'p', text: '第一行\n😀需求 管理', lists: [{ start: 4, end: 11, kind: 'ol' }] }
    const { container } = render(<div>{renderBlockNode(paragraph, renderMarkedText(paragraph, [], null, () => {}, [hit(6, 8)]), 'p')}</div>)
    const block = container.querySelector<HTMLElement>('[data-block-id]')!
    const match = container.querySelector('[data-search-hit]')!
    expect(readerSelectionOffset(block, match.firstChild!, 1, 0)).toBe(7)
    const prefix = container.querySelector('.prdr-rline-no')!
    expect(readerSelectionOffset(block, prefix.firstChild!, 1, 0)).toBe(4)
  })
  it('捕获组产生旁路装饰，不重复正文且不能注入HTML', () => {
    const block: PrdBlock = { id: 'p', type: 'p', text: '<img onerror=alert(1)>需求管理' }
    const range: SearchDecoration = { ...hit(21, 25), groups: [{ start: 23, end: 25, index: 1 }] }
    const { container } = render(<div>{renderBlockNode(block, renderMarkedText(block, [], null, () => {}, [range]), 'p')}</div>)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe(block.text)
    expect(container.querySelector('[data-search-groups="1"]')).not.toBeNull()
  })
  it('定位只查询指定可见页，排除隐藏测量器及其他页重复表头', () => {
    const { container } = render(<div>
      <div className="prdr-measure"><div data-reader-page-index="1"><p data-reader-block-id="p" data-search-hit="same">测量副本</p></div></div>
      <div data-reader-page-index="1"><p data-reader-block-id="p" data-search-hit="same">可见原文</p></div>
      <div data-reader-page-index="2"><p data-reader-block-id="p" data-search-hit="same">下一页</p></div>
    </div>)
    const anchor = { versionId: 'v', revision: 'r', sectionId: 's', targetKind: 'block' as const, blockId: 'p' }
    expect(findReaderTarget(container, anchor, 1, 'same')?.textContent).toBe('可见原文')
    expect(findReaderTarget(container, anchor, 2, 'same')?.textContent).toBe('下一页')
  })
})
