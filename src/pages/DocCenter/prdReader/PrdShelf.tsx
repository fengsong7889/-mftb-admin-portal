/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 一级入口（效果图形态）：眉题英雄区 → 继续阅读条 → 分类页签 → 书籍卡片网格。
 * 继续阅读多级兕底：真实进度 → 最新已发布 → 最新任意状态文档 → 最新需求入口引导；仅空库隐藏。
 * 删除保护：仍有版本记录的产品线禁止直接下架（须先到版本列表清空）；空产品二次确认。
 * 内置产品误删安全网：英雄区「恢復內置需求」找回种子产品与内置版本。
 * 新建与编辑共用 antd ColorPicker：hex 输出 + 四组预设色板，书身/书脊/版本徽章统一跟随。
 */
import { useEffect, useMemo, useState } from 'react'
import { Button, ColorPicker, Drawer, Dropdown, Empty, Input, Modal, Select, message } from 'antd'
import {
  ArrowUpOutlined, ClockCircleOutlined, EllipsisOutlined,
  PlusOutlined, RightOutlined, SearchOutlined, UndoOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import {
  getVersion, isValidHex, latestProgress,
  loadVersions, UNCATEGORIZED_KEY,
  PRODUCT_COLOR_PRESETS, VERSION_STATUS_META,
  type PrdProduct, type PrdVersionStatus,
} from './data'
import { createProduct, deleteProduct, listProducts, restoreProduct, updateProduct } from './api'
import { ensurePrdVersion, hydratePrdBook, usePrdBook } from './book'
import { PrdCover } from './PrdFigure'
import './prdReader.css'

type SortKey = 'updated' | 'name' | 'versions'
/** 继续阅读候选项：显式命名而不是 `typeof best`，否则循环内赋值后类型被窄化到 never */
type ResumeCandidate = {
  product: PrdProduct
  version: { id: string; version: string; createdAt: string; status: PrdVersionStatus }
}
interface ProductFormState {
  name: string
  desc: string
  category: string
  colorHex: string
}

const DEFAULT_COLOR = '#E8720C'

/** 嵌入式 ColorPicker：hex 输出 + 四组预设色板，弹层挂到表单容器防溢出截断 */
function ColorField({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <ColorPicker
      className="prdr-color-field"
      showText format="hex" disabledAlpha
      value={value}
      onChange={color => onChange(color.toHexString().toUpperCase())}
      presets={PRODUCT_COLOR_PRESETS}
      placement="bottomLeft"
      getPopupContainer={node => node.parentElement ?? document.body}
    />
  )
}

export default function PrdShelf() {
  const navigate = useNavigate()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('doc-prd-library:edit')
  /** 取数订阅：后端可达时交回接口缓存，不可达时 api 层已逐个回落本地 */
  const book = usePrdBook()
  useEffect(() => { void hydratePrdBook() }, [])
  /** 只预取「继续阅读」那一份正文：卡片要显示读到哪一节，其余版本留在元数据不拉 */
  useEffect(() => {
    const p = latestProgress()
    if (p) void ensurePrdVersion(p.versionId)
  }, [book.ready, book.products])
  const [keyword, setKeyword] = useState('')
  const [tab, setTab] = useState<string>('all')
  const [sort, setSort] = useState<SortKey>('updated')
  const products = book.products
  /** 分类字典只读展示：维护入口在「空間管理 → 需求文檔庫分類」 */
  const categories = book.categories
  const [adding, setAdding] = useState(false)
  const [newForm, setNewForm] = useState<ProductFormState>({ name: '', desc: '', category: 'ad', colorHex: DEFAULT_COLOR })
  const [editing, setEditing] = useState<PrdProduct | null>(null)
  const [editForm, setEditForm] = useState<ProductFormState>({ name: '', desc: '', category: 'ad', colorHex: DEFAULT_COLOR })

  /** 封面标签：字典收录的分类用「分類名+文檔」，其余（含兜底 other）用通用标签 */
  const coverLabel = (cat: string) => {
    const name = categories.find(c => c.key === cat)?.name
    return name ? `${name}文檔` : '產品需求文檔'
  }
  /** 产品线表单的分类选项：字典页签 + 不设页签的兜底项 */
  const categoryOptions = [
    ...categories.map(c => ({ value: c.key, label: c.name })),
    { value: UNCATEGORIZED_KEY, label: '其他（不設頁簽）' },
  ]
  const validCategory = (cat: string) => (categories.some(c => c.key === cat) ? cat : UNCATEGORIZED_KEY)

  /** 入口卡片口径：版本数 + 最近更新人 + 最近更新时间 */
  const entries = useMemo(() => products.map((p, i) => {
    const versions = book.versions[p.key] ?? loadVersions(p.key)
    return {
      product: p, index: i + 1, count: versions.length,
      updatedBy: versions[0]?.author ?? '',
      updatedAt: versions[0]?.createdAt ?? '',
    }
  }), [products, book.versions])

  const visible = useMemo(() => {
    const k = keyword.trim().toLowerCase()
    let list = entries.filter(e =>
      (tab === 'all' || e.product.category === tab)
      && (!k || e.product.name.toLowerCase().includes(k) || e.product.desc.toLowerCase().includes(k)),
    )
    list = [...list].sort((a, b) => {
      if (sort === 'name') return a.product.name.localeCompare(b.product.name, 'zh-Hant')
      if (sort === 'versions') return b.count - a.count
      return b.updatedAt.localeCompare(a.updatedAt)
    })
    return list
  }, [entries, keyword, tab, sort])

  /** 继续阅读多级兜底：真实进度 → 最新已发布 → 最新任意状态 → 最新需求入口；仅空库返回 null */
  const resume = useMemo(() => {
    const p = latestProgress()
    if (p) {
      const version = getVersion(p.versionId)
      const product = version ? products.find(x => x.key === version.productKey) : null
      if (version && product) {
        const idx = Math.max(0, Math.min(p.section, Math.max(version.sections.length - 1, 0)))
        return {
          href: `/doc-prd-library/read?id=${version.id}`,
          title: `${product.name} · ${version.version}`,
          sub: version.sections.length
            ? `讀到第 ${idx + 1} 節 · ${version.sections[idx]?.title ?? '產品概述'}`
            : `讀到第 ${p.section + 1} 頁`,
          kicker: '繼續上次閱讀', go: '繼續閱讀', guide: false,
        }
      }
    }
    // 读过的文档被删除 / 从未阅读：推荐最新已发布；无已发布时推荐最新任意状态文档
    let best: ResumeCandidate | null = null
    let anyBest: ResumeCandidate | null = null
    for (const prod of products) {
      for (const v of (book.versions[prod.key] ?? loadVersions(prod.key))) {
        const snap = { id: v.id, version: v.version, createdAt: v.createdAt, status: v.status }
        if (v.status === 'published' && (!best || v.createdAt > best.version.createdAt)) best = { product: prod, version: snap }
        if (!anyBest || v.createdAt > anyBest.version.createdAt) anyBest = { product: prod, version: snap }
      }
    }
    const pick = best ?? anyBest
    if (pick) {
      return {
        href: `/doc-prd-library/read?id=${pick.version.id}`,
        title: `${pick.product.name} · ${pick.version.version}`,
        sub: best
          ? `${pick.product.desc} ／ 發布於 ${pick.version.createdAt}`
          : `${VERSION_STATUS_META[pick.version.status as keyof typeof VERSION_STATUS_META].label} · 創建於 ${pick.version.createdAt}`,
        kicker: best ? '尚未閱讀，去瞅瞅？' : '最新文檔，去瞅瞅？', go: '立即閱讀', guide: true,
      }
    }
    // 全库无文档：推荐最近更新的需求入口，引导创建第一个版本
    if (products.length > 0) {
      const prod = [...products].sort((a, b) =>
        (loadVersions(b.key)[0]?.createdAt ?? '').localeCompare(loadVersions(a.key)[0]?.createdAt ?? ''))[0]
      return {
        href: `/doc-prd-library/versions?product=${prod.key}`,
        title: prod.name,
        sub: `${prod.desc} ／ 尚無文檔，去創建第一個版本？`,
        kicker: '推薦需求', go: '去看看', guide: true,
      }
    }
    return null
  }, [products, book.versions, book.detailCount])

  /** 内置产品误删安全网：下架的内置产品线（后端 status=0 / 本地墓碑）从「含下架」列表反推 */
  const [removedBuiltins, setRemovedBuiltins] = useState<PrdProduct[]>([])
  useEffect(() => {
    let alive = true
    const active = new Set(products.map(p => p.key))
    void listProducts(true).then(all => { if (alive) setRemovedBuiltins(all.filter(p => p.builtin && !active.has(p.key))) }).catch(() => { /* 降级失败不影响书架主体 */ })
    return () => { alive = false }
  }, [products, book.versions])
  const handleRestore = () => {
    if (removedBuiltins.length === 0) return
    const names = removedBuiltins.map(p => p.name).join('、')
    Modal.confirm({
      title: `恢復內置需求「${names}」？`,
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <p style={{ margin: 0, color: 'var(--text-2)' }}>
            將恢復內置產品線及其內置版本快照與種子批注；下架期間被清除的自定義版本、批注與閱讀進度無法找回。
          </p>
        </div>
      ),
      okText: '恢復',
      cancelText: '取消',
      onOk: async () => {
        for (const p of removedBuiltins) await restoreProduct(p.key)
        await hydratePrdBook(true)
        message.success(`已恢復內置需求「${names}」`)
      },
    })
  }

  const handleCreate = async () => {
    const name = newForm.name.trim()
    if (!name) {
      message.warning('請填寫產品線名稱')
      return
    }
    if (!isValidHex(newForm.colorHex)) {
      message.warning('請選擇預設色或填寫合法的自訂色值（#RRGGBB）')
      return
    }
    if (products.some(p => p.name === name)) {
      message.warning('已存在同名產品線')
      return
    }
    const created = await createProduct({ name, desc: newForm.desc.trim(), category: newForm.category, colorHex: newForm.colorHex.toUpperCase() })
    if (!created) {
      message.error('上架失敗，請稍後重試')
      return
    }
    await hydratePrdBook(true)
    setAdding(false)
    setNewForm({ name: '', desc: '', category: 'ad', colorHex: DEFAULT_COLOR })
    message.success(`產品線「${name}」已上架`)
    navigate(`/doc-prd-library/versions?product=${created.key}`)
  }

  /** 编辑信息：与新建同一套表单，预填当前值 */
  const openEdit = (product: PrdProduct) => {
    setEditing(product)
    setEditForm({ name: product.name, desc: product.desc, category: product.category, colorHex: product.customColor ?? DEFAULT_COLOR })
  }

  const handleEditSave = async () => {
    if (!editing) return
    if (!editForm.name.trim()) {
      message.warning('請填寫產品線名稱')
      return
    }
    if (!isValidHex(editForm.colorHex)) {
      message.warning('請選擇預設色或填寫合法的自訂色值（#RRGGBB）')
      return
    }
    const next = await updateProduct(editing.key, {
      name: editForm.name, desc: editForm.desc, category: editForm.category, colorHex: editForm.colorHex.toUpperCase(),
    })
    if (!next) {
      message.error('產品線不存在或不可編輯')
    } else {
      await hydratePrdBook(true)
      message.success(`「${next.name}」已更新`)
    }
    setEditing(null)
  }

  /** 下架删除保护：仍有版本记录的产品线禁止直接下架（防误删需求资产）；空产品二次确认 */
  const handleDelete = (product: PrdProduct) => {
    const versions = loadVersions(product.key)
    if (versions.length > 0) {
      const publishedCount = versions.filter(v => v.status === 'published').length
      Modal.confirm({
        title: `「${product.name}」仍有版本記錄，暫不能下架`,
        className: 'custom-confirm-modal',
        icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
        content: (
          <div className="confirm-info-card">
            <p style={{ margin: 0, color: 'var(--text-2)' }}>
              該需求下共有 <b>{versions.length}</b> 個版本（其中已發布 <b>{publishedCount}</b> 個）。
              為防止誤刪需求資產，請先到版本列表逐條刪除版本（已發布版本需先歸檔），清空後方可下架。
            </p>
          </div>
        ),
        okText: '前往處理版本',
        cancelText: '關閉',
        onOk: () => navigate(`/doc-prd-library/versions?product=${product.key}`),
      })
      return
    }
    Modal.confirm({
      title: `確認下架「${product.name}」？`,
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <p style={{ margin: 0, color: 'var(--text-2)' }}>確認下架刪除該需求入口？</p>
        </div>
      ),
      okText: '下架刪除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        if (await deleteProduct(product.key)) {
          await hydratePrdBook(true)
          message.success(`「${product.name}」已下架`)
        } else {
          message.error('下架失敗')
        }
      },
    })
  }

  return (
    <div className="prdr-bleed">
      <div className="prdr-shelf">
        {/* 英雄区：眉题逐字符对齐设计图 */}
        <div className="prdr-hero">
          <div>
            <div className="prdr-eyebrow">YOUR KNOWLEDGE SHELF</div>
            <h1 className="prdr-hero-title">需求，都在這裡</h1>
            <div className="prdr-hero-sub">像瀏覽書架一樣，找到每一份需求的來龍去脈。</div>
          </div>
          <div className="prdr-hero-meta" style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'flex-end' }}>
            <span>已收錄<b>{String(entries.length).padStart(2, '0')}</b>個項目</span>
            {canEdit && removedBuiltins.length > 0 && (
              <Button type="link" size="small" icon={<UndoOutlined />} onClick={handleRestore}
                style={{ padding: 0, height: 'auto', fontSize: 12 }}>
                恢復內置需求
              </Button>
            )}
          </div>
        </div>

        {/* 继续阅读：多级兕底（进度 / 最新已发布 / 最新文档 / 需求入口引导），仅空库隐藏 */}
        {resume && (
          <div
            className={`prdr-continue${resume.guide ? ' is-guide' : ''}`} role="button" tabIndex={0}
            onClick={() => navigate(resume.href)}
            onKeyDown={e => { if (e.key === 'Enter') navigate(resume.href) }}
          >
            <span className="prdr-continue-icon"><ClockCircleOutlined /></span>
            <div className="prdr-continue-body">
              <div className="prdr-continue-kicker">{resume.kicker}</div>
              <div className="prdr-continue-title">{resume.title}</div>
              <div className="prdr-continue-sub">{resume.sub}</div>
            </div>
            <span className="prdr-continue-go">{resume.go} <RightOutlined style={{ fontSize: 11 }} /></span>
          </div>
        )}

        {/* 区块标题 + 搜索 / 排序 */}
        <div className="prdr-section-head">
          <div>
            <div className="prdr-section-title">全部需求</div>
            <div className="prdr-section-tip">按項目歸檔，點擊書籍查看需求文檔及其版本</div>
          </div>
          <div className="prdr-section-tools">
            <Input
              allowClear prefix={<SearchOutlined style={{ color: 'var(--text-3)' }} />}
              placeholder="搜索文檔名稱或關鍵詞" value={keyword} onChange={e => setKeyword(e.target.value)}
            />
            <Select
              value={sort} onChange={v => setSort(v)} style={{ width: 120 }}
              options={[
                { value: 'updated', label: '最近更新' },
                { value: 'name', label: '按名稱' },
                { value: 'versions', label: '按版本數' },
              ]}
            />
          </div>
        </div>

        {/* 分类页签：字典驱动（全部 + 各分类）；维护入口在页签行右侧 */}
        <div className="prdr-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'all'}
            className={`prdr-tab${tab === 'all' ? ' is-active' : ''}`} onClick={() => setTab('all')}>
            全部文檔 <span className="prdr-tab-count">{String(entries.length).padStart(2, '0')}</span>
          </button>
          {categories.map(c => (
            <button key={c.key} type="button" role="tab" aria-selected={tab === c.key}
              className={`prdr-tab${tab === c.key ? ' is-active' : ''}`} onClick={() => setTab(c.key)}>
              {c.name} <span className="prdr-tab-count">{String(entries.filter(e => e.product.category === c.key).length).padStart(2, '0')}</span>
            </button>
          ))}
        </div>

        {/* 书籍卡片网格 */}
        {visible.length === 0 && !adding && !canEdit ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有匹配的需求文檔" style={{ padding: '36px 0' }} />
        ) : (
          <div className="prdr-card-grid">
            {visible.map((e, i) => (
              <div
                key={e.product.key} className="prdr-card" role="button" tabIndex={0}
                style={{ animationDelay: `${i * 0.05}s` }}
                onClick={() => navigate(`/doc-prd-library/versions?product=${e.product.key}`)}
                onKeyDown={ev => { if (ev.key === 'Enter') navigate(`/doc-prd-library/versions?product=${e.product.key}`) }}
              >
                {canEdit && (
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        { key: 'edit', label: '編輯資訊' },
                        { key: 'delete', label: '下架刪除', danger: true },
                      ],
                      onClick: ({ key, domEvent }) => {
                        domEvent.stopPropagation()
                        if (key === 'edit') openEdit(e.product)
                        else handleDelete(e.product)
                      },
                    }}
                  >
                    <Button
                      type="text" size="small" className="prdr-card-more" aria-label="更多操作"
                      icon={<EllipsisOutlined />} onClick={ev => ev.stopPropagation()}
                    />
                  </Dropdown>
                )}
                <div className="prdr-card-stage">
                  <span className="prdr-card-backdrop" />
                  <span className="prdr-card-book">
                    <PrdCover product={e.product} index={e.index} label={coverLabel(e.product.category)} />
                    <span className="prdr-book-badge"
                      style={e.product.customColor ? { background: `color-mix(in srgb, ${e.product.customColor} 82%, black)` } : undefined}>
                      {e.count} 版本
                    </span>
                  </span>
                </div>
                <div className="prdr-card-info">
                  <div className="prdr-card-name">
                    {e.product.name}
                    <ArrowUpOutlined className="prdr-card-arrow" style={{ transform: 'rotate(45deg)' }} />
                  </div>
                  <div className="prdr-card-meta">
                    <b>{e.updatedBy || '—'}</b> · 更新於 {e.updatedAt ? e.updatedAt.slice(5, 10) : '—'}
                  </div>
                </div>
              </div>
            ))}

            {canEdit && !keyword.trim() && tab === 'all' && (
              adding ? (
                <div className="prdr-card-ghost prdr-card-form">
                  <Input
                    autoFocus placeholder="產品線名稱" maxLength={20}
                    value={newForm.name} onChange={e => setNewForm(f => ({ ...f, name: e.target.value }))}
                    onPressEnter={handleCreate}
                  />
                  <Input
                    placeholder="一句話定位" maxLength={30}
                    value={newForm.desc} onChange={e => setNewForm(f => ({ ...f, desc: e.target.value }))}
                  />
                  <Select
                    value={validCategory(newForm.category)} onChange={v => setNewForm(f => ({ ...f, category: v }))}
                    options={categoryOptions}
                  />
                  <ColorField value={newForm.colorHex} onChange={hex => setNewForm(f => ({ ...f, colorHex: hex }))} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button type="primary" size="small" style={{ flex: 1 }} onClick={handleCreate}>上架</Button>
                    <Button size="small" onClick={() => setAdding(false)}>取消</Button>
                  </div>
                </div>
              ) : (
                <div className="prdr-card-ghost" role="button" tabIndex={0}
                  onClick={() => {
                    setNewForm(f => ({ ...f, category: categories.some(c => c.key === f.category) ? f.category : (categories[0]?.key ?? UNCATEGORIZED_KEY) }))
                    setAdding(true)
                  }}
                  onKeyDown={e => { if (e.key === 'Enter') setAdding(true) }}>
                  <PlusOutlined style={{ fontSize: 22 }} />
                  <span>新增產品線</span>
                </div>
              )
            )}
          </div>
        )}

        <div className="prdr-shelf-foot">選擇一本書，查看該項目所有的需求版本</div>
      </div>

      {/* 编辑产品线抽屉（与新建同一套表单，预填当前值） */}
      <Drawer
        title={`編輯資訊 · ${editing?.name ?? ''}`}
        width={380} open={!!editing} onClose={() => setEditing(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setEditing(null)}>取消</Button>
            <Button type="primary" onClick={handleEditSave}>保存</Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 6 }}>產品線名稱</div>
            <Input
              maxLength={20} value={editForm.name}
              onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 6 }}>一句話定位</div>
            <Input
              maxLength={30} value={editForm.desc}
              onChange={e => setEditForm(f => ({ ...f, desc: e.target.value }))}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 6 }}>需求分類</div>
            <Select
              style={{ width: '100%' }} value={validCategory(editForm.category)}
              onChange={v => setEditForm(f => ({ ...f, category: v }))}
              options={categoryOptions}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 6 }}>封面主色（書身 / 書脊 / 裝飾跟隨）</div>
            <ColorField value={editForm.colorHex} onChange={hex => setEditForm(f => ({ ...f, colorHex: hex }))} />
          </div>
          {editing && (
            <div className="prdr-edit-preview">
              <PrdCover
                product={{ ...editing, name: editForm.name || editing.name, customColor: isValidHex(editForm.colorHex) ? editForm.colorHex.toUpperCase() : undefined }}
                label={coverLabel(editForm.category)}
              />
            </div>
          )}
        </div>
      </Drawer>
    </div>
  )
}