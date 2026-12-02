/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  GANTT_DAY_MIN_W, GANTT_FIT_MIN_W, LEFT_W, LEFT_W_FIT, LEFT_W_FIT_SM, LEFT_W_FIT_XS, leftFitClass,
} from './worklogGanttModel'

/**
 * 冻结左栏「窄容器分档」的契约测试。
 *
 * 钉的是 2026-12-01 那次缺陷的回归面：甘特开关已经打开、色条也确实渲染了，但冻结左栏
 * 基准宽 1252px 在 1472px 窗口（内容区实测 1164px）里自己就铺满可视区，甘特区 238px
 * 整个落在横向滚动条外面，用户感知为「没有甘特图」。三件事必须同时成立才算修好：
 * ①降级顺序单调（宽→窄，最窄一档才放弃冻结）；②CSS 各档列宽求和与判定用的常量一致
 * （改列宽忘改常量会让档位比实际宽度早/晚一档，又变成看不见甘特）；
 * ③日期/任务/操作三列有下限，收窄它们比不收窄更糟（截断日期、折行顶破预留行高）。
 *
 * 档位判定刻意做成纯函数：jsdom 的 clientWidth 恒为 0，留在组件里就永远测不到。
 */

const CSS = readFileSync(join(process.cwd(), 'src/pages/Cpm/worklogGantt.css'), 'utf-8')
/** 台账全部列，与 .wg-left 的 calc 逐项对应（日期列占两格：開始/結束） */
const COLS = ['req', 'task', 'date', 'date', 'hours', 'prog', 'status', 'note', 'ops'] as const

/** 取某个选择器块体里的 `--wg-*: Npx` 声明；注释与嵌套块不参与匹配 */
function rulesOf(selector: string): string[] {
  const out: string[] = []
  for (const match of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = match[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim()
    if (sel === selector) out.push(match[2])
  }
  return out
}

function varsOf(selector: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const body of rulesOf(selector)) {
    for (const decl of body.matchAll(/--wg-([\w-]+)\s*:\s*(\d+)px/g)) out[decl[1]] = Number(decl[2])
  }
  return out
}

const BASE = varsOf('.wg-sheet')
const FIT = varsOf('.wg-sheet--fit')
const FIT_SM = varsOf('.wg-sheet--fit-sm, .wg-sheet--fit-xs')
/** --fit-xs 在 --fit-sm 基础上只多改一个备註列，级联后才是它的真实列宽 */
const FIT_XS = { ...FIT_SM, ...varsOf('.wg-sheet--fit-xs') }

/** 档位求和：本档没写的列沿用基准值，与 CSS 变量级联同形 */
function sumOf(tier: Record<string, number>): number {
  return COLS.reduce((total, col) => total + (tier[col] ?? BASE[col]), 0)
}

describe('窄容器分档：降级顺序与边界', () => {
  const gantt = { viewMode: 'gantt' as const, collapsed: false, dayCount: 7, dayFloorW: GANTT_DAY_MIN_W }

  it('够宽就用基准档，逐级降级到放弃冻结', () => {
    // need = min(7×26, 240) = 182
    expect(leftFitClass({ ...gantt, paneClientW: 1252 + 182 })).toBe('')
    expect(leftFitClass({ ...gantt, paneClientW: 1104 + 182 })).toBe(' wg-sheet--fit')
    expect(leftFitClass({ ...gantt, paneClientW: 936 + 182 })).toBe(' wg-sheet--fit-sm')
    expect(leftFitClass({ ...gantt, paneClientW: 840 + 182 })).toBe(' wg-sheet--fit-xs')
    expect(leftFitClass({ ...gantt, paneClientW: 840 + 182 - 1 })).toBe(' wg-sheet--fit-xs wg-sheet--left-scroll')
  })

  it('档位常量就是各档降级阈值，常量改了测试立刻跟着改', () => {
    expect(LEFT_W).toBe(1252)
    expect(leftFitClass({ ...gantt, paneClientW: LEFT_W + GANTT_FIT_MIN_W })).toBe('')
    expect(leftFitClass({ ...gantt, paneClientW: LEFT_W_FIT + GANTT_FIT_MIN_W })).toBe(' wg-sheet--fit')
    expect(leftFitClass({ ...gantt, paneClientW: LEFT_W_FIT_SM + GANTT_FIT_MIN_W })).toBe(' wg-sheet--fit-sm')
    expect(leftFitClass({ ...gantt, paneClientW: LEFT_W_FIT_XS + GANTT_FIT_MIN_W })).toBe(' wg-sheet--fit-xs')
    // 单调：越窄的档左栏必须真的更窄，否则两档之间出现空档、判定会跳档
    expect(LEFT_W).toBeGreaterThan(LEFT_W_FIT)
    expect(LEFT_W_FIT).toBeGreaterThan(LEFT_W_FIT_SM)
    expect(LEFT_W_FIT_SM).toBeGreaterThan(LEFT_W_FIT_XS)
  })

  it('长区间只按预留上限让位，不为几十周日列继续压左栏', () => {
    // 全部档 28 天：need 仍取上限 240，而不是 28×26=728（那一档本就设计为横滚）
    expect(leftFitClass({ ...gantt, paneClientW: 1252 + 240, dayCount: 28 })).toBe('')
    expect(leftFitClass({ ...gantt, paneClientW: 1252 + 239, dayCount: 28 })).toBe(' wg-sheet--fit')
  })

  it('列表态/收合态/未量到宽度时不参与分档', () => {
    expect(leftFitClass({ ...gantt, viewMode: 'list', paneClientW: 800 })).toBe('')
    expect(leftFitClass({ ...gantt, collapsed: true, paneClientW: 800 })).toBe('')
    expect(leftFitClass({ ...gantt, paneClientW: 0 })).toBe('')
  })
})

describe('窄容器分档：CSS 列宽与常量同源', () => {
  it('基准档求和等于 LEFT_W', () => {
    expect(sumOf(BASE)).toBe(LEFT_W)
  })

  it('每一档的列宽求和等于对应常量（改列宽必须同步改 worklogGanttModel 的常量）', () => {
    expect(sumOf(FIT)).toBe(LEFT_W_FIT)
    expect(sumOf(FIT_SM)).toBe(LEFT_W_FIT_SM)
    // 最窄一档只是把备註列让位，其余列与 --fit-sm 同宽
    expect(FIT_XS.note).toBe(0)
    expect(sumOf(FIT_XS)).toBe(LEFT_W_FIT_XS)
    for (const col of COLS.filter(c => c !== 'note')) expect(FIT_XS[col] ?? BASE[col], col).toBe(FIT_SM[col] ?? BASE[col])
  })

  it('最窄一档确实隐藏备註列，而不是留个零宽单元格', () => {
    const hidden = [
      ...rulesOf('.wg-sheet--fit-xs .wg-h--note, .wg-sheet--fit-xs .wg-c--note'),
    ].join('')
    expect(hidden).toMatch(/display:\s*none/)
  })

  it('.wg-left 的 calc 覆盖全部列，新增列不会漏进冻结窗格宽度', () => {
    const calc = CSS.match(/\.wg-left \{[\s\S]*?width: calc\(([^;]*)\);/)?.[1] ?? ''
    expect(calc).toContain('--wg-date) * 2')
    for (const col of COLS) expect(calc).toContain(`--wg-${col}`)
  })
})

describe('窄容器分档：不可收窄的三列下限', () => {
  const tiers = { '--fit': FIT, '--fit-sm': FIT_SM, '--fit-xs': FIT_XS }

  it('日期列固定 116px：100px 实测会把开始/结束日截成「2026-11-」', () => {
    for (const [name, tier] of Object.entries(tiers)) expect(tier.date ?? BASE.date, name).toBe(116)
  })

  it('任务子项列≥156px：扣掉内边距与手柄后仍要≥ taskRowH 估算宽 110px', () => {
    for (const [name, tier] of Object.entries(tiers)) expect((tier.task ?? BASE.task) - 34, name).toBeGreaterThanOrEqual(110)
  })

  it('操作列固定 124px：五颗标记类图标按钮再窄就换行撑高行', () => {
    for (const [name, tier] of Object.entries(tiers)) expect(tier.ops ?? BASE.ops, name).toBe(124)
  })

  it('日列下限就是功能区密度档的「緊湊」值：dayW 降级与分档预留用的是同一个口径', () => {
    const tsx = readFileSync(join(process.cwd(), 'src/pages/Cpm/WorklogGantt.tsx'), 'utf-8')
    const compact = Number(tsx.match(/\{\s*value:\s*(\d+),\s*label: t\('cpm\.gantt\.density\.compact'/)?.[1])
    expect(compact).toBe(GANTT_DAY_MIN_W)
    expect(tsx).toMatch(/Math\.max\(GANTT_DAY_MIN_W, Math\.floor\(paneAvail \/ visibleDays\.length\)\)/)
  })
})
