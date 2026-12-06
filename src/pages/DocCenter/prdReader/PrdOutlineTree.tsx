/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useMemo, useState } from 'react'
import { RightOutlined } from '@ant-design/icons'
import type { PrdSection } from './data'
import type { ReaderPage } from './prdPaginate'

interface OutlineNode {
  key: string
  label: string
  level: number
  sectionIdx: number
  blockId?: string
}
interface PrdOutlineTreeProps {
  sections: PrdSection[]
  activeSectionIdx: number
  gotoSection: (si: number) => void
  gotoPage: (pi: number) => void
  pages: ReaderPage[]
}

/** 从 sections + headingLevel 派生层级树；同一状态复用于左右面板。 */
export default function PrdOutlineTree({ sections, activeSectionIdx, gotoSection, gotoPage, pages }: PrdOutlineTreeProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const tree = useMemo<OutlineNode[]>(() => {
    const nodes: OutlineNode[] = []
    for (const [si, section] of sections.entries()) {
      nodes.push({ key: `section:${section.id}`, label: section.title, level: 0, sectionIdx: si })
      for (const block of section.blocks) {
        if (block.type !== 'h3') continue
        const level = block.headingLevel ?? 3
        nodes.push({ key: `heading:${block.id}`, label: block.text, level, sectionIdx: si, blockId: block.id })
      }
    }
    return nodes
  }, [sections])

  const visible = useMemo(() => {
    const out: OutlineNode[] = []
    let hiddenBelow = -1
    for (const node of tree) {
      if (hiddenBelow >= 0) {
        if (node.level <= hiddenBelow) hiddenBelow = -1
        else continue
      }
      if (node.level === 0 && collapsed.has(node.key)) {
        hiddenBelow = 0
        out.push(node)
        continue
      }
      out.push(node)
    }
    return out
  }, [tree, collapsed])

  const toggle = (key: string) => setCollapsed(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  const handleHeadingClick = (node: OutlineNode) => {
    const pageIdx = pages.findIndex(p => p.sectionIdx === node.sectionIdx && p.kind === 'text' && p.items.some(it => {
      const block = sections[node.sectionIdx]?.blocks[it.bi]
      return block?.id === node.blockId
    }))
    if (pageIdx >= 0) gotoPage(pageIdx)
    else gotoSection(node.sectionIdx)
  }

  return (
    <div className="prdr-outline" aria-label="文檔大綱">
      {visible.map(node => {
        const isSection = node.level === 0
        const active = isSection && node.sectionIdx === activeSectionIdx
        const isCollapsed = isSection && collapsed.has(node.key)
        const hasChildren = isSection && tree.some(n => n.level > 0 && n.sectionIdx === node.sectionIdx)
        return (
          <div key={node.key} className={`prdr-outline__row prdr-outline__row--l${Math.min(node.level, 6)}${active ? ' is-active' : ''}`}
            style={{ paddingLeft: isSection ? 0 : (node.level - 1) * 14 + 12 }}>
            {hasChildren && (
              <button type="button" className="prdr-outline__toggle" aria-expanded={!isCollapsed}
                aria-label={`${isCollapsed ? '展開' : '收合'} ${node.label}`}
                onClick={() => toggle(node.key)}>
                <RightOutlined className={isCollapsed ? '' : 'prdr-tools__rotate'} style={{ fontSize: 10 }} />
              </button>
            )}
            {!hasChildren && <span className="prdr-outline__spacer" />}
            <button type="button" className="prdr-outline__label" onClick={() => isSection ? gotoSection(node.sectionIdx) : handleHeadingClick(node)}>
              {isSection && <span className="prdr-toc-no">{String(node.sectionIdx + 1).padStart(2, '0')}</span>}
              <span>{node.label}</span>
            </button>
          </div>
        )
      })}
    </div>
  )
}
