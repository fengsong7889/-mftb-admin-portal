/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 独立编辑页（替代侧边抽屉，宽幅好操作）。
 * 左侧章节结构导航（增删 / 上下移 / 选中），右侧宽幅编辑区：
 * 文档标题 + 章节标题 / 章节配图（快照 / 上传 / 粘贴）/ 图注 + 正文块编辑。
 * 配图统一来自「页面快照」（截取其他业务系统真实菜单页）或本地截图上传/粘贴，
 * 不再提供内置插图选择；存量章节的旧内置插图仅保留渲染，可一键替换。
 * 「快照」入口为紧凑按钮：章节标题行（插入正文附图）与配图区 hover 工具栏（设为左页配图）。
 * 仅草稿可保存（原地覆盖）；发布/归档快照不可变，须回阅读页经编辑入口创新草稿。
 */
import { useMemo, useEffect, useRef, useState } from 'react'
import { Alert, Button, Dropdown, Empty, Input, Popover, Select, Tag, Tooltip, message } from 'antd'
import {
  ArrowDownOutlined, ArrowUpOutlined, CameraOutlined, DeleteOutlined, DownOutlined,
  HolderOutlined, OrderedListOutlined, PictureOutlined, PlusOutlined, SaveOutlined,
  TableOutlined, UnorderedListOutlined, UploadOutlined,
} from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import DetailPageHeader from '@/components/DetailPageHeader'
import {
  VERSION_STATUS_META,
  type PrdBlock, type PrdSection,
} from './data'
import type { PrdListKind } from './inlineFormat'
import { persistImage, saveDraft } from './api'
import { imageFileToBlob } from './pageSnapshot'
import { ensurePrdVersion, invalidatePrdVersion, usePrdBook, usePrdVersion } from './book'
import PrdFigure from './PrdFigure'
import PrdImage from './PrdImage'
import PageSnapshotModal from './PageSnapshotModal'
import PrdTableEditor, { TableSizePicker } from './PrdTableEditor'
import { emptyTableRows, type TableSize } from './prdTable'
import RichBlockEditor from './RichBlockEditor'
import './prdReader.css'

export default function PrdEdit() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const id = new URLSearchParams(search).get('id') ?? ''
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('doc-prd-library:edit')

  const book = usePrdBook()
  const version = usePrdVersion(id).version
  const product = useMemo(() => book.products.find(p => p.key === version?.productKey), [version, book.products])
  useEffect(() => { void ensurePrdVersion(id) }, [id])

  const [title, setTitle] = useState(version?.title ?? '')
  const [sections, setSections] = useState<PrdSection[]>(() => version ? structuredClone(version.sections) : [])
  const [sel, setSel] = useState(0)
  /** 保存中标记：提到组件顶部——Hook 不能跟在提前 return 之后，否则少一个钩子直接渲染崩溃 */
  const [saving, setSaving] = useState(false)
  /** 快照弹窗目标：figure=设为章节配图，block=插入正文附图，null=关闭 */
  const [snapTarget, setSnapTarget] = useState<'figure' | 'block' | null>(null)
  /** 块拖拽排序：被拖块 id + 落点提示（只改数组顺序，不动块 id 与内容） */
  const [dragBlockId, setDragBlockId] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  /** 刚插入的表格块 id：只给它自动聚焦，打开存量文档时不抢焦点 */
  const [justInsertedTable, setJustInsertedTable] = useState<string | null>(null)
  const [addTableOpen, setAddTableOpen] = useState(false)
  const figFileRef = useRef<HTMLInputElement | null>(null)
  const blockFileRef = useRef<HTMLInputElement | null>(null)
  /** 全局截图粘贴入口（零步骤）：实际处理函数每帧刷新，避开提前 return 的 hooks 顺序限制 */
  const docPasteRef = useRef<(e: ClipboardEvent) => void>(() => {})

  useEffect(() => {
    const onDocPaste = (e: ClipboardEvent) => docPasteRef.current(e)
    document.addEventListener('paste', onDocPaste)
    return () => document.removeEventListener('paste', onDocPaste)
  }, [])

  /** 正文是异步取回的：到齐后一次性植入表单（否则首帧拿到空值就永远空着） */
  useEffect(() => {
    if (!version) return
    setTitle(version.title)
    setSections(structuredClone(version.sections))
    setSel(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 故意只跟版本 id：编辑中的草稿不被同版本的后台刷新覆盖
  }, [version?.id])

  const backToRead = () => navigate(`/doc-prd-library/read?id=${id}`)

  /** 正文尚未取回：不能当成「版本不存在」报错，先给加载态 */
  if (!version && !book.offline) {
    return (
      <div className="content-area">
        <Alert type="info" showIcon message="正在載入文檔正文…" />
      </div>
    )
  }

  if (!version || !product) {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message="文檔版本不存在或链接無效"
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
  if (version.status !== 'draft') {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message="已發布 / 已歸檔快照不可變"
          description="請回閱讀頁點擊「編輯」，系統將按變更類型建議版本號創建新草稿後再編輯。"
          action={<Button size="small" onClick={backToRead}>返回閱讀</Button>} />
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

  /* ── 正文块操作 ── */
  const addBlock = (type: PrdBlock['type'], listKind?: PrdListKind) => mutateSelected(s => ({
    ...s, blocks: [...s.blocks, {
      id: `blk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, type, text: '',
      ...(type === 'li' ? { listKind: listKind ?? 'ul' } : {}),
    }],
  }))
  const removeBlock = (blockId: string) =>
    mutateSelected(s => ({ ...s, blocks: s.blocks.filter(b => b.id !== blockId) }))
  /** 上移/下移：只交换数组位置，块对象引用不变（id / formats / lists / 批注锚点全保留） */
  const moveBlock = (blockId: string, dir: -1 | 1) => mutateSelected(s => {
    const i = s.blocks.findIndex(b => b.id === blockId)
    const j = i + dir
    if (i < 0 || j < 0 || j >= s.blocks.length) return s
    const blocks = [...s.blocks]
    ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
    return { ...s, blocks }
  })
  /** 拖拽落点：把被拖块插到目标块前/后；同样只改顺序不改内容 */
  const reorderBlock = (dragId: string, targetId: string, pos: 'before' | 'after') => mutateSelected(s => {
    const from = s.blocks.findIndex(b => b.id === dragId)
    let to = s.blocks.findIndex(b => b.id === targetId)
    if (from < 0 || to < 0 || from === to) return s
    const blocks = [...s.blocks]
    const [moved] = blocks.splice(from, 1)
    if (from < to) to -= 1
    blocks.splice(pos === 'after' ? to + 1 : to, 0, moved)
    return { ...s, blocks }
  })
  /** 插入空表格块：锚定块正下方（null = 章节末尾）。只新增块、不动现有块，
   *  所以批注偏移 / formats / lists 均零影响；也不做「转表格」（那条路径会
   *  被后端丢弃 formats/lists 并让旧批注静默不再渲染） */
  const insertTableAfter = (anchorId: string | null, size: TableSize) => {
    const block: PrdBlock = {
      id: `tbl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      type: 'table', text: '', rows: emptyTableRows(size),
    }
    mutateSelected(s => {
      const i = anchorId ? s.blocks.findIndex(b => b.id === anchorId) : -1
      if (i < 0) return { ...s, blocks: [...s.blocks, block] }
      const blocks = [...s.blocks]
      blocks.splice(i + 1, 0, block)
      return { ...s, blocks }
    })
    setJustInsertedTable(block.id)
  }
  /** 拖拽事件挂在块行容器：只有 grip 可拖，不会劫持 contentEditable 内的文字选区拖拽 */
  const dragRowProps = (b: PrdBlock) => ({
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      if (!dragBlockId || dragBlockId === b.id) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const r = e.currentTarget.getBoundingClientRect()
      const pos: 'before' | 'after' = e.clientY < r.top + r.height / 2 ? 'before' : 'after'
      setDropHint(prev => (prev?.id === b.id && prev.pos === pos ? prev : { id: b.id, pos }))
    },
    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
      if (!dragBlockId) return
      e.preventDefault()
      reorderBlock(dragBlockId, b.id, dropHint?.id === b.id ? dropHint.pos : 'before')
      setDragBlockId(null)
      setDropHint(null)
    },
  })
  const rowCls = (b: PrdBlock, base: string) =>
    `${base}${dragBlockId === b.id ? ' is-dragging' : ''}${dropHint?.id === b.id ? (dropHint.pos === 'before' ? ' is-drop-before' : ' is-drop-after') : ''}`
  /** 块操作簇：拖拽 grip + 上移/下移 + 删除，与章节导航同一套紧凑图标按钮 */
  const blockOps = (b: PrdBlock, i: number, count: number) => (
    <span className="prdr-edit-block-ops">
      <Tooltip title="拖拽調整順序">
        <span
          className="prdr-edit-block-grip" draggable
          onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); setDragBlockId(b.id) }}
          onDragEnd={() => { setDragBlockId(null); setDropHint(null) }}
        >
          <HolderOutlined />
        </span>
      </Tooltip>
      <Tooltip title="上移">
        <Button size="small" type="text" aria-label="上移塊" icon={<ArrowUpOutlined />} disabled={i === 0} onClick={() => moveBlock(b.id, -1)} />
      </Tooltip>
      <Tooltip title="下移">
        <Button size="small" type="text" aria-label="下移塊" icon={<ArrowDownOutlined />} disabled={i === count - 1} onClick={() => moveBlock(b.id, 1)} />
      </Tooltip>
      <Tooltip title="刪除塊">
        <Button size="small" type="text" danger aria-label="刪除塊" icon={<DeleteOutlined />} onClick={() => removeBlock(b.id)} />
      </Tooltip>
    </span>
  )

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

  /** 粘贴截图：编辑页任意位置 Ctrl/Cmd+V 零步骤插入——
   *  焦点在配图区→设为左页配图；其余位置→追加为当前章节附图块；
   *  文本输入面（contentEditable / input / textarea）内的粘贴不劫持 */
  docPasteRef.current = (e: ClipboardEvent) => {
    if (e.defaultPrevented) return
    const t = e.target as HTMLElement | null
    if (!t || t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
    const file = Array.from(e.clipboardData?.items ?? []).find(i => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile()
    if (!file) return
    e.preventDefault()
    const intoFigure = !!t.closest('.prdr-edit-fig-lg')
    void readImageFile(file, url => {
      if (intoFigure) {
        setFigureImage(url)
        message.success('章節配圖已更新')
      } else {
        mutateSelected(s => ({ ...s, blocks: [...s.blocks, { id: `img-${Date.now().toString(36)}`, type: 'image', text: url, width: 100 }] }))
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
      mutateSelected(s => ({ ...s, blocks: [...s.blocks, { id: `img-${Date.now().toString(36)}`, type: 'image', text: url, width: 100 }] }))
      message.success('圖片已插入該章節正文')
    })
  }
  /** 粘贴截图统一由 docPasteRef 全局入口处理（见下方） */

  const handleSnapInsert = (result: { ref: string; caption: string; width: number }) => {
    if (snapTarget === 'figure') {
      setFigureImage(result.ref, result.caption)
      message.success('已設為章節配圖')
    } else {
      mutateSelected(sec => ({
        ...sec, blocks: [...sec.blocks, {
          id: `img-${Date.now().toString(36)}`, type: 'image',
          text: result.ref, width: result.width, caption: result.caption,
        }],
      }))
      message.success('快照已插入該章節正文')
    }
    setSnapTarget(null)
  }

  const handleSave = async () => {
    if (!title.trim()) { message.warning('請填寫文檔標題'); return }
    if (sections.length === 0) { message.warning('至少保留一個章節'); return }
    if (sections.some(s => !s.title.trim())) { message.warning('章節標題不能為空'); return }
    if (version.status !== 'draft') { message.error('僅草稿可編輯'); return }
    setSaving(true)
    try {
      await saveDraft(id, { title: title.trim(), sections, rowVersion: version.rowVersion })
      invalidatePrdVersion(id)
      await ensurePrdVersion(id, true)
      message.success('草稿已保存')
      backToRead()
    } catch (err) {
      // 409 并发冲突、400 正文越界都要原样告知，不能假装已保存
      message.error(err instanceof Error && err.message ? err.message : '保存失敗，請稍後重試')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="content-area">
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
          </div>

          {selected ? (
            <div className="prdr-edit-card" key={selected.id}>
              <div className="prdr-edit-card-title">
                章節 {String(selIdx + 1).padStart(2, '0')}
                <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-3)' }}>標題 / 章節配圖 / 圖注 / 正文</span>
                <Button
                  size="small" icon={<CameraOutlined />}
                  style={{ marginLeft: 'auto' }}
                  title="截取業務系統頁面，作為附圖插入本章正文"
                  onClick={() => setSnapTarget('block')}
                >
                  快照
                </Button>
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

              {/* 正文块编辑（全局 Ctrl/Cmd+V 粘贴截图自动追加附图块） */}
              <div className="prdr-edit-blocks">
                {selected.blocks.map((b, i) => (
                  b.type === 'image' ? (
                    <div className={rowCls(b, 'prdr-edit-img-block')} key={b.id} {...dragRowProps(b)}>
                      <PrdImage src={b.text} alt={b.caption || '快照附圖'} style={{ width: `${b.width ?? 100}%` }} />
                      <div className="prdr-edit-img-meta">
                        <Input size="small" value={b.caption ?? ''} placeholder="圖注（來源 / 說明）" maxLength={80}
                          onChange={e => mutateSelected(s => ({ ...s, blocks: s.blocks.map(x => x.id === b.id ? { ...x, caption: e.target.value } : x) }))} />
                        <Select size="small" value={b.width ?? 100} style={{ width: 92, flex: 'none' }}
                          onChange={v => mutateSelected(s => ({ ...s, blocks: s.blocks.map(x => x.id === b.id ? { ...x, width: v } : x) }))}
                          options={[{ value: 100, label: '寬 100%' }, { value: 75, label: '寬 75%' }, { value: 50, label: '寬 50%' }]} />
                        {blockOps(b, i, selected.blocks.length)}
                      </div>
                    </div>
                  ) : b.type === 'table' ? (
                    <div className={rowCls(b, 'prdr-edit-table-block')} key={b.id} {...dragRowProps(b)}>
                      <PrdTableEditor
                        rows={b.rows ?? []}
                        autoFocus={justInsertedTable === b.id}
                        onChange={rows => mutateSelected(s => ({ ...s, blocks: s.blocks.map(x => x.id === b.id ? { ...x, rows } : x) }))}
                      />
                      <div className="prdr-edit-table-foot">
                        <span className="prdr-edit-table-note">
                          表格塊（{b.rows?.length ?? 0} 行 × {(b.rows ?? []).reduce((m, r) => Math.max(m, r.length), 0)} 列）
                        </span>
                        {blockOps(b, i, selected.blocks.length)}
                      </div>
                    </div>
                  ) : (
                    <div className={rowCls(b, 'prdr-edit-block-row')} key={b.id} {...dragRowProps(b)}>
                      <Select size="small" style={{ width: 86, flex: 'none' }} value={b.type}
                        onChange={v => mutateSelected(s => ({ ...s, blocks: s.blocks.map(x => {
                          if (x.id !== b.id) return x
                          const next: PrdBlock = { ...x, type: v as PrdBlock['type'] }
                          // 列表块标记是块级：进 li 补默认 ul 并清行级 lists；
                          // 出 li 去掉块级标记，避免残留字段误导阅读页
                          if (v === 'li') { next.listKind = x.listKind ?? 'ul'; next.lists = undefined }
                          else { delete next.listKind; if (x.type === 'li') next.lists = undefined }
                          return next
                        }) }))}
                        options={[{ value: 'h3', label: '標題' }, { value: 'p', label: '段落' }, { value: 'li', label: '列表' }, { value: 'quote', label: '引用' }]} />
                      <div className="prdr-edit-block-body">
                        <RichBlockEditor
                          value={b.text}
                          formats={b.formats}
                          lists={b.lists}
                          blockListKind={b.type === 'li' ? (b.listKind ?? 'ul') : undefined}
                          onBlockListKind={k => mutateSelected(s => ({ ...s, blocks: s.blocks.map(x => x.id === b.id ? { ...x, listKind: k, lists: undefined } : x) }))}
                          onInsertTable={b.type === 'h3' || b.type === 'p' || b.type === 'li' ? size => insertTableAfter(b.id, size) : undefined}
                          placeholder={b.type === 'h3' ? '輸入標題…' : b.type === 'li' ? '輸入列表項…' : b.type === 'quote' ? '輸入引用內容…' : '輸入段落內容，選中文字可用工具欄加粗 / 變色 / 調字號 / 加編號…'}
                          onChange={(text, formats, lists) => mutateSelected(s => ({ ...s, blocks: s.blocks.map(x => x.id === b.id ? { ...x, text, formats, lists: x.type === 'li' ? undefined : lists } : x) }))}
                        />
                      </div>
                      {blockOps(b, i, selected.blocks.length)}
                    </div>
                  )
                ))}
                <div className="prdr-edit-add-block">
                  <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => addBlock('p')}>段落</Button>
                  <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => addBlock('h3')}>標題</Button>
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        { key: 'ol', icon: <OrderedListOutlined />, label: '有序編號列表（1. 2. 3.）' },
                        { key: 'ul', icon: <UnorderedListOutlined />, label: '無序圓點列表（•）' },
                      ],
                      onClick: ({ key }) => addBlock('li', key as PrdListKind),
                    }}
                  >
                    <Button size="small" type="dashed" icon={<PlusOutlined />}>
                      列表 <DownOutlined className="prdr-add-caret" />
                    </Button>
                  </Dropdown>
                  <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => addBlock('quote')}>引用</Button>
                  <Popover
                    open={addTableOpen}
                    onOpenChange={setAddTableOpen}
                    trigger="click"
                    placement="top"
                    destroyOnHidden
                    content={<TableSizePicker onOk={size => { setAddTableOpen(false); insertTableAfter(null, size) }} />}
                  >
                    <Button size="small" type="dashed" icon={<TableOutlined />}>表格</Button>
                  </Popover>
                  <Button size="small" type="dashed" icon={<PictureOutlined />} onClick={() => blockFileRef.current?.click()}>圖片</Button>
                  <input ref={blockFileRef} type="file" accept="image/*" hidden onChange={onBlockFile} />
                </div>
              </div>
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
        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleSave}>保存草稿</Button>
      </div>
    </div>
  )
}