/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 规则说明种子的正文构造器。
 *
 * 单独成文件是为了让各菜单的种子文件（ruleSeedXxx.ts）能共用这套简写，
 * 同时避免 ruleSeed.ts 与各菜单文件互相 import 形成循环依赖。
 * 块结构与文档库同构（h3/p/li/quote/table/math），因此直接驱动同一套分页、目录与搜索。
 */
import type { PrdBlock, PrdSection } from './data'

export interface RuleSeed {
  pageKey: string
  /** 产品线名称：阅读器页头与目录用 */
  name: string
  sections: PrdSection[]
}

/** 章节：一节对应阅读器一个跨页 */
export const sec = (id: string, title: string, blocks: PrdBlock[]): PrdSection => ({
  id, title, caption: '', blocks,
})

/** 三级小标题 */
export const h3 = (id: string, text: string): PrdBlock => ({ id, type: 'h3', text })
/** 正文段落 */
export const p = (id: string, text: string): PrdBlock => ({ id, type: 'p', text })
/** 列表项：kind 默认无序圆点，需要步骤序号时传 'ol' */
export const li = (id: string, text: string, kind: 'ol' | 'ul' = 'ul'): PrdBlock => ({ id, type: 'li', text, listKind: kind })
/** 引用块：用于口径出处、警示与「本界面不负责什么」这类定性说明 */
export const quote = (id: string, text: string): PrdBlock => ({ id, type: 'quote', text })
/** 表格：首行为表头 */
export const table = (id: string, rows: string[][]): PrdBlock => ({ id, type: 'table', text: '', rows })
/** 公式块：text 存 LaTeX 源码，KaTeX 渲染 */
export const math = (id: string, latex: string): PrdBlock => ({ id, type: 'math', text: latex, mathDisplay: true })

/**
 * 空白页面的初始骨架：把「该写什么」直接摆进正文，开发者照着填空即可，
 * 不需要另外翻范例。已写过内容的页面不会走到这里。
 */
export function ruleSkeleton(title: string): PrdSection[] {
  const name = title || '本界面'
  return [
    sec('overview', '界面定位', [
      p('ov-p1', `待補充：${name} 做什麼、給誰用、與相鄰界面的邊界。`),
      quote('ov-q1', '待補充：一句話寫清本界面不負責的部分（避免把下游界面的規則抄過來，兩處各自漂移）。'),
    ]),
    sec('fields', '字段與展示規則', [
      h3('fd-h1', '字段清單'),
      table('fd-t1', [
        ['字段', '取值 / 來源', '規則'],
        ['待補充', '待補充', '待補充'],
      ]),
    ]),
    sec('actions', '操作規則', [
      li('ac-li1', '待補充：入口 → 行為 → 結果（按操作順序編號）', 'ol'),
      li('ac-li2', '待補充：需要二次確認的操作、以及確認後的落庫影響', 'ol'),
    ]),
    sec('boundary', '校驗與邊界', [
      li('bd-li1', '待補充：必填校驗順序與拒絕提交的條件'),
      li('bd-li2', '待補充：空數據、非法參數、並發修改等異常態的表現'),
    ]),
    sec('notes', '注意事項', [
      quote('nt-q1', '待補充：口徑出處（枚舉 / 常量 / 文檔位置），以及改動時必須同步的地方。'),
    ]),
  ]
}
