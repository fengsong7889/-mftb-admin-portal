/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 编辑器行为命令单测（M3）：在 jsdom 中用真实 Tiptap Editor 验证最易错的 ProseMirror 逻辑——
 * Enter 拆块（左保留 id、右得新 id）、Shift+Enter 软换行、块类型切换、增/删/移块。
 * 纯 doc 操作，不依赖浏览器布局；node view 不参与（用 schema.ts 的纯扩展集）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import type { PrdBlock } from '../data'
import { prdEditorExtensions } from './schema'
import { blocksToDoc, docToBlocks } from './adapter'
import {
  PrdBlockIdUniqueness, PrdKeymap, activeTopIndex, deleteTopBlock, insertObjectAfterSelection,
  insertTextBlockAfter, moveTopBlock, setBlockKind, setBlockListKind,
  softBreakLine, splitPrdBlock,
} from './behavior'

let editor: Editor | null = null

function makeEditor(blocks: PrdBlock[]): Editor {
  const el = document.createElement('div')
  document.body.appendChild(el)
  editor = new Editor({
    element: el,
    extensions: [...prdEditorExtensions, PrdBlockIdUniqueness, PrdKeymap],
    content: blocksToDoc(blocks) as any,
  })
  return editor
}
const blocks = (): PrdBlock[] => docToBlocks(editor!.state.doc)

afterEach(() => { editor?.destroy(); editor = null })

describe('prd editor behavior · Enter 拆块', () => {
  it('Enter 把当前块拆成两块：左保留 blockId，右得新 id，文本按光标切分', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'helloworld' }])
    ed.commands.setTextSelection(7) // 'hello' | 'world'（文本从 pos 2 起）
    splitPrdBlock(ed)
    const out = blocks()
    expect(out.length).toBe(2)
    expect(out[0].id).toBe('b1')
    expect(out[0].text).toBe('hello')
    expect(out[1].text).toBe('world')
    expect(out[1].id).not.toBe('b1')
    expect(out[1].id).toBeTruthy()
  })

  it('拆出的多个块 blockId 全局唯一（appendTransaction 去重）', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'abcd' }])
    ed.commands.setTextSelection(4) // 'ab' | 'cd'
    splitPrdBlock(ed)
    ed.commands.setTextSelection(4) // 仍在第一块内 'a' | 'b'
    splitPrdBlock(ed)
    const ids = blocks().map(b => b.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('Shift+Enter 软换行：同一块内新增一行，导出为 \\n', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'helloworld' }])
    ed.commands.setTextSelection(7)
    softBreakLine(ed)
    const out = blocks()
    expect(out.length).toBe(1)
    expect(out[0].id).toBe('b1')
    expect(out[0].text).toBe('hello\nworld')
  })
})

describe('prd editor behavior · 块级命令', () => {
  it('setBlockKind 切换段落→标题，保留 blockId 与文本', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: '標題文字' }])
    ed.commands.setTextSelection(2)
    setBlockKind(ed, 'h3')
    const out = blocks()
    expect(out[0].type).toBe('h3')
    expect(out[0].id).toBe('b1')
    expect(out[0].text).toBe('標題文字')
  })

  it('setBlockKind 切到 li：节点属性默认 ul，但缺省档不落盘（只写 ol）', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'item' }])
    ed.commands.setTextSelection(2)
    setBlockKind(ed, 'li')
    expect(blocks()[0].type).toBe('li')
    expect(blocks()[0].listKind).toBeUndefined()
    // 转有序要落盘，转回无序要回到隐式缺省（不能残留 ol）
    expect(setBlockListKind(ed, 'ol')).toBe(true)
    expect(blocks()[0].listKind).toBe('ol')
    expect(setBlockListKind(ed, 'ul')).toBe(true)
    expect(blocks()[0].listKind).toBeUndefined()
  })

  it('activeTopIndex：光标在首块首字符也能命中 0', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'one' }, { id: 'b2', type: 'p', text: 'two' }])
    ed.commands.setTextSelection(1)
    expect(activeTopIndex(ed)).toBeGreaterThanOrEqual(0)
  })

  it('activeTopIndex：NodeSelection 选中整个对象块时能定位到该块下标（否则对象块无法移/删）', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'one' }, { id: 'm1', type: 'math', text: 'x^2' }])
    // 文本块 nodeSize = 7（自身开/关 + prdLine 开/关 + 3 个字符），math 为 atom 块 nodeSize = 1
    ed.commands.setNodeSelection(7)
    expect(activeTopIndex(ed)).toBe(1)
    deleteTopBlock(ed)
    expect(blocks().map(b => b.id)).toEqual(['b1'])
  })

  it('activeTopIndex：选中首个对象块不得返回 -1（-1 会让首块/对象块的手柄不出现）', () => {
    const ed = makeEditor([{ id: 'm0', type: 'math', text: 'x^2' }, { id: 'b1', type: 'p', text: 'one' }])
    ed.commands.setNodeSelection(1) // 首个 atom 块的节点位置
    const idx = activeTopIndex(ed)
    expect(idx).toBeGreaterThanOrEqual(0)
    expect(idx).toBeLessThan(ed.state.doc.childCount)
  })

  it('setBlockListKind 跨块选区：选区触及的 li 块全部切换，不只改锚点块', () => {
    const ed = makeEditor([
      { id: 'l1', type: 'li', text: 'aaa' }, { id: 'l2', type: 'li', text: 'bbb' }, { id: 'l3', type: 'li', text: 'ccc' },
    ])
    // 每块 nodeSize=7：l1 占 1..8、l2 占 8..15、l3 占 15..22（均含闭包令牌）
    ed.commands.setTextSelection({ from: 3, to: 18 })
    expect(setBlockListKind(ed, 'ol')).toBe(true)
    // 选区 3..18 与三块都重叠（l3 从 15 开始），三块全切
    expect(blocks().map(b => b.listKind)).toEqual(['ol', 'ol', 'ol'])
    // 折叠光标在 l3 内（pos 17）：只改当前块，不波及已设好的 l1/l2
    ed.commands.setTextSelection(17)
    expect(setBlockListKind(ed, 'ul')).toBe(true)
    expect(blocks().map(b => b.listKind)).toEqual(['ol', 'ol', undefined])
  })

  it('insertTextBlockAfter 在当前块后插入新空块并给唯一 id', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'one' }])
    ed.commands.setTextSelection(2)
    insertTextBlockAfter(ed, 'p')
    const out = blocks()
    expect(out.length).toBe(2)
    expect(out[0].id).toBe('b1')
    expect(out[1].type).toBe('p')
    expect(out[1].text).toBe('')
    expect(out[1].id).not.toBe('b1')
  })

  it('deleteTopBlock 删除光标所在块', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'one' }, { id: 'b2', type: 'p', text: 'two' }])
    ed.commands.setTextSelection(2) // 在第一块
    deleteTopBlock(ed)
    const out = blocks()
    expect(out.length).toBe(1)
    expect(out[0].id).toBe('b2')
  })

  it('moveTopBlock 下移：交换相邻两块顺序，id 随内容一起移动', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'one' }, { id: 'b2', type: 'p', text: 'two' }])
    ed.commands.setTextSelection(2) // 光标在 b1
    moveTopBlock(ed, 1)
    const out = blocks()
    expect(out.map(b => b.id)).toEqual(['b2', 'b1'])
  })

  it('moveTopBlock 上移越界（首块再上移）为无操作', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'one' }, { id: 'b2', type: 'p', text: 'two' }])
    ed.commands.setTextSelection(2)
    const before = blocks().map(b => b.id)
    moveTopBlock(ed, -1) // b1 已在首位
    expect(blocks().map(b => b.id)).toEqual(before)
  })

  it('insertObjectAfterSelection 插入 math 原子块，位置在当前块之后', () => {
    const ed = makeEditor([{ id: 'b1', type: 'p', text: 'one' }, { id: 'b2', type: 'p', text: 'two' }])
    ed.commands.setTextSelection(2) // 在 b1
    insertObjectAfterSelection(ed, 'prdMath', { latex: 'x^2', mathDisplay: true })
    const out = blocks()
    expect(out.length).toBe(3)
    expect(out[0].id).toBe('b1')
    expect(out[1].type).toBe('math')
    expect(out[1].text).toBe('x^2')
    expect(out[2].id).toBe('b2')
  })
})
