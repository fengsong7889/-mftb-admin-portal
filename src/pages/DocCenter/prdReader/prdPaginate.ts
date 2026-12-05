/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 阅读器分页预算：把「测量得到的高度」映射成「页表」的纯函数。
 *
 * 为什么从组件里拆出来：分页的输入全是数字（标题高、各块占用高、表格逐行几何、
 * 内容区可用高），输出是页表。留在组件里就只能靠真实浏览器布局验证，而这里要守住的
 * 性质恰恰是「不丢行、不重叠、不超预算」——124 页文档靠肉眼逐页确认等于没确认。
 *
 * 修掉的历史缺陷：旧实现把正文块当作不可分的最小单位。块高一旦超过单页预算
 * （长表格在双页窄栏下普遍 600–1200px，而预算只有 ~535px），
 * `if (acc + cost > limit && i > from)` 里的 `i > from` 兜底会让它独占一页，
 * 多出来的部分被 `.prdr-single-page` / `.prdr-single-content` 的 `overflow: hidden`
 * 直接吃掉——表格末尾几行看不见，既没有滚动入口也没有续页。
 * 现在表格按数据行切片续排，每个片段自带表头行（Word 式重复列标题）。
 */
import type { PrdSection } from './data'

/** 续页页眉占用高（与 .prdr-single-cont 行高对齐） */
export const CONT_HEADER_H = 30
/** 每节首页的 SECTION 页眉占用高（章节标题自身高度由测量给出） */
export const SECNO_HEADER_H = 20
/** 预算安全系数：留给亚像素取整与滚动条宽度 */
export const BUDGET_SAFE_RATIO = 0.985
/**
 * 表格片段的附加占用高：`.prdr-table` 上下外边距各 10px，再加 2px 容差
 * （合并边框在片段接缝处与原表差 1–2px）。宁可高估留白，也不能低估后再次裁切。
 */
export const TABLE_FRAGMENT_PAD = 22

/** 表格逐行几何：index 0 = 表头行，1..n = 数据行；top 相对表格顶边 */
export interface RowGeom { top: number; height: number }

/** 单个正文块的测量结果 */
export interface BlockMeasure {
  /** 整块在正文流中的占用高（含与下一块之间折叠的外边距） */
  cost: number
  /** 表格块的逐行几何；非表格块、以及不足「表头 + 2 行数据」的表格为 undefined（不拆） */
  rows?: RowGeom[]
}

export interface SectionMeasure { titleH: number; blocks: BlockMeasure[] }

/** 页内正文项：bi = 块下标；表格被拆片时 rowFrom/rowTo 给出本片段的数据行区间（rows 下标空间，不含表头） */
export interface PageItem { bi: number; rowFrom?: number; rowTo?: number }

/** 单页模型：figure = 章节配图页；text = 正文页（items 为页内正文项，from/to 为其块下标跨度） */
export interface ReaderPage {
  sectionIdx: number
  kind: 'figure' | 'text'
  from: number
  to: number
  /**
   * 是否本节第一个正文页（决定页头画章节标题还是画续页页眉，两者占用高不同）。
   * 不能由 `from === 0` 推断：表格跨页续排时，续排页的首项仍是同一个块，
   * from 照样是 0，但那一页已经没有预算再放一次章节标题。
   */
  first: boolean
  items: PageItem[]
}

/**
 * 表格片段数据行 [a, b]（1 基）的占用高：片段永远以表头行开头，所以
 * 高度 = 表头行高 + 数据行 a..b 的连续高度 = (bottom(b) - top(a)) + height(表头)。
 * 写成 `bottom(b) - top(0)` 只在 a=1 时成立，续排页会按整张表的行数估高（实测过）。
 */
function fragmentCost(rows: RowGeom[], a: number, b: number): number {
  return rows[b].top + rows[b].height - rows[a].top + rows[0].height + TABLE_FRAGMENT_PAD
}

/**
 * 按测量结果切页。
 *
 * 规则优先级：能塞进当前页就塞；塞不下但换页能塞下就换页（与旧实现一致）；
 * 只有「换到空白新页也塞不下」的块才考虑拆——目前只有表格可拆，按数据行贪心填满，
 * 每片自带表头。单行就高过一页的极端表格拆不动，退回旧行为（独占一页）。
 */
export function buildPages(sections: PrdSection[], per: SectionMeasure[], budget: number): ReaderPage[] {
  const out: ReaderPage[] = []
  if (budget <= 0) return out
  const safe = budget * BUDGET_SAFE_RATIO

  sections.forEach((sec, si) => {
    if (sec.figureImage || sec.figure) out.push({ sectionIdx: si, kind: 'figure', from: 0, to: 0, first: true, items: [] })

    const m = per[si] ?? { titleH: 0, blocks: [] }
    /** 首页要扣章节标题 + SECTION 页眉，续页只扣续页页眉 */
    const limitOf = (first: boolean) => safe - (first ? m.titleH + SECNO_HEADER_H : CONT_HEADER_H)

    let items: PageItem[] = []
    let acc = 0
    let first = true
    let emitted = false

    const flush = () => {
      // 已出过一页时不再出空页；本节一页未出时保留旧行为（空节也给一页，目录跳转才有落点）
      if (!items.length && emitted) return
      out.push({
        sectionIdx: si,
        kind: 'text',
        from: items.length ? items[0].bi : 0,
        to: items.length ? items[items.length - 1].bi + 1 : m.blocks.length,
        first: !emitted,
        items,
      })
      items = []
      acc = 0
      first = false
      emitted = true
    }

    for (let i = 0; i < m.blocks.length; i++) {
      const bm = m.blocks[i]
      const limit = limitOf(first)
      if (acc + bm.cost <= limit) {
        items.push({ bi: i })
        acc += bm.cost
        continue
      }

      // 值得拆的前提：有逐行几何、至少能切成两片、且整块连空白新页都放不下
      const rows = bm.rows
      if (rows && rows.length > 2 && bm.cost > limitOf(false)) {
        if (acc > 0) flush()
        const n = rows.length - 1
        let a = 1
        while (a <= n) {
          const cap = limitOf(first) - acc
          let b = a
          while (b + 1 <= n && fragmentCost(rows, a, b + 1) <= cap) b++
          items.push({ bi: i, rowFrom: a, rowTo: b + 1 })
          acc += fragmentCost(rows, a, b)
          a = b + 1
          if (a <= n) flush()
        }
        continue
      }

      if (acc > 0) flush()
      items.push({ bi: i })
      acc += bm.cost
    }

    flush()
  })

  return out
}
