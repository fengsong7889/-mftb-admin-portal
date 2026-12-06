/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 分页预算纯函数测试。守的是三类无法靠肉眼在上百页里确认的性质：
 * ① 每页占用高不超过预算（超了就会被页面容器的 overflow:hidden 吃掉末尾行）；
 * ② 表格拆片后数据行连续、完整、不重复；
 * ③ 能整页装下的块（含表格）行为不回退。
 */
import { describe, expect, it } from 'vitest'
import type { PrdBlock, PrdSection } from './data'
import {
  BUDGET_SAFE_RATIO, CONT_HEADER_H, SECNO_HEADER_H, TABLE_FRAGMENT_PAD,
  buildPages, type BlockMeasure, type RowGeom, type SectionMeasure,
} from './prdPaginate'

const BUDGET = 500
const TITLE_H = 60
const HEAD_H = 40
const ROW_H = 60

/** 表头 + n 行等高数据行的逐行几何（top 相对表格顶边） */
function rowGeom(n: number, rowH = ROW_H, headH = HEAD_H): RowGeom[] {
  const out: RowGeom[] = [{ top: 0, height: headH }]
  for (let i = 1; i <= n; i++) out.push({ top: headH + (i - 1) * rowH, height: rowH })
  return out
}

const para = (id: string): PrdBlock => ({ id, type: 'p', text: id })
const table = (id: string, n: number): PrdBlock => ({
  id, type: 'table', text: '',
  rows: Array.from({ length: n + 1 }, (_, r) => [`列一 ${r}`, `列二 ${r}`]),
})
const oneSection = (blocks: PrdBlock[]): PrdSection[] => [{ id: 's1', title: '一節', caption: '', blocks }]

/** 整表占用高（测量口径：近似表头 + 数据行 + 上下外边距） */
const tableCost = (n: number, rowH = ROW_H, headH = HEAD_H) => headH + n * rowH + 20

/** 独立复核：按测试自己设定的行高重算每页占用，必须 ≤ 该页可用高（不复用实现里的估高公式） */
function assertWithinBudget(pages: ReturnType<typeof buildPages>, blocks: BlockMeasure[], firstPageLimit: number) {
  pages.filter(p => p.kind === 'text').forEach((p, idx) => {
    const limit = idx === 0 ? firstPageLimit : BUDGET * BUDGET_SAFE_RATIO - CONT_HEADER_H
    const used = p.items.reduce((acc, it) => {
      if (it.rowTo === undefined) return acc + blocks[it.bi].cost
      const count = it.rowTo - (it.rowFrom ?? 1)
      return acc + HEAD_H + count * ROW_H + TABLE_FRAGMENT_PAD
    }, 0)
    expect(used).toBeLessThanOrEqual(limit)
  })
}

describe('buildPages · 表格跨页续排', () => {
  it('整页装不下的表格按行拆成多页，数据行连续完整且不超预算', () => {
    const n = 18
    const rows = rowGeom(n)
    const blocks = [table('t1', n)]
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: tableCost(n), rows }] }]
    const pages = buildPages(oneSection(blocks), per, BUDGET)

    expect(pages.length).toBeGreaterThan(1)
    // 每个片段都带 rowFrom/rowTo，拼接后正好覆盖 1..n，无缺口无重复
    const covered = pages.flatMap(p => p.items.flatMap(it => {
      if (it.rowTo === undefined) return []
      const from = it.rowFrom ?? 1
      return Array.from({ length: it.rowTo - from }, (_, k) => from + k)
    }))
    expect(covered).toEqual(Array.from({ length: n }, (_, i) => i + 1))
    assertWithinBudget(pages, per[0].blocks, BUDGET * BUDGET_SAFE_RATIO - TITLE_H - SECNO_HEADER_H)
  })

  it('续排页不再重复章节标题头（first 只给本节第一个正文页）', () => {
    const n = 30
    const rows = rowGeom(n)
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: tableCost(n), rows }] }]
    const pages = buildPages(oneSection([table('t1', n)]), per, BUDGET)
    const texts = pages.filter(p => p.kind === 'text')
    expect(texts.filter(p => p.first)).toHaveLength(1)
    expect(texts[0].first).toBe(true)
    expect(texts.slice(1).every(p => !p.first)).toBe(true)
  })

  it('表格后面的普通块填进末页剩余空间，不产生多余空白页', () => {
    const n = 18
    const rows = rowGeom(n)
    const blocks = [table('t1', n), para('p1')]
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: tableCost(n), rows }, { cost: 60 }] }]
    const pages = buildPages(oneSection(blocks), per, BUDGET)
    const last = pages[pages.length - 1]
    expect(last.items.some(it => it.bi === 1 && it.rowTo === undefined)).toBe(true)
    // 普通块没有被单独顶到新的一页（末页同时承载尾片段与后续块）
    expect(last.items.length).toBeGreaterThan(1)
    assertWithinBudget(pages, per[0].blocks, BUDGET * BUDGET_SAFE_RATIO - TITLE_H - SECNO_HEADER_H)
  })

  it('整页装得下的表格保持整块渲染，不拆', () => {
    const n = 5
    const rows = rowGeom(n, 20, HEAD_H)
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: tableCost(n, 20), rows }] }]
    const pages = buildPages(oneSection([table('t1', n)]), per, BUDGET)
    expect(pages.filter(p => p.kind === 'text')).toHaveLength(1)
    expect(pages[0].items[0].rowTo).toBeUndefined()
  })

  it('不足「表头 + 2 行数据」的表不拆，退回整块独占一页', () => {
    const rows = rowGeom(1)
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: 900, rows }] }]
    const pages = buildPages(oneSection([table('t1', 1)]), per, BUDGET)
    expect(pages.filter(p => p.kind === 'text')).toHaveLength(1)
    expect(pages[0].items[0].rowTo).toBeUndefined()
  })
})

describe('buildPages · 既有分块行为不回退', () => {
  it('普通块放不下就换页，顺序与归属不变', () => {
    const blocks = [para('a'), para('b'), para('c')]
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: 300 }, { cost: 300 }, { cost: 100 }] }]
    const pages = buildPages(oneSection(blocks), per, BUDGET)
    expect(pages.map(p => p.items.map(it => it.bi))).toEqual([[0], [1, 2]])
  })

  it('连空白页都放不下的普通块仍独占一页且不丢块', () => {
    const blocks = [para('big'), para('small')]
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: 900 }, { cost: 50 }] }]
    const pages = buildPages(oneSection(blocks), per, BUDGET)
    expect(pages.map(p => p.items.map(it => it.bi))).toEqual([[0], [1]])
  })

  it('配图页排在本节正文页之前', () => {
    const sec = oneSection([para('a')])
    sec[0].figureImage = 'asset:1'
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: 60 }] }]
    const pages = buildPages(sec, per, BUDGET)
    expect(pages.map(p => p.kind)).toEqual(['figure', 'text'])
  })

  it('空节仍产出一页，目录跳转才有落点', () => {
    const pages = buildPages(oneSection([]), [{ titleH: TITLE_H, blocks: [] }], BUDGET)
    expect(pages).toHaveLength(1)
    expect(pages[0].from).toBe(0)
    expect(pages[0].to).toBe(0)
  })

  it('预算未就绪时不切页（首帧由兜底渲染撑住探针）', () => {
    expect(buildPages(oneSection([para('a')]), [{ titleH: TITLE_H, blocks: [{ cost: 10 }] }], 0)).toEqual([])
  })

  it('math 公式块按原子块参与预算：单块超整页也不拆片（与图片同残留桶）', () => {
    const blocks = [para('a'), { id: 'm1', type: 'math', text: 'E = m c^2' } as PrdBlock, para('b')]
    // 公式块无逐行几何（rows 为 undefined）：超高时独占一页，绝不能产出 rowFrom/rowTo 片段
    const per: SectionMeasure[] = [{ titleH: TITLE_H, blocks: [{ cost: 40 }, { cost: 900 }, { cost: 40 }] }]
    const pages = buildPages(oneSection(blocks), per, BUDGET)
    expect(pages.map(p => p.items.map(it => it.bi))).toEqual([[0], [1], [2]])
    expect(pages.every(p => p.items.every(it => it.rowTo === undefined))).toBe(true)
  })
})
