/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 独立编辑页（统一编辑器版）。
 * 左侧章节结构导航（增删 / 上下移 / 选中），右侧宽幅编辑区：
 * 文档标题 + 章节标题 / 章节配图（快照 / 上传 / 粘贴）/ 图注 + 连续正文编辑器（PrdSectionEditor）。
 *
 * 正文编辑已从「逐块独立工具条」升级为单一 Tiptap 连续编辑器（M2/M3）：全局工具栏、跨块选区、
 * 统一撤销栈、公式/表格/图片作为内嵌对象、块操作收进左侧浮动 hover 手柄。本页只负责：
 * 章节结构（增删移）、标题/图注/配图、图片上传与页面快照、保存与权限门禁；块的编辑全部委托编辑器。
 * 草稿保存不产生修订；已发布正文通过受控保存追加修订，归档版本只读。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, Modal, Tag, Tooltip, message } from 'antd'
import {
  ArrowDownOutlined, ArrowUpOutlined, CameraOutlined, DeleteOutlined, HistoryOutlined,
  PictureOutlined, PlusOutlined, SaveOutlined, UploadOutlined,
} from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useTranslation } from 'react-i18next'
import RemarkTextArea from '@/components/RemarkTextArea'
import DetailPageHeader from '@/components/DetailPageHeader'
import { VERSION_STATUS_META, type PrdBlock, type PrdSection, type PrdDocVersion } from './data'
import { persistImage, saveDraft } from './api'
import { imageFileToBlob } from './pageSnapshot'
import { acceptPrdVersion, hydratePrdBook, usePrdBook } from './book'
import { fetchRevisionVersion, newPrdOperationId, savePublishedContent } from './revisionApi'
import PrdFigure from './PrdFigure'
import PrdImage from './PrdImage'
import PageSnapshotModal from './PageSnapshotModal'
import { PrdRevisionHistoryView } from './PrdRevisionHistory'
import PrdSectionEditor, { type PrdSectionEditorHandle } from './editor/PrdSectionEditor'
import './prdReader.css'

export default function PrdEdit() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const id = new URLSearchParams(search).get('id') ?? ''
  const { hasPermission, user } = useAuth()
  const { t } = useTranslation()
  const canEdit = hasPermission('doc-prd-library:edit')
  const editKey = `${user?.id ?? 'guest'}:${id}`
  const book = usePrdBook()
  const [version, setVersion] = useState<PrdDocVersion | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [loadError, setLoadError] = useState(false)
  const [rowVersion, setRowVersion] = useState<number>()
  const product = useMemo(() => book.products.find(p => p.key === version?.productKey), [version, book.products])
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [note, setNote] = useState('')
  const [sections, setSections] = useState<PrdSection[]>([])
  const [editorEpoch, setEditorEpoch] = useState(0)
  const baseline = useRef('')
  const operation = useRef<{ signature: string; id: string }>()
  const inFlight = useRef(false)
  const contentKey = useMemo(() => JSON.stringify({ title: title.trim(), summary, sections }), [title, summary, sections])
  const hasUnsavedChanges = !!baseline.current && baseline.current !== contentKey
  const [sel, setSel] = useState(0)
  /** 保存中标记：提到组件顶部——Hook 不能跟在提前 return 之后，否则少一个钩子直接渲染崩溃 */
  const [saving, setSaving] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  /** 快照弹窗目标：figure=设为章节配图，block=插入正文附图，null=关闭 */
  const [snapTarget, setSnapTarget] = useState<'figure' | 'block' | null>(null)
  const figFileRef = useRef<HTMLInputElement | null>(null)
  const blockFileRef = useRef<HTMLInputElement | null>(null)
  /** 统一编辑器句柄：异步上传/快照完成后把图片插到当前光标块之后 */
  const editorRef = useRef<PrdSectionEditorHandle | null>(null)
  /** 全局截图粘贴入口（零步骤）：实际处理函数每帧刷新，避开提前 return 的 hooks 顺序限制 */
  const docPasteRef = useRef<(e: ClipboardEvent) => void>(() => {})

  useEffect(() => {
    const onDocPaste = (e: ClipboardEvent) => { if (!historyOpen) docPasteRef.current(e) }
    // capture 阶段：先于 ProseMirror 的 paste 处理拦截「图片文件」粘贴；纯文本粘贴放行给编辑器
    document.addEventListener('paste', onDocPaste, true)
    return () => document.removeEventListener('paste', onDocPaste, true)
  }, [historyOpen])

  useEffect(() => {
    if (!canEdit) return
    let active = true
    setLoadError(false)
    void hydratePrdBook()
    // 编辑起点必须来自服务端，不允许拿本机种子或旧账号缓存的 rowVersion 开始写入。
    void fetchRevisionVersion(id).then(value => {
      if (!active) return
      setVersion(value); setRowVersion(value.rowVersion); setTitle(value.title); setSummary(value.summary)
      setSections(structuredClone(value.sections)); setSel(0); setNote(''); setHistoryOpen(false)
      baseline.current = JSON.stringify({ title: value.title, summary: value.summary, sections: value.sections })
      operation.current = undefined; setLoadedKey(editKey); setEditorEpoch(epoch => epoch + 1)
    }).catch(() => { if (active) { setLoadError(true); setLoadedKey(editKey) } })
    return () => { active = false }
  }, [id, editKey, canEdit])

  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => { if (hasUnsavedChanges) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [hasUnsavedChanges])

  const handleRestored = (value: PrdDocVersion) => {
    setVersion(value); setRowVersion(value.rowVersion); setTitle(value.title); setSummary(value.summary)
    setSections(structuredClone(value.sections)); setSel(0); setNote(''); setEditorEpoch(epoch => epoch + 1)
    baseline.current = JSON.stringify({ title: value.title, summary: value.summary, sections: value.sections })
    operation.current = undefined
  }

  const backToRead = () => {
    const leave = () => navigate(`/doc-prd-library/read?id=${encodeURIComponent(id)}`)
    if (!hasUnsavedChanges) { leave(); return }
    Modal.confirm({
      title: t('prdRevision.unsavedTitle'), className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: <div className="confirm-info-card">{t('prdRevision.leaveHint')}</div>,
      okText: t('prdRevision.leaveWithoutSave'), cancelText: t('prdRevision.keepEditing'), onOk: leave,
    })
  }

  /** 正文尚未取回：不能当成「版本不存在」报错，先给加载态 */
  if (canEdit && (loadedKey !== editKey || (!loadError && !book.ready))) {
    return (
      <div className="content-area">
        <Alert type="info" showIcon message="正在載入文檔正文…" />
      </div>
    )
  }

  if (loadError || !version || !product) {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message={t('prdRevision.loadFailed')}
          action={<Button size="small" onClick={() => navigate('/doc-prd-library')}>返回書架</Button>} />
      </div>
    )
  }
  if (!canEdit) {
    return (
      <div className="content-area">
        <Alert type="warning" showIcon message="無編輯權限" description="需求文檔編輯僅對具有編輯權限的成員開放。"
          action={<Button size="small" onClick={backToRead}>返回閱讀</Button>} />
      </div>
    )
  }
  // 草稿编辑器在页面底部以隐藏方式保留挂载，避免回看历史清空撤销栈与光标位置。
  if (historyOpen && version.status === 'archived') return <PrdRevisionHistoryView key={version.id} version={version} onBack={() => setHistoryOpen(false)} />
  if (version.status === 'archived') {
    return (
      <div className="content-area">
        <DetailPageHeader title="編輯文檔" meta={`${version.title} · ${version.version}`} onBack={backToRead} />
        <Alert type="info" showIcon message={t('prdRevision.archivedHint')}
          action={<Button icon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>{t('prdRevision.title')}</Button>} />
      </div>
    )
  }

  const selIdx = Math.min(sel, sections.length - 1)
  const selected = sections[selIdx]

  /* ── 章节结构操作 ── */
  const mutateSelected = (fn: (s: PrdSection) => PrdSection) =>
    setSections(prev => prev.map((s, j) => (j === selIdx ? fn(s) : s)))
  const moveSection = (i: number, dir: -1 | 1) =>
    setSections(prev => {
      const j = i + dir
      if (j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const removeSection = (i: number) => {
    setSections(prev => prev.filter((_, j) => j !== i))
    setSel(s => Math.max(0, Math.min(s, sections.length - 2)))
  }
  const addSection = () => {
    setSections(prev => [...prev, {
      id: `sec-${Date.now().toString(36)}`, title: '新章節',
      caption: '新章節圖示', blocks: [{ id: `blk-${Date.now().toString(36)}`, type: 'p', text: '' }],
    }])
    setSel(sections.length)
  }

  /** 编辑器 onUpdate：把 PM 文档序列化回的 PrdBlock[] 写回当前章节（供保存） */
  const handleBlocksChange = (blocks: PrdBlock[]) => mutateSelected(s => ({ ...s, blocks }))

  /* ── 章节配图：快照 / 上传 / 粘贴 ── */
  const setFigureImage = (dataUrl: string, caption?: string) =>
    mutateSelected(s => ({ ...s, figureImage: dataUrl, figure: undefined, caption: caption || s.caption }))
  const clearFigure = () => mutateSelected(s => ({ ...s, figureImage: undefined, figure: undefined }))

  /** 本地图片：先压缩再上传换 `asset:{id}` 引用；后端不可达时退回 dataURL（同一次压缩结果） */
  const readImageFile = async (file: File, apply: (ref: string) => void) => {
    try {
      apply(await persistImage(await imageFileToBlob(file), file.name || 'image.png', 2))
    } catch (err) {
      message.error(err instanceof Error && err.message ? err.message : '圖片處理失敗，請換一張試試')
    }
  }

  /** 粘贴截图：capture 阶段拦截图片文件——焦点在配图区→设为左页配图；否则→插入编辑器当前光标块之后。
   *  纯文本粘贴不拦截，交给 ProseMirror 默认处理（按 schema 白名单，不会引入外部 HTML）。 */
  docPasteRef.current = (e: ClipboardEvent) => {
    if (e.defaultPrevented) return
    const file = Array.from(e.clipboardData?.items ?? []).find(i => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile()
    if (!file) return
    e.preventDefault()
    e.stopPropagation()
    const t = e.target as HTMLElement | null
    const intoFigure = !!t?.closest('.prdr-edit-fig-lg')
    void readImageFile(file, url => {
      if (intoFigure) {
        setFigureImage(url)
        message.success('章節配圖已更新')
      } else {
        editorRef.current?.insertImage(url, 100, '')
        message.success('圖片已插入該章節正文')
      }
    })
  }
  const onFigureFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) void readImageFile(file, url => { setFigureImage(url); message.success('章節配圖已更新') })
  }
  const onBlockFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) void readImageFile(file, url => {
      editorRef.current?.insertImage(url, 100, '')
      message.success('圖片已插入該章節正文')
    })
  }

  const handleSnapInsert = (result: { ref: string; caption: string; width: number }) => {
    if (snapTarget === 'figure') {
      setFigureImage(result.ref, result.caption)
      message.success('已設為章節配圖')
    } else {
      editorRef.current?.insertImage(result.ref, result.width, result.caption)
      message.success('快照已插入該章節正文')
    }
    setSnapTarget(null)
  }

  const handleSave = async () => {
    if (!title.trim()) { message.warning('請填寫文檔標題'); return }
    if (sections.length === 0) { message.warning('至少保留一個章節'); return }
    if (sections.some(s => !s.title.trim())) { message.warning('章節標題不能為空'); return }
    if (inFlight.current) return
    if (rowVersion === undefined) { message.error(t('prdRevision.loadFailed')); return }
    const body = { title: title.trim(), summary, sections, expectedRowVersion: rowVersion, note }
    const signature = JSON.stringify(body)
    if (operation.current?.signature !== signature) operation.current = { signature, id: newPrdOperationId() }
    const operationId = operation.current.id
    inFlight.current = true; setSaving(true)
    try {
      const result = version.status === 'draft'
        ? { version: await saveDraft(id, { title: body.title, summary, sections, rowVersion, operationId }), revisionNo: null, changed: true }
        : await savePublishedContent(id, { ...body, operationId })
      acceptPrdVersion(result.version); setVersion(result.version); setRowVersion(result.version.rowVersion)
      // 保存期间新增的输入继续保留；只推进已提交基线和令牌，不能覆盖用户正在编辑的文字。
      baseline.current = contentKey; operation.current = undefined
      message.success(version.status === 'draft' ? t('prdRevision.draftSaved') : result.changed ? t('prdRevision.saved', { no: result.revisionNo }) : t('prdRevision.noChanges'))
    } catch (err) {
      message.error(err instanceof Error && err.message !== 'PRD_REVISION_INVALID_RESPONSE' ? err.message : t('prdRevision.saveFailed'))
    } finally {
      inFlight.current = false; setSaving(false)
    }
  }

  return (
    <>
    <div className="content-area" hidden={historyOpen} style={historyOpen ? { display: 'none' } : undefined}>
      <DetailPageHeader
        title="編輯文檔"
        tags={
          <>
            <Tag color="blue">{version.version}</Tag>
            <Tag color={VERSION_STATUS_META[version.status].color}>{VERSION_STATUS_META[version.status].label}</Tag>
          </>
        }
        meta={`${product.name} · ${version.author}`}
        onBack={backToRead}
      />
      <Alert type="info" showIcon message={version.status === 'draft' ? t('prdRevision.draftRule') : t('prdRevision.afterRule')}
        description={version.status === 'draft' ? t('prdRevision.draftEmpty') : t('prdRevision.publishedEditHint')}
        action={<Button icon={<HistoryOutlined />} disabled={saving} onClick={() => setHistoryOpen(true)}>{t('prdRevision.title')}</Button>}
        style={{ marginBottom: 16 }} />

      <div className="prdr-edit-layout">
        {/* 左：章节结构导航 */}
        <aside className="prdr-edit-side">
          <div className="prdr-edit-side-head">
            <span>章節結構（{sections.length}）</span>
            <Button size="small" type="primary" icon={<PlusOutlined />} onClick={addSection}>新增</Button>
          </div>
          <div className="prdr-edit-side-list">
            {sections.length === 0 && (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚無章節" style={{ padding: '24px 0' }} />
            )}
            {sections.map((s, i) => (
              <div
                key={s.id} role="button" tabIndex={0}
                className={`prdr-edit-side-row${i === selIdx ? ' is-active' : ''}`}
                onClick={() => setSel(i)}
                onKeyDown={e => { if (e.key === 'Enter') setSel(i) }}
              >
                <span className="prdr-edit-side-no">{String(i + 1).padStart(2, '0')}</span>
                <span className="prdr-edit-side-title">{s.title || '未命名章節'}</span>
                <span className="prdr-edit-side-ops" onClick={e => e.stopPropagation()}>
                  <Button size="small" type="text" aria-label="上移" icon={<ArrowUpOutlined />} disabled={i === 0} onClick={() => moveSection(i, -1)} />
                  <Button size="small" type="text" aria-label="下移" icon={<ArrowDownOutlined />} disabled={i === sections.length - 1} onClick={() => moveSection(i, 1)} />
                  <Button size="small" type="text" danger aria-label="刪除章節" icon={<DeleteOutlined />} onClick={() => removeSection(i)} />
                </span>
              </div>
            ))}
          </div>
        </aside>

        {/* 右：宽幅编辑区 */}
        <section className="prdr-edit-main">
          <div className="prdr-edit-card">
            <div className="prdr-edit-card-title">文檔標題</div>
            <Input value={title} maxLength={120} onChange={e => setTitle(e.target.value)} placeholder="如：無敵星星廣告產品需求文檔" />
            <label style={{ display: 'block', marginTop: 12 }}>{t('prdRevision.summary')}<Input.TextArea rows={3} maxLength={500} showCount value={summary} onChange={event => setSummary(event.target.value)} /></label>
            {version.status === 'published' && <label style={{ display: 'block', marginTop: 20 }}>{t('prdRevision.note')}<RemarkTextArea value={note} onChange={event => setNote(event.target.value)} /></label>}
          </div>

          {selected ? (
            <div className="prdr-edit-card" key={`${selected.id}:${editorEpoch}`}>
              <div className="prdr-edit-card-title">
                章節 {String(selIdx + 1).padStart(2, '0')}
                <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-3)' }}>標題 / 章節配圖 / 圖注 / 正文</span>
              </div>
              <Input value={selected.title} placeholder="章節標題" style={{ marginBottom: 12 }}
                onChange={e => mutateSelected(s => ({ ...s, title: e.target.value }))} />
              <Input value={selected.caption} placeholder="圖注（左頁圖下方說明）" style={{ marginBottom: 12 }}
                onChange={e => mutateSelected(s => ({ ...s, caption: e.target.value }))} />

              {/* 章节配图：快照 / 上传 / 全局粘贴；hover 浮现紧凑工具栏（空态常驻可见） */}
              <div
                className={`prdr-edit-fig-lg${!selected.figureImage && !selected.figure ? ' is-empty' : ''}`}
              >
                {selected.figureImage ? (
                  <PrdImage className="prdr-edit-fig-img" src={selected.figureImage} alt={selected.caption || '章節配圖'} />
                ) : selected.figure ? (
                  <PrdFigure kind={selected.figure} product={product} />
                ) : (
                  <div className="prdr-fig-empty">
                    <PictureOutlined />
                    <span>尚無章節配圖</span>
                    <span className="prdr-fig-empty-tip">用「快照」截取業務頁面，或「上傳」/ Ctrl+V 粘貼本地截圖</span>
                  </div>
                )}
                {selected.figure && !selected.figureImage && (
                  <span className="prdr-fig-legacy-note">舊版內置插圖 · 建議以快照替換</span>
                )}
                <div className="prdr-fig-toolbar">
                  <Tooltip title="快照：截取業務頁面設為本章配圖">
                    <Button size="small" type="text" aria-label="快照配圖" icon={<CameraOutlined />} onClick={() => setSnapTarget('figure')} />
                  </Tooltip>
                  <Tooltip title="上傳本地圖片">
                    <Button size="small" type="text" aria-label="上傳配圖" icon={<UploadOutlined />} onClick={() => figFileRef.current?.click()} />
                  </Tooltip>
                  {(selected.figureImage || selected.figure) && (
                    <Tooltip title="移除配圖">
                      <Button size="small" type="text" danger aria-label="移除配圖" icon={<DeleteOutlined />} onClick={clearFigure} />
                    </Tooltip>
                  )}
                </div>
                <input ref={figFileRef} type="file" accept="image/*" hidden onChange={onFigureFile} />
              </div>

              {/* 连续正文：单一 Tiptap 编辑器（全局工具栏 + 内嵌对象 + 浮动块手柄） */}
              <PrdSectionEditor
                ref={editorRef}
                initialBlocks={selected.blocks}
                onChange={handleBlocksChange}
                onRequestImage={() => blockFileRef.current?.click()}
                onRequestSnapshot={() => setSnapTarget('block')}
              />
              <input ref={blockFileRef} type="file" accept="image/*" hidden onChange={onBlockFile} />
            </div>
          ) : (
            <div className="prdr-edit-card">
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚無章節，點擊左側「新增」創建第一個章節">
                <Button type="primary" icon={<PlusOutlined />} onClick={addSection}>新增章節</Button>
              </Empty>
            </div>
          )}
        </section>
      </div>

      {selected && (
        <PageSnapshotModal
          open={snapTarget !== null}
          target={snapTarget ?? 'block'}
          sectionTitle={selected.title}
          onClose={() => setSnapTarget(null)}
          onInsert={handleSnapInsert}
        />
      )}

      <div className="form-footer">
        <Button onClick={backToRead}>取消</Button>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleSave}>{version.status === 'draft' ? t('prdRevision.saveDraft') : t('prdRevision.saveRevision')}</Button>
      </div>
    </div>
    {historyOpen && <PrdRevisionHistoryView key={version.id} version={version} hasUnsavedChanges={hasUnsavedChanges} onRestored={handleRestored} onBack={() => setHistoryOpen(false)} />}
    </>
  )
}
