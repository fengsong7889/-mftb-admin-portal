/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 表格横向滚动宽度：按「实际渲染列」的 width 求和。
 * <p>与组件文件分开存放：写进 shared.tsx 会让该文件同时导出组件与纯函数，
 * 触发 react-refresh/only-export-components，热更新退化为整页刷新。
 * <p>写死 scroll.x 会在列数增多后被挤压截断（源系统菜单字段多、需左右滑动才能看全），
 * 因此统一按列宽求和；width 缺省的列按 120 计，勾选列等额外宽度由 extra 传入。
 */
export function sumColumnWidths(columns: Array<{ width?: number | string }>, extra = 0): number {
  return columns.reduce((sum, col) => sum + (typeof col.width === 'number' ? col.width : 120), 0) + extra
}
