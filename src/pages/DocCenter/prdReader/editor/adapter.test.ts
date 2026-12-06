/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * PrdBlock ⇄ PM 文档 往返保真单测（M2 数据闸门）。
 *
 * 两条性质：
 * A. 语义保真：docToBlocks(blocksToDoc(blocks)) 与 blocks 在 id/type/text/formats/lists/
 *    listKind/rows/mathDisplay/src/width/caption 上等价（未改块零丢失）。
 * B. 幂等无漂移：blocksToDoc(docToBlocks(doc)) 与原 doc JSON 深度相等（反复编辑不漂移）。
 */
import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import type { PrdBlock } from '../data'
import { prdEditorExtensions } from './schema'
import { blocksToDoc, docToBlocks, type PMNodeJSON } from './adapter'

const schema = getSchema(prdEditorExtensions)

/** blocks → PM doc（经真实 schema 校验，非法结构会在此抛错） */
function toDoc(blocks: PrdBlock[]) {
  return schema.nodeFromJSON(blocksToDoc(blocks) as any)
}
/** 一次完整往返 */
function roundTrip(blocks: PrdBlock[]): PrdBlock[] {
  return docToBlocks(toDoc(blocks))
}
/** 幂等：doc JSON 稳定 */
function assertIdempotent(blocks: PrdBlock[]) {
  const doc1 = blocksToDoc(blocks) as PMNodeJSON
  const doc2 = blocksToDoc(roundTrip(blocks)) as PMNodeJSON
  expect(doc2).toEqual(doc1)
}

describe('prd editor adapter · 文本块', () => {
  it('简单段落：id/type/text 原样', () => {
    const blocks: PrdBlock[] = [{ id: 'b1', type: 'p', text: '你好世界' }]
    expect(roundTrip(blocks)).toEqual([{ id: 'b1', type: 'p', text: '你好世界' }])
    assertIdempotent(blocks)
  })

  it('空文本段落：保留一个空行，不产出 formats/lists', () => {
    const blocks: PrdBlock[] = [{ id: 'e1', type: 'p', text: '' }]
    expect(roundTrip(blocks)).toEqual([{ id: 'e1', type: 'p', text: '' }])
    assertIdempotent(blocks)
  })

  it('多行段落：\\n 双向可逆', () => {
    const blocks: PrdBlock[] = [{ id: 'm1', type: 'p', text: '第一行\n第二行\n\n第四行' }]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })

  it('h3 / quote 类型保留', () => {
    const blocks: PrdBlock[] = [
      { id: 'h1', type: 'h3', text: '標題' },
      { id: 'q1', type: 'quote', text: '引用內容' },
    ]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })

  it('行内格式：粗体/斜体/下划线/颜色/字号区间还原', () => {
    const blocks: PrdBlock[] = [{
      id: 'f1', type: 'p', text: 'abcdef',
      formats: [
        { start: 0, end: 2, bold: true },
        { start: 2, end: 3, italic: true },
        { start: 3, end: 4, underline: true },
        { start: 4, end: 5, color: 'danger' },
        { start: 5, end: 6, size: 'lg' },
      ],
    }]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })

  it('叠加格式：同一段同时粗体+颜色+字号', () => {
    const blocks: PrdBlock[] = [{
      id: 'f2', type: 'p', text: '重要提示',
      formats: [{ start: 0, end: 4, bold: true, color: 'danger', size: 'lg' }],
    }]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })

  it('跨行格式：formats 区间跨越 \\n 时按行裁剪，换行不承载样式', () => {
    const blocks: PrdBlock[] = [{
      id: 'f3', type: 'p', text: 'ab\ncd',
      formats: [{ start: 0, end: 5, bold: true }], // 覆盖 'ab\ncd' 全部（含 \n 位）
    }]
    const rt = roundTrip(blocks)
    expect(rt[0].text).toBe('ab\ncd')
    // 换行处不产出样式：拆成两段粗体（行0 'ab'、行1 'cd'）
    expect(rt[0].formats).toEqual([
      { start: 0, end: 2, bold: true },
      { start: 3, end: 5, bold: true },
    ])
    assertIdempotent(blocks)
  })
})

describe('prd editor adapter · 列表', () => {
  it('li 块级有序列表：listKind 保留，lists 恒空', () => {
    const blocks: PrdBlock[] = [{ id: 'l1', type: 'li', text: '第一项', listKind: 'ol' }]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })

  it('li 缺省 listKind：不写出 ul（阅读页缺省即圆点），保住存量块字节稳定', () => {
    const blocks: PrdBlock[] = [{ id: 'l2', type: 'li', text: '无标记项' }]
    const rt = roundTrip(blocks)
    expect(rt).toEqual(blocks)
    expect(rt[0].listKind).toBeUndefined()
    assertIdempotent(blocks)
  })

  it('li 多行：块级标记，续行仅缩进，不产出行级 lists；显式 ul 也不回写', () => {
    const blocks: PrdBlock[] = [{ id: 'l3', type: 'li', text: '首行\n续行', listKind: 'ul' }]
    const rt = roundTrip(blocks)
    expect(rt[0]).toEqual({ id: 'l3', type: 'li', text: '首行\n续行' })
    expect(rt[0].lists).toBeUndefined()
    assertIdempotent(blocks)
  })

  it('p 块内行级列表：lists 行区间还原', () => {
    const blocks: PrdBlock[] = [{
      id: 'l4', type: 'p', text: '普通行\n列表行一\n列表行二',
      lists: [{ start: 4, end: 8, kind: 'ol' }, { start: 9, end: 13, kind: 'ol' }],
    }]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })
})

describe('prd editor adapter · 原子对象块', () => {
  it('math 块：latex 存 text，mathDisplay 缺省不写出（阅读页按 !== false 判为 display）', () => {
    const blocks: PrdBlock[] = [{ id: 'x1', type: 'math', text: 'A = \\pi r^2' }]
    const rt = roundTrip(blocks)
    expect(rt[0]).toEqual(blocks[0]) // 未改块字节稳定
    expect(rt[0].mathDisplay).toBeUndefined()
    assertIdempotent(blocks)
  })

  it('math 块：mathDisplay=false 保留', () => {
    const blocks: PrdBlock[] = [{ id: 'x2', type: 'math', text: 'x^2', mathDisplay: false }]
    expect(roundTrip(blocks)[0].mathDisplay).toBe(false)
    assertIdempotent(blocks)
  })

  it('table 块：rows 原样（含 ragged 行，不因往返被补齐）', () => {
    const blocks: PrdBlock[] = [{ id: 't1', type: 'table', text: '', rows: [['表头A', '表头B'], ['1'], ['2', '3', '4']] }]
    const rt = roundTrip(blocks)
    expect(rt[0].rows).toEqual([['表头A', '表头B'], ['1'], ['2', '3', '4']])
    assertIdempotent(blocks)
  })

  it('image 块：src/width/caption 保留', () => {
    const blocks: PrdBlock[] = [{ id: 'i1', type: 'image', text: 'asset:42', width: 75, caption: '來源截圖' }]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })

  it('image 块：无 caption 时不产出空 caption 字段', () => {
    const blocks: PrdBlock[] = [{ id: 'i2', type: 'image', text: 'asset:7' }]
    const rt = roundTrip(blocks)
    expect(rt[0]).toEqual({ id: 'i2', type: 'image', text: 'asset:7', width: 100 })
    expect(rt[0].caption).toBeUndefined()
  })
})

describe('prd editor adapter · UTF-16 与混合序列', () => {
  it('emoji（代理对）偏移按 UTF-16 计，格式区间不越界', () => {
    // 'a😀b' 的 UTF-16 长度 = 1 + 2 + 1 = 4；粗体覆盖 emoji（索引 1..3）
    const blocks: PrdBlock[] = [{ id: 'u1', type: 'p', text: 'a😀b', formats: [{ start: 1, end: 3, bold: true }] }]
    const rt = roundTrip(blocks)
    expect(rt[0].text).toBe('a😀b')
    expect(rt[0].formats).toEqual([{ start: 1, end: 3, bold: true }])
    assertIdempotent(blocks)
  })

  it('混合序列：文本/标题/列表/公式/表格/图片顺序与内容全保真', () => {
    const blocks: PrdBlock[] = [
      { id: 's-h', type: 'h3', text: '算法' },
      { id: 's-p', type: 'p', text: '说明：', formats: [{ start: 0, end: 3, bold: true, color: 'info' }] },
      { id: 's-li', type: 'li', text: '步骤一', listKind: 'ol' },
      { id: 's-x', type: 'math', text: '\\sum_{i=1}^{n} i' },
      { id: 's-t', type: 'table', text: '', rows: [['列1', '列2'], ['a', 'b']] },
      { id: 's-i', type: 'image', text: 'asset:9', width: 50, caption: '原型' },
      { id: 's-q', type: 'quote', text: '边界说明' },
    ]
    expect(roundTrip(blocks)).toEqual(blocks)
    assertIdempotent(blocks)
  })

  it('空章节：blocksToDoc 兜底一个空段落，往返后得到一个空 p', () => {
    const doc = blocksToDoc([])
    expect(doc.content?.length).toBe(1)
    const blocks = docToBlocks(schema.nodeFromJSON(doc as any))
    expect(blocks).toEqual([{ id: '', type: 'p', text: '' }])
  })
})
