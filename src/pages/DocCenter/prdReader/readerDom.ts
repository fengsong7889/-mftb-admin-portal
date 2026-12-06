/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { ReaderAnchor } from './search/types'

const visibleNodes = (root: HTMLElement, selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)]
  .filter(node => !node.closest('.prdr-measure, [hidden]'))

/** 用数据值比较而非拼动态 CSS 选择器，块 id 即使包含标点也不会导致错误定位。 */
export function findReaderTarget(root: HTMLElement, anchor: ReaderAnchor, pageIndex: number, hitId?: string): HTMLElement | null {
  const page = visibleNodes(root, '[data-reader-page-index]').find(node => node.dataset.readerPageIndex === String(pageIndex))
  if (!page) return null
  if (anchor.targetKind === 'document') {
    const header = root.closest('.prdr-reader')?.querySelector<HTMLElement>('[data-reader-document-title]')
    if (header) return header
  }
  if (hitId) {
    const hit = visibleNodes(page, '[data-search-hit]').find(node => node.dataset.searchHit === hitId)
    if (hit) return hit
  }
  if (anchor.targetKind === 'annotation' && anchor.annotationId) {
    const mark = visibleNodes(page, '[data-ann]').find(node => node.dataset.ann === anchor.annotationId)
    if (mark) return mark
  }
  if (anchor.blockId) {
    const block = visibleNodes(page, '[data-reader-block-id]').find(node => node.dataset.readerBlockId === anchor.blockId)
    if (block) {
      if (anchor.targetKind === 'cell') {
        const cell = visibleNodes(block, '[data-reader-cell]').find(node => node.dataset.readerCell === `${anchor.row}:${anchor.col}`)
        if (cell) return cell
      }
      if (anchor.start !== undefined) {
        const part = visibleNodes(block, '[data-reader-start]').find(node => Number(node.dataset.readerStart) <= anchor.start! && Number(node.dataset.readerEnd) > anchor.start!)
        if (part) return part
      }
      return block
    }
  }
  if (anchor.targetKind === 'figure') return visibleNodes(page, '[data-reader-figure-id]').find(node => node.dataset.readerFigureId === anchor.sectionId) ?? page
  return visibleNodes(page, '[data-reader-section-id]').find(node => node.dataset.readerSectionId === anchor.sectionId) ?? page
}

/** 从渲染旁路坐标恢复源偏移；软换行和列表编号不能通过 textContent 长度猜测。 */
export function readerSelectionOffset(block: HTMLElement, node: Node, offset: number, fallback: number): number {
  const parent = node instanceof Element ? node : node.parentElement
  if (!parent || !block.contains(parent)) return fallback
  const prefix = parent.closest('.prdr-rline-no, .prdr-rline-dot')
  if (prefix) return Number(prefix.parentElement?.querySelector<HTMLElement>('.prdr-rline-body')?.dataset.readerStart ?? fallback)
  const marker = parent.closest<HTMLElement>('[data-reader-start]')
  try {
    const range = document.createRange()
    if (marker && block.contains(marker)) {
      range.selectNodeContents(marker)
      range.setEnd(node, offset)
      return Number(marker.dataset.readerStart) + range.toString().length
    }
    range.selectNodeContents(block)
    range.setEnd(node, offset)
    return range.toString().length
  } catch { return fallback }
}

/** 超高块内滚动未到边缘时，不把同一个滚轮事件交给外层翻页。 */
export function consumesReaderWheel(target: EventTarget | null, boundary: HTMLElement, deltaX: number, deltaY: number): boolean {
  let node = target instanceof HTMLElement ? target : null
  while (node && node !== boundary) {
    const style = getComputedStyle(node)
    if (Math.abs(deltaX) > Math.abs(deltaY) && /auto|scroll/u.test(style.overflowX) && node.scrollWidth > node.clientWidth) return true
    if (/auto|scroll/u.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
      if ((deltaY > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1) || (deltaY < 0 && node.scrollTop > 1)) return true
    }
    node = node.parentElement
  }
  return false
}
