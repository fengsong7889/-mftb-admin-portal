/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Drawer, Select, Space, Spin, message } from 'antd'
import { PrinterOutlined } from '@ant-design/icons'
import type { PrdDocVersion } from './data'
import { renderBlockNode, renderMarkedText, renderTableRows } from './PrdBlockRenderer'
import PrdFigure from './PrdFigure'
import PrdImage from './PrdImage'
import type { PrdProduct } from './data'

interface PrdPrintViewProps {
  open: boolean
  version: PrdDocVersion | null
  product: PrdProduct | null
  onClose: () => void
}
type PaperSize = 'A4' | 'A4-landscape'

/**
 * 全文打印视图：独立渲染所有 sections（非仅挂载当前页），
 * 等待字体和图片就绪后触发 window.print()。
 * 不渲染搜索高亮、批注标记、侧栏工具——只输出纯净正文。
 */
export default function PrdPrintView({ open, version, product, onClose }: PrdPrintViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [paper, setPaper] = useState<PaperSize>('A4')
  const [loading, setLoading] = useState(false)

  const handlePrint = useCallback(async () => {
    if (!containerRef.current || !version) return
    setLoading(true)
    try {
      // 等待字体就绪
      await document.fonts.ready
      // 等待所有图片解码
      const images = [...containerRef.current.querySelectorAll<HTMLImageElement>('img')]
      await Promise.all(images.map(img => img.decode().catch(() => { /* 单图失败不阻断打印 */ })))
      // 短暂延迟确保 KaTeX 渲染完成
      await new Promise(r => setTimeout(r, 200))
      window.print()
    } catch {
      message.error('列印準備失敗，請重試')
    } finally {
      setLoading(false)
    }
  }, [version])

  useEffect(() => {
    if (!open) return
    const style = document.createElement('style')
    style.id = 'prd-print-style'
    style.textContent = `@media print {
      body > *:not(.prdr-print-root) { display: none !important; }
      .prdr-print-root { display: block !important; position: static !important; }
      .prdr-print-root .prdr-print-drawer-header { display: none !important; }
      @page { margin: 20mm; size: ${paper === 'A4-landscape' ? 'A4 landscape' : 'A4'}; }
    }`
    document.head.appendChild(style)
    return () => { document.getElementById('prd-print-style')?.remove() }
  }, [open, paper])

  if (!version) return null

  return (
    <Drawer title="列印 / 另存 PDF" open={open} onClose={onClose} width={720}
      rootClassName="prdr-print-root" destroyOnClose
      extra={<Space>
        <Select size="small" value={paper} onChange={setPaper} style={{ width: 120 }}
          options={[{ value: 'A4', label: 'A4 直向' }, { value: 'A4-landscape', label: 'A4 橫向' }]} />
        <Button type="primary" icon={<PrinterOutlined />} loading={loading} onClick={handlePrint}>列印</Button>
      </Space>}>
      {loading && <div style={{ textAlign: 'center', padding: 24 }}><Spin tip="準備全文…" /></div>}
      <div ref={containerRef} className="prdr-print-content">
        <h1 style={{ fontSize: 22, marginBottom: 4 }}>{version.title}</h1>
        <p style={{ color: '#666', fontSize: 13 }}>{product?.name} · {version.version} · {version.author} · 列印於 ${new Date().toLocaleDateString()}</p>
        {version.sections.map((section, si) => (
          <section key={section.id} style={{ pageBreakInside: 'auto', marginTop: 28 }}>
            <h2 style={{ fontSize: 17, borderBottom: '2px solid #E8720C', paddingBottom: 6 }}>
              {String(si + 1).padStart(2, '0')} {section.title}
            </h2>
            {section.figureImage && <PrdImage src={section.figureImage} alt={section.figureAlt || section.caption || ''} style={{ maxWidth: '100%', margin: '8px 0' }} />}
            {section.figure && !section.figureImage && product && <PrdFigure kind={section.figure} product={product} />}
            <div className="prdr-blocks" style={{ paddingLeft: 0 }}>
              {section.blocks.map(block => {
                if (block.type === 'table') return renderTableRows(block, 1, block.rows?.length ?? 1, block.id)
                return renderBlockNode(block, renderMarkedText(block, [], null, () => {}), block.id)
              })}
            </div>
          </section>
        ))}
      </div>
    </Drawer>
  )
}
