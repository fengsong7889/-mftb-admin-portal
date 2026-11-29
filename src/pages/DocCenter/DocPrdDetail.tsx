/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档详情：界面版 PRD 文档版式。
 * 左侧章节目录（滚动跟随高亮）+ 右侧纸面正文（封面/文档信息/变更记录/章节/截图/字段表）。
 * 版本历史只增不删；回滚生成新版本；同步更新保留手动编辑内容。
 * 导出复用仓库 html-to-image + jspdf 纯前端方案（动态 import，不点不進首包）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Descriptions, Drawer, Empty, Modal, Spin, Table, Tag, message } from 'antd'
import { ArrowLeftOutlined, EditOutlined, ExportOutlined, FileImageOutlined, HistoryOutlined, OrderedListOutlined, RollbackOutlined, SyncOutlined } from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import DOMPurify from 'dompurify'
import { useAuth } from '@/contexts/AuthContext'
import {
  detectPrdRuleChanges, fetchAdPrdDoc, fetchAdPrdVersion, rollbackAdPrdDoc, syncAdPrdDoc,
  CHANGE_TYPE_LABEL, type AdPrdDoc, type PrdVersion,
} from '@/api/docPrdLibrary'
import './prdDoc.css'

function parseId(raw: string | null): number | undefined {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return undefined
  return Number(raw)
}

interface TocItem { id: string; text: string; level: 2 | 3 }

/** 从正文 HTML 提取章节目录（h2/h3） */
function buildToc(html: string): TocItem[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return [...doc.querySelectorAll('h2, h3')].map((el, i) => ({
    id: `prd-h-${i}`,
    text: el.textContent ?? '',
    level: el.tagName === 'H2' ? 2 : 3,
  }))
}

const CHANGE_TAG_COLOR: Record<string, string> = { init: 'blue', manual: 'green', sync: 'orange', rollback: 'purple' }

export default function DocPrdDetail() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const id = parseId(new URLSearchParams(search).get('id'))
  const { user, hasPermission } = useAuth()
  const canEdit = hasPermission('doc-prd-library:edit')
  const [doc, setDoc] = useState<AdPrdDoc | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  /** 正在查看的历史版本（null=当前版本） */
  const [viewing, setViewing] = useState<PrdVersion | null>(null)
  const [activeToc, setActiveToc] = useState('')
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null)
  const paperRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    if (!id) {
      setFailed('缺少文檔 ID')
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const result = await fetchAdPrdDoc(id)
      setDoc(result)
      setViewing(null)
      setFailed(null)
    } catch (error) {
      setFailed(error instanceof Error ? error.message : '加載失敗')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  /** 当前渲染的正文：历史版本查看优先 */
  const shownContent = viewing?.content ?? doc?.content ?? ''
  const cleanHtml = useMemo(() => DOMPurify.sanitize(shownContent), [shownContent])
  const toc = useMemo(() => buildToc(cleanHtml), [cleanHtml])

  /** 给标题打锚点 id，供目录跳转 */
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    el.querySelectorAll('h2, h3').forEach((h, i) => { h.id = `prd-h-${i}` })
  }, [cleanHtml])

  /** 滚动跟随高亮目录 */
  useEffect(() => {
    const onScroll = () => {
      const el = bodyRef.current
      if (!el) return
      const headings = [...el.querySelectorAll('h2, h3')]
      let current = ''
      for (const h of headings) {
        if (h.getBoundingClientRect().top <= 120) current = h.id
        else break
      }
      setActiveToc(current || (headings[0]?.id ?? ''))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener('scroll', onScroll)
  }, [cleanHtml])

  const jumpTo = (tocId: string) => {
    document.getElementById(tocId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /** 查看历史版本：本地降级自带快照正文；真实后端按需拉取该版内容 */
  const openVersion = async (version: PrdVersion) => {
    if (version.content != null) {
      setViewing(version)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    try {
      const content = await fetchAdPrdVersion(Number(id), version.version)
      setViewing({ ...version, content })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      message.error(error instanceof Error ? error.message : '歷史版本載入失敗')
    }
  }

  /** 同步更新：二次确认展示规则变化项，确认后生成规则同步版本 */
  const handleSync = () => {
    if (!doc) return
    Modal.confirm({
      title: '確認同步規則變更？',
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>文檔：</span><b>{doc.title}</b></div>
          <div className="confirm-info-row"><span>規則變化：</span><b>{doc.syncHint || '規則基線與最新配置不一致'}</b></div>
          <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
            同步將對齊規則基線並生成新版本（{doc.currentVersion} → 下一版）；手動編輯的章節內容原樣保留，不會被覆蓋。
          </p>
        </div>
      ),
      okText: '確認同步',
      cancelText: '取消',
      onOk: async () => {
        await syncAdPrdDoc(doc.id, user?.username)
        message.success('已同步規則變更，生成新版本')
        await load()
      },
    })
  }

  const handleDetect = async () => {
    try {
      const found = await detectPrdRuleChanges()
      const mine = found.find(f => f.adType === doc?.adType)
      if (mine) {
        message.warning(`檢測到規則變更：${mine.changes.join('；')}，已標記待同步`)
      } else {
        message.success('規則基線與最新配置一致')
      }
      await load()
    } catch {
      // request.ts 已统一弹错
    }
  }

  const handleRollback = (version: PrdVersion) => {
    if (!doc) return
    Modal.confirm({
      title: `確認回滾至 ${version.version}？`,
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>目標版本：</span><b>{version.version}（{version.changedAt}）</b></div>
          <div className="confirm-info-row"><span>變更摘要：</span><b>{version.summary}</b></div>
          <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
            回滾會以該版內容生成一個新版本，當前版本與全部歷史保留可查，不會被刪除。
          </p>
        </div>
      ),
      okText: '確認回滾',
      cancelText: '取消',
      onOk: async () => {
        await rollbackAdPrdDoc(doc.id, version.version, user?.username)
        message.success(`已回滾至 ${version.version} 內容（生成新版本）`)
        setHistoryOpen(false)
        await load()
      },
    })
  }

  /** 导出长图 PNG：对纸面节点截图，所见即所得 */
  const handleExportPng = async () => {
    if (!paperRef.current || !doc) return
    setExporting('png')
    try {
      const { toPng } = await import('html-to-image')
      const url = await toPng(paperRef.current, { pixelRatio: 2, backgroundColor: '#ffffff' })
      const a = document.createElement('a')
      a.href = url
      a.download = `${doc.docNo}_${doc.adName}_PRD_${doc.currentVersion}.png`
      a.click()
      message.success('已導出長圖')
    } catch (error) {
      message.error(error instanceof Error ? error.message : '導出失敗')
    } finally {
      setExporting(null)
    }
  }

  /** 导出 A4 分页 PDF：截图后按页高切片 */
  const handleExportPdf = async () => {
    if (!paperRef.current || !doc) return
    setExporting('pdf')
    try {
      const [{ toCanvas }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')])
      const canvas = await toCanvas(paperRef.current, { pixelRatio: 2, backgroundColor: '#ffffff' })
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
      const pageW = 210
      const pageH = 297
      const imgW = pageW
      const imgH = (canvas.height * imgW) / canvas.width
      let rendered = 0
      let pageIndex = 0
      while (rendered < imgH) {
        if (pageIndex > 0) pdf.addPage()
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, -rendered, imgW, imgH)
        rendered += pageH
        pageIndex += 1
      }
      pdf.save(`${doc.docNo}_${doc.adName}_PRD_${doc.currentVersion}.pdf`)
      message.success('已導出 PDF')
    } catch (error) {
      message.error(error instanceof Error ? error.message : '導出失敗')
    } finally {
      setExporting(null)
    }
  }

  if (loading) {
    return <div className="content-area" style={{ minHeight: 400, display: 'grid', placeItems: 'center' }}><Spin size="large" /></div>
  }
  if (failed || !doc) {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message={failed ?? '加載失敗'}
          action={<Button size="small" onClick={() => navigate('/doc-prd-library')}>返回列表</Button>} />
      </div>
    )
  }

  const changeRows = [...doc.versions].reverse()

  return (
    <div className="content-area">
      {/* 页面头部：橙色渐变条 + 返回 + 标题 + 状态标签 */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16, borderRadius: 12,
        boxShadow: 'var(--shadow-1)', overflow: 'hidden', border: '1px solid var(--border-3)',
      }}>
        <div style={{
          height: 3, background: 'linear-gradient(90deg, var(--brand), var(--brand-hover), var(--warning), var(--brand-hover), var(--brand))',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate('/doc-prd-library')}
            style={{ backgroundColor: 'var(--brand)', borderColor: 'var(--brand)', borderRadius: 8 }}>
            返回
          </Button>
          <div style={{ width: 1, height: 20, background: 'var(--border-2)' }} />
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-brand)' }}>{doc.title}</h2>
          <Tag color="blue">{doc.currentVersion}</Tag>
          {doc.syncStatus === 1
            ? <Tag color="orange">待同步</Tag>
            : <Tag color="green">已同步</Tag>}
          {doc.status === 0 && <Tag color="red">已歸檔</Tag>}
        </div>
      </div>

      {/* 操作行 */}
      <div className="action-section" style={{ marginBottom: 16 }}>
        <div className="action-section-left">
          <Button type="primary" icon={<EditOutlined />} disabled={!canEdit}
            onClick={() => navigate(`/doc-prd-library/edit?id=${doc.id}`)}>
            編輯文檔
          </Button>
          {doc.syncStatus === 1 && (
            <Button icon={<SyncOutlined />} disabled={!canEdit} onClick={handleSync}
              style={{ borderColor: 'var(--warning)', color: 'var(--warning)' }}>
              同步更新
            </Button>
          )}
          <Button icon={<SyncOutlined />} disabled={!canEdit} onClick={handleDetect}>檢測變更</Button>
          <Button icon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>版本歷史（{doc.versions.length}）</Button>
        </div>
        <div className="action-section-right">
          <Button className="btn-export" icon={<FileImageOutlined />} loading={exporting === 'png'} onClick={handleExportPng}>導出長圖</Button>
          <Button className="btn-export" icon={<ExportOutlined />} loading={exporting === 'pdf'} onClick={handleExportPdf}>導出 PDF</Button>
        </div>
      </div>

      {doc.status === 0 && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }}
          message="該文檔已歸檔" description="歸檔文檔退出默認列表，內容與歷史版本保留供追溯；如需恢復請在列表啟用。" />
      )}
      {doc.syncStatus === 1 && !viewing && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }}
          message="規則配置有變更，文檔待同步"
          description={`${doc.syncHint ?? ''}。點擊「同步更新」對齊規則基線；手動編輯內容不會被覆蓋。`} />
      )}
      {viewing && (
        <div className="prd-version-banner">
          <span>正在查看歷史版本 <b>{viewing.version}</b>（{viewing.changedAt}，{CHANGE_TYPE_LABEL[viewing.changeType]}）· 當前版本 {doc.currentVersion}</span>
          <Button size="small" onClick={() => setViewing(null)}>返回當前版本</Button>
        </div>
      )}

      <div className="prd-layout">
        {/* 章节目录 */}
        <nav className="prd-toc" aria-label="文檔目錄">
          <div className="prd-toc-title"><OrderedListOutlined /> 目錄</div>
          {toc.length === 0 && <div style={{ padding: '0 16px', fontSize: 12, color: 'var(--text-3)' }}>正文暫無章節</div>}
          {toc.map(item => (
            <button key={item.id} type="button"
              className={`prd-toc-item${item.level === 3 ? ' prd-toc-item--sub' : ''}${activeToc === item.id ? ' prd-toc-item--active' : ''}`}
              onClick={() => jumpTo(item.id)}>
              {item.text}
            </button>
          ))}
        </nav>

        {/* 文档纸面 */}
        <div className="prd-paper" ref={paperRef}>
          <div className="prd-cover">
            <span className="prd-cover-kicker">產品需求說明</span>
            <h1 className="prd-cover-title">{doc.title}</h1>
            <div className="prd-cover-sub">
              {doc.docNo} · {doc.adName} · {doc.bizChannels.join(' / ')} · {viewing ? viewing.version : doc.currentVersion}
              {doc.status === 1 ? ' · 生效中' : ' · 已歸檔'}
            </div>
          </div>

          {/* 文档信息 */}
          <Descriptions bordered size="small" column={2} style={{ marginBottom: 24 }}
            items={[
              { key: 'no', label: '文檔編號', children: doc.docNo },
              { key: 'type', label: '廣告類型', children: `${doc.adName}（類型 ${doc.adType}）` },
              { key: 'system', label: '所屬系統', children: '廣告推薦系統（商家推廣工具）' },
              { key: 'channels', label: '業務頻道', children: doc.bizChannels.join('、') },
              { key: 'sell', label: '售賣性質', children: doc.purchasable ? '可購買廣告' : '自然推薦算法（不售賣）' },
              { key: 'version', label: '當前版本', children: doc.currentVersion },
              { key: 'author', label: '創建人', children: doc.author },
              { key: 'created', label: '創建時間', children: doc.createdAt },
              { key: 'updatedBy', label: '最後更新人', children: doc.updatedBy },
              { key: 'updated', label: '更新時間', children: doc.updatedAt },
            ]} />

          {/* 变更记录 */}
          <h2 style={{
            fontSize: 16, fontWeight: 700, color: 'var(--text-1)', margin: '0 0 12px',
            padding: '8px 12px', background: 'linear-gradient(90deg, var(--brand-soft), transparent 70%)',
            borderLeft: '3px solid var(--brand)', borderRadius: '0 8px 8px 0',
          }}>變更記錄</h2>
          <Table rowKey="version" size="small" dataSource={changeRows} pagination={false}
            style={{ marginBottom: 8 }}
            columns={[
              { title: '版本', dataIndex: 'version', width: 80, render: (v: string) => <Tag color="blue">{v}</Tag> },
              {
                title: '變更類型', dataIndex: 'changeType', width: 100,
                render: (v: string) => <Tag className="prd-change-tag" color={CHANGE_TAG_COLOR[v] ?? 'blue'}>{CHANGE_TYPE_LABEL[v as keyof typeof CHANGE_TYPE_LABEL] ?? v}</Tag>,
              },
              { title: '變更摘要', dataIndex: 'summary', ellipsis: true },
              { title: '修改人', dataIndex: 'changedBy', width: 100 },
              { title: '時間', dataIndex: 'changedAt', width: 160 },
              {
                title: '操作', width: 80,
                render: (_, row: PrdVersion) => (
                  <Button type="link" size="small" onClick={() => void openVersion(row)}>查看</Button>
                ),
              },
            ]} />

          {/* 正文 */}
          {cleanHtml
            ? <div className="prd-doc" ref={bodyRef} dangerouslySetInnerHTML={{ __html: cleanHtml }} />
            : <Empty description="正文為空，可點擊「編輯文檔」補充內容" />}
        </div>
      </div>

      {/* 版本历史抽屉 */}
      <Drawer title={`版本歷史 · ${doc.title}`} width={640} open={historyOpen} onClose={() => setHistoryOpen(false)}>
        <Alert type="info" showIcon style={{ marginBottom: 16 }}
          message="版本只增不刪" description="每次手動編輯、規則同步與回滾都会生成新版本快照；回滾以歷史內容生成新版本，不抹掉任何歷史。" />
        <Table rowKey="version" size="small" dataSource={changeRows} pagination={false}
          columns={[
            { title: '版本', dataIndex: 'version', width: 80, render: (v: string) => <Tag color={v === doc.currentVersion ? 'green' : 'blue'}>{v}{v === doc.currentVersion ? '（當前）' : ''}</Tag> },
            {
              title: '類型', dataIndex: 'changeType', width: 90,
              render: (v: string) => <Tag color={CHANGE_TAG_COLOR[v] ?? 'blue'}>{CHANGE_TYPE_LABEL[v as keyof typeof CHANGE_TYPE_LABEL] ?? v}</Tag>,
            },
            { title: '摘要', dataIndex: 'summary', ellipsis: true },
            { title: '修改人', dataIndex: 'changedBy', width: 90 },
            { title: '時間', dataIndex: 'changedAt', width: 150 },
            {
              title: '操作', width: 130,
              render: (_, row: PrdVersion) => (
                <>
                  <Button type="link" size="small" onClick={() => { void openVersion(row); setHistoryOpen(false) }}>查看</Button>
                  {row.version !== doc.currentVersion && (
                    <Button type="link" size="small" icon={<RollbackOutlined />} disabled={!canEdit} onClick={() => handleRollback(row)}>回滾</Button>
                  )}
                </>
              ),
            },
          ]} />
      </Drawer>
    </div>
  )
}