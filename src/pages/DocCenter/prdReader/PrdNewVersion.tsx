/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 新建版本（form-page-style：渐变头部 + 白色模块卡片 + 底部操作栏）。
 * 作者标记变更类型 → 系统按语义化版本规则自动建议下一版本号（可覆盖确认）；
 * 首版无基线可选（隐藏基线选择，生成初始章节骨架）；迭代版默认继承生效版。
 * 创建即草稿，发布在版本列表执行（同一产品线仅一个生效版本）。
 */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Alert, Button, Form, Input, Select, Tag, message } from 'antd'
import {
  ApartmentOutlined, AppstoreAddOutlined, ArrowLeftOutlined, ArrowRightOutlined,
  BugOutlined, FileTextOutlined, LayoutOutlined, NumberOutlined, SaveOutlined,
  SlidersOutlined, ToolOutlined,
} from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useTranslation } from 'react-i18next'
import { fetchRevision } from './revisionApi'
import {
  compareVersions, loadVersions, parseVersion, suggestNextVersion, starterSections,
  CHANGE_KIND_META, CHANGE_KIND_ORDER, type PrdChangeKind,
} from './data'
import { createVersion } from './api'
import { hydratePrdBook, usePrdBook } from './book'
import './prdReader.css'

const KIND_ICONS: Record<PrdChangeKind, ReactNode> = {
  arch: <ApartmentOutlined />,
  ui: <LayoutOutlined />,
  feature: <AppstoreAddOutlined />,
  rule: <SlidersOutlined />,
  patch: <ToolOutlined />,
  bugfix: <BugOutlined />,
}

const BUMP_LABEL = { major: '主版本 +1，次版本與修訂號歸零', minor: '次版本 +1，修訂號歸零', patch: '修訂號 +1' } as const

const cardStyle: CSSProperties = {
  border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
  padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-1)',
}

function cardTitle(icon: ReactNode, bg: string, title: string, extra?: string) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
      <div style={{ width: 28, height: 28, borderRadius: 6, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {icon}
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{title}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border-2)', marginLeft: 8 }} />
      {extra && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{extra}</span>}
    </div>
  )
}

export default function PrdNewVersion() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const productKey = params.get('product') ?? ''
  const sourceBase = params.get('base') ?? ''
  const sourceNo = params.get('revision')
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('doc-prd-library:edit')
  const book = usePrdBook()
  useEffect(() => { void hydratePrdBook() }, [])
  const product = useMemo(() => book.products.find(p => p.key === productKey), [productKey, book.products])
  const rows = useMemo(() => book.versions[productKey] ?? loadVersions(productKey), [productKey, book.versions])
  const latest = rows[0]
  const defaultBase = rows.find(r => r.status === 'published') ?? latest
  /** 首版：无基线可继承，不展示基线选择 */
  const isFirst = rows.length === 0

  const [kind, setKind] = useState<PrdChangeKind>('feature')
  const [override, setOverride] = useState('')
  const [baseId, setBaseId] = useState<string>(sourceBase || defaultBase?.id || '')
  const [baseRevisionNo, setBaseRevisionNo] = useState<number | undefined>(sourceNo === null ? undefined : Number(sourceNo))
  const [sourceLoading, setSourceLoading] = useState(sourceNo !== null)
  const [sourceError, setSourceError] = useState(false)
  const [title, setTitle] = useState(defaultBase?.title ?? '')
  const [summary, setSummary] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (sourceNo === null) return
    const no = Number(sourceNo)
    if (!sourceBase || !Number.isSafeInteger(no) || no < 0) { setSourceError(true); setSourceLoading(false); return }
    const controller = new AbortController()
    setSourceLoading(true); setSourceError(false)
    void fetchRevision(sourceBase, no, controller.signal).then(value => {
      if (controller.signal.aborted) return
      setBaseId(sourceBase); setBaseRevisionNo(no); setTitle(value.snapshot.title)
      setSummary(value.snapshot.summary || t('prdRevision.sourceSummary', { no }))
    }).catch(() => { if (!controller.signal.aborted) setSourceError(true) })
      .finally(() => { if (!controller.signal.aborted) setSourceLoading(false) })
    return () => controller.abort()
  }, [sourceBase, sourceNo, t])

  const suggested = suggestNextVersion(latest?.version ?? 'V0.0.0', kind)
  const effective = override.trim() || suggested
  const overrideValid = override.trim() === '' || parseVersion(override) != null
  const back = () => navigate(`/doc-prd-library/versions?product=${productKey}`)

  if (!product) {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message="產品線不存在"
          action={<Button size="small" onClick={() => navigate('/doc-prd-library')}>返回書架</Button>} />
      </div>
    )
  }
  if (!canEdit) {
    return (
      <div className="content-area">
        <Alert type="warning" showIcon message="無編輯權限" description="需求文檔的新建版本僅對具有編輯權限的成員開放。"
          action={<Button size="small" onClick={back}>返回版本列表</Button>} />
      </div>
    )
  }

  const handleCreate = async () => {
    if (saving || sourceLoading || sourceError) return
    if (!title.trim()) { message.warning('請填寫文檔標題'); return }
    if (!summary.trim()) { message.warning('請填寫變更摘要，供版本追溯'); return }
    if (!isFirst && !baseId) { message.warning('請選擇基線版本'); return }
    const parsed = parseVersion(effective)
    if (!parsed) { message.warning('版本號格式應為 V主版本.次版本.修訂號，如 V2.2.0'); return }
    if (latest && compareVersions(effective, latest.version) <= 0) {
      message.warning(`新版本號必須大於當前最新 ${latest.version}`)
      return
    }
    setSaving(true)
    try {
      const created = await createVersion({
        productKey, version: `V${parsed.join('.')}`, title: title.trim(),
        summary: summary.trim(), changeKind: kind,
        baseId: isFirst ? undefined : baseId, baseRevisionNo,
        // 首版正文由前端带上（版式真源在前端）；有基线时服务端直接继承快照，不传 sections
        sections: isFirst ? starterSections(title.trim()) : undefined,
      })
      if (!created) { message.error('創建失敗，請稍後重試'); return }
      await hydratePrdBook(true)
      message.success(`草稿 ${created.version} 已創建，可在版本列表發布`)
      navigate(`/doc-prd-library/versions?product=${productKey}`)
    } catch (error) {
      message.error(error instanceof Error ? error.message : '創建失敗')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="content-area">
      {/* 页面头部：橙色渐变动画条 + 返回 + 蓝色标题 */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
        borderRadius: 12, boxShadow: 'var(--shadow-1)', overflow: 'hidden',
      }}>
        <div style={{
          height: 3,
          background: 'linear-gradient(90deg, var(--brand), var(--brand-hover), var(--warning), var(--brand-hover), var(--brand))',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', gap: 16 }}>
          <Button type="primary" icon={<ArrowLeftOutlined />} onClick={back}
            style={{
              backgroundColor: 'var(--brand)', borderColor: 'var(--brand)', borderRadius: 8,
              height: 36, padding: '0 16px', boxShadow: 'var(--shadow-brand)',
            }}>
            返回
          </Button>
          <div style={{ width: 1, height: 20, background: 'var(--border-2)' }} />
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-brand)' }}>
            新建文檔版本 · {product.name}
          </h2>
          <Tag color="blue">{latest?.version ?? 'V0.0.0'} → {effective}</Tag>
        </div>
      </div>

      {sourceError && <Alert showIcon type="error" message={t('prdRevision.loadFailed')} />}
      {baseRevisionNo !== undefined && <Alert showIcon type="info" message={t('prdRevision.sourceHint', { no: baseRevisionNo })} style={{ marginBottom: 16 }} />}
      <Form layout="vertical" disabled={saving || sourceLoading || sourceError}>
        {/* 变更类型 */}
        <div style={cardStyle}>
          {cardTitle(<SlidersOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, 'var(--warning-soft)', '本次變更類型', '系統據此自動建議下一版本號')}
          <div className="prdr-kind-grid">
            {CHANGE_KIND_ORDER.map(k => (
              <button
                key={k} type="button"
                className={`prdr-kind${kind === k ? ' is-active' : ''}`}
                onClick={() => setKind(k)}
              >
                <span className="prdr-kind-name">{KIND_ICONS[k]} {CHANGE_KIND_META[k].label}</span>
                <div className="prdr-kind-desc">{CHANGE_KIND_META[k].desc}</div>
                <div className="prdr-kind-bump">{BUMP_LABEL[CHANGE_KIND_META[k].bump]}</div>
              </button>
            ))}
          </div>
        </div>

        {/* 版本号 */}
        <div style={cardStyle}>
          {cardTitle(<NumberOutlined style={{ fontSize: 14, color: 'var(--info)' }} />, 'var(--info-soft)', '版本號', '三段式語義化版本：主版本.次版本.修訂號')}
          <div className="prdr-version-flow">
            <span className="prdr-version-current">{latest?.version ?? 'V0.0.0'}</span>
            <ArrowRightOutlined className="prdr-version-arrow" />
            <span className="prdr-version-next">{suggested}</span>
            <Tag color="orange">按「{CHANGE_KIND_META[kind].label}」建議</Tag>
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>作者可覆蓋：</span>
            <Input
              style={{ width: 160 }} placeholder={suggested} value={override}
              onChange={e => setOverride(e.target.value)} status={overrideValid ? undefined : 'error'}
              allowClear
            />
            {override.trim() !== '' && overrideValid && (
              <Tag color="blue">實際創建 {effective}</Tag>
            )}
          </div>
          {!overrideValid && (
            <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 6 }}>格式應為 V數字.數字.數字，如 V2.2.0</div>
          )}
          <div className="prdr-version-rule">
            <b>主版本</b>：產品整體架構重構、核心業務邏輯大改、新增獨立子模組時 +1，次版本與修訂號歸零；
            <b>次版本</b>：新增功能模組、新增頁面、界面大改、業務規則調整時 +1，修訂號歸零；
            <b>修訂號</b>：小功能修補、文案修改、交互微調、Bug 修復時 +1。新增文檔按改動範圍進次版本或修訂號。
          </div>
        </div>

        {/* 文档信息 */}
        <div style={cardStyle}>
          {cardTitle(<FileTextOutlined style={{ fontSize: 14, color: 'var(--brand)' }} />, 'var(--brand-soft)', '文檔信息')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0 24px' }}>
            <Form.Item label="文檔標題" required>
              <Input value={title} onChange={e => setTitle(e.target.value)} maxLength={120}
                placeholder="如：無敵星星廣告產品需求文檔" />
            </Form.Item>
            {isFirst ? (
              <Form.Item label="基線版本" extra="首版無基線可繼承，系統將生成初始章節骨架（產品概述／需求背景／驗收標準）。">
                <Input disabled value="首版 · 無基線" />
              </Form.Item>
            ) : (
              <Form.Item label="基線版本" required extra="新草稿繼承該版本的全部章節正文">
                <Select
                  value={baseId || undefined} onChange={v => {
                    setBaseId(v)
                    setBaseRevisionNo(undefined)
                    const base = rows.find(r => r.id === v)
                    if (base) setTitle(base.title)
                  }}
                  options={rows.map(r => ({ value: r.id, label: `${r.version} · ${r.status === 'published' ? '生效中' : r.status === 'draft' ? '草稿' : '已歸檔'}` }))}
                />
              </Form.Item>
            )}
          </div>
          <Form.Item label="變更摘要" required style={{ marginBottom: 0 }}
            extra={t('prdRevision.newVersionSummaryHint')}>
            <Input.TextArea
              value={summary} onChange={e => setSummary(e.target.value)} rows={2} maxLength={300} showCount
              placeholder="如：搜索態團購卡二選一；收藏入口收攏至商品詳情頁"
            />
          </Form.Item>
        </div>
      </Form>

      <div className="form-footer">
        <Button onClick={back}>取消</Button>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleCreate}>
          創建草稿 {effective}
        </Button>
      </div>
    </div>
  )
}