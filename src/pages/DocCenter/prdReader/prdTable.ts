/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 表格块的尺寸契约（独立于组件文件：常量与组件同文件导出会破坏 react-refresh）。
 *
 * 上限必须与后端 DocPrdSections 的 table 校验逐字对齐——那里是唯一的可信边界，
 * 前端只做提前拦截以给出可用反馈；两边数值漂移会让用户「编辑得动但存不下」。
 */

export interface TableSize { rows: number; cols: number }

/** 与后端 DocPrdSections.MAX_TABLE_ROWS / COLS / CELL_CHARS 一一对应 */
export const TABLE_LIMITS: { maxRows: number; maxCols: number; maxCellChars: number } = {
  maxRows: 50,
  maxCols: 20,
  maxCellChars: 500,
}

/** 空表兜底档位：与 TableSizePicker 默认一致，避免存量脏数据（rows 缺失）被修成 1 列畸形表 */
export const EMPTY_TABLE_SIZE: TableSize = { rows: 2, cols: 3 }

/** 尺寸浮层里 hover 快选网格的边长（超出部分走 stepper，上限仍由后端约束） */
export const PICKER_GRID_EDGE = 8

/** 空矩阵构造：行列都取自同一处，避免「行数对列数错」的散装写法 */
export function emptyTableRows(size: TableSize): string[][] {
  return Array.from({ length: size.rows }, () => Array.from({ length: size.cols }, () => ''))
}
