/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import type { PrdAnnotation, PrdDocVersion } from '../data'
import { buildSearchProjection, documentRevision, formulaSearchText } from './projection'
import { PrdSearchIndex } from './engine'
import { DEFAULT_SEARCH_OPTIONS } from './types'

function document(): PrdDocVersion {
  return { id: 'v1', productKey: 'test', version: 'V1.0.0', title: '产品文档', summary: '', changeKind: 'feature', author: '作者', status: 'published', createdAt: '2026-12-06', sections: [
    { id: 's1', title: '第一章', figureImage: 'asset:999', figureAlt: '流程说明', caption: '流程说明', blocks: [
      { id: 'h1', type: 'h3', headingLevel: 1, text: '架构' },
      { id: 'h2', type: 'h3', headingLevel: 6, text: '接口' },
      { id: 'p', type: 'p', text: '需求管理', formats: [{ start: 0, end: 2, bold: true }] },
      { id: 'li', type: 'li', text: '列表内容' },
      { id: 'quote', type: 'quote', text: '引用内容' },
      { id: 't', type: 'table', text: '', rows: [['列名', '列名2'], ['甲', '需求管理']] },
      { id: 'math', type: 'math', text: 'A = \\pi r^2' },
      { id: 'image', type: 'image', text: 'data:image/png;base64,DO_NOT_INDEX', caption: '图片说明', alt: '图片替代文字' },
    ] },
  ] }
}
const annotation: PrdAnnotation = { id: 'ann1', versionId: 'v1', author: '读者', createdAt: '2026-12-06', quote: '需求管理', comment: '评审问题',
  likes: [], segments: [{ blockId: 'p', start: 0, end: 4 }], replies: [{ id: 'reply1', author: '作者', isAuthor: true, text: '已补充说明', createdAt: '2026-12-06' }] }

describe('结构化全文投影', () => {
  it('覆盖真实类型、独立alt和回复，不索引资源地址及重复引文', async () => {
    const projection = await buildSearchProjection(document(), [annotation])
    expect(new Set(projection.entries.map(item => item.kind))).toEqual(new Set(['title', 'body', 'list', 'quote', 'table', 'formula', 'image', 'annotation']))
    expect(projection.entries.some(item => item.field === 'alt' && item.text === '图片替代文字')).toBe(true)
    expect(projection.entries.some(item => item.field === 'reply' && item.anchor.replyId === 'reply1')).toBe(true)
    expect(projection.entries.filter(item => item.text === '流程说明')).toHaveLength(1)
    expect(projection.entries.some(item => /DO_NOT_INDEX|asset:|data:image/u.test(item.text))).toBe(false)
    expect(projection.entries.filter(item => item.kind === 'annotation').map(item => item.text)).toEqual(['评审问题', '已补充说明'])
  })
  it('同一表头只产生一个源字段，单元格记录原始行列', async () => {
    const projection = await buildSearchProjection(document(), [])
    const cells = projection.entries.filter(item => item.field === 'cell')
    expect(cells).toHaveLength(4)
    expect(cells.find(item => item.text === '需求管理')?.anchor).toMatchObject({ targetKind: 'cell', blockId: 't', row: 1, col: 1 })
  })
  it('标题层级构成路径但不创造不存在的中间标题', async () => {
    const projection = await buildSearchProjection(document(), [])
    expect(projection.entries.find(item => item.anchor.blockId === 'p')?.path).toEqual(['产品文档', '第一章', '架构', '接口'])
  })
  it('结构化索引可以搜索被行内格式分开的精确短语', async () => {
    const projection = await buildSearchProjection(document(), [])
    const response = new PrdSearchIndex(projection.entries).search({ ...DEFAULT_SEARCH_OPTIONS, query: '"需求管理"', kinds: ['body'] })
    expect(response.occurrenceTotal).toBe(1)
    expect(response.occurrences[0].anchor.blockId).toBe('p')
  })
  it('公式源码与渲染文本均可命中，渲染文本不含源码annotation', async () => {
    const projection = await buildSearchProjection(document(), [])
    const fields = projection.entries.filter(item => item.kind === 'formula')
    expect(fields).toHaveLength(2)
    const rendered = fields.find(item => item.field === 'mathText')!
    expect(rendered.text).toContain('π')
    expect(rendered.text).not.toContain('\\pi')
    const index = new PrdSearchIndex(projection.entries)
    expect(index.search({ ...DEFAULT_SEARCH_OPTIONS, query: 'π', kinds: ['formula'] }).groupTotal).toBe(1)
    expect(index.search({ ...DEFAULT_SEARCH_OPTIONS, query: 'pi', kinds: ['formula'], fuzzy: false }).groupTotal).toBe(1)
  })
  it('公式损坏仍保留源码，失败状态可被界面解释', async () => {
    const doc = document()
    doc.sections[0].blocks.push({ id: 'broken', type: 'math', text: '\\frac{1}' })
    const projection = await buildSearchProjection(doc, [])
    expect(projection.failedFormulaIds).toContain('broken')
    expect(projection.entries.filter(item => item.anchor.blockId === 'broken').map(item => item.field)).toEqual(['latex'])
    expect(formulaSearchText('')).toBe('')
  })
  it('批注锚定第一个仍然存在的段落，其他版本批注不混入', async () => {
    const projection = await buildSearchProjection(document(), [{ ...annotation, segments: [{ blockId: 'gone', start: 0, end: 4 }, ...annotation.segments] }, { ...annotation, id: 'foreign', versionId: 'v2' }])
    expect(projection.entries.find(item => item.field === 'comment')?.anchor.blockId).toBe('p')
    expect(projection.entries.some(item => item.anchor.annotationId === 'foreign')).toBe(false)
  })
  it('正文修订与批注索引修订分开，源内容变化会失效', async () => {
    const doc = document()
    const before = await buildSearchProjection(doc, [])
    const annotationsChanged = await buildSearchProjection(doc, [annotation])
    expect(before.entries[0].anchor.revision).toBe(annotationsChanged.entries[0].anchor.revision)
    expect(before.revision).not.toBe(annotationsChanged.revision)
    doc.sections[0].blocks[2].text = '已经改字'
    expect(documentRevision(doc)).not.toBe(before.entries[0].anchor.revision)
  })
  it('取消构建不返回半份索引', async () => {
    const abort = new AbortController()
    abort.abort()
    await expect(buildSearchProjection(document(), [], abort.signal)).rejects.toThrow('cancelled')
  })
})
