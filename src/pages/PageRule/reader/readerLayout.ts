/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
export function resolveReaderLayout(width: number, height: number, preferredViewMode: 'single' | 'spread', panelOpen: boolean, panelWidth = 340) {
  const compact = height > 0 && height < 520
  const overlay = panelOpen && width > 0 && width < 960
  // 与 prdr-body 的左右内边距、工具栏及 gap 同口径；不使用窗口宽度猜测业务区域。
  const contentWidth = Math.max(0, width - 40 - 54 - 16 - (panelOpen && !overlay ? panelWidth + 16 : 0))
  const temporarySingle = preferredViewMode === 'spread' && width > 0 && contentWidth < 820
  return { compact, overlay, contentWidth, temporarySingle, viewMode: temporarySingle ? 'single' as const : preferredViewMode }
}
