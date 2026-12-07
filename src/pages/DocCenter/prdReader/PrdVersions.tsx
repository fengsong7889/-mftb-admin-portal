/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 二级版本迭代列表（效果图形态）。
 * 返回链接 → 产品头部（眉题/书名/新建版本）→ 四格概览统计 → 版本记录（状态页签 + 修改人 + 搜索）
 * → 时间线降序卡片（最新在上）。发布 / 归档 / 恢复 / 删除均二次确认；同一产品线仅一个生效版本。
 * 删除保护闭环：已发布版本须先归档才能删除；产品线须清空全部版本后方可下架。
 */
import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Empty, Input, Modal, Select, Tag, message } from 'antd'
import { ArrowLeftOutlined, ArrowRightOutlined, EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import dayjs from 'dayjs'
import { useAuth } from '@/contexts/AuthContext'
import { useTranslation } from 'react-i18next'
import { newPrdOperationId } from './revisionApi'
import {
  compareVersions, loadVersions,
  CHANGE_KIND_META, VERSION_STATUS_META,
  type PrdDocVersion, type PrdVersionStatus,
} from './data'
import { deleteVersion, setVersionStatus } from './api'
import { hydratePrdBook, usePrdBook } from './book'
import { PrdCover } from './PrdFigure'
import './prdReader.css'

type StatusFilter = 'all' | PrdVersionStatus
type SortKey = 'updated' | 'version'

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'published', label: '已發布' },
  { key: 'draft', label: '草稿' },
  { key: 'archived', label: '已歸檔' },
]

/** 最近更新相对时间：今天 / 昨天 / N 天前 / 超一周回落日期 */
function relativeDate(raw?: string): string {
  if (!raw) return '—'
  const d = dayjs(raw)
  const days = dayjs().startOf('day').diff(d.startOf('day'), 'day')
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days <= 7) return `${days} 天前`
  return d.format('M月D日')
}

export default function PrdVersions() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const productKey = new URLSearchParams(search).get('product') ?? ''
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('doc-prd-library:edit')
  const { t } = useTranslation()

  const book = usePrdBook()
  useEffect(() => { void hydratePrdBook() }, [])
  const product = useMemo(() => book.products.find(p => p.key === productKey), [productKey, book.products])
  const rows = useMemo(() => book.versions[productKey] ?? loadVersions(productKey), [productKey, book.versions])
  const [status, setStatus] = useState<StatusFilter>('all')
  const [author, setAuthor] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')
  const [sort, setSort] = useState<SortKey>('updated')

  const authors = useMemo(() => [...new Set(rows.map(r => r.author))], [rows])
  const published = rows.find(r => r.status === 'published')
  const counts = useMemo(() => ({
    all: rows.length,
    published: rows.filter(r => r.status === 'published').length,
    draft: rows.filter(r => r.status === 'draft').length,
    archived: rows.filter(r => r.status === 'archived').length,
  }), [rows])

  const filtered = useMemo(() => {
    const k = keyword.trim().toLowerCase()
    const list = rows.filter(r =>
      (status === 'all' || r.status === status)
      && (!author || r.author === author)
      && (!k || r.version.toLowerCase().includes(k) || r.title.toLowerCase().includes(k) || r.summary.toLowerCase().includes(k)),
    )
    return [...list].sort((a, b) => sort === 'version'
      ? compareVersions(b.version, a.version)
      : b.createdAt.localeCompare(a.createdAt))
  }, [rows, status, author, keyword, sort])

  const refresh = () => hydratePrdBook(true)

  /** 接口业务错误（409 不可变、404 已删）要如实告知，不能静默当成成功 */
  const reportError = (err: unknown, fallback: string) => {
    message.error(err instanceof Error && err.message ? err.message : fallback)
  }

  /** 状态流转必须二次确认（§B.8）；发布时旧生效版自动归档 */
  const handleStatus = (row: PrdDocVersion, next: PrdVersionStatus) => {
    if (row.rowVersion === undefined) { message.error(t('prdRevision.loadFailed')); return }
    const expectedRowVersion = row.rowVersion
    const operationId = newPrdOperationId()
    const archivedByPublish = rows.filter(item => item.status === 'published' && item.id !== row.id)
    Modal.confirm({
      title: `確認${next === 'published' ? '發布' : next === 'archived' ? '歸檔' : '恢復'}該版本？`,
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>版本：</span><b>{row.version} · {row.title}</b></div>
          <div className="confirm-info-row"><span>變更摘要：</span><b>{row.summary}</b></div>
          {next === 'published' && <div className="confirm-info-row"><span>{t('prdRevision.willArchive')}:</span><b>{archivedByPublish.map(item => `${item.version} · ${item.title}`).join('、') || t('prdRevision.none')}</b></div>}
          {next === 'published' && <p>{row.status === 'draft' ? t('prdRevision.publishHint') : t('prdRevision.resumeHint')}</p>}
          <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
            {next === 'published'
              ? '發布後該版本成為生效版本，當前生效版本將自動歸檔；歷史版本與批注保留可查。'
              : next === 'archived'
                ? '歸檔後退出默認展示，歷史快照與批注保留，可隨時恢復。'
                : '恢復為發布狀態，當前生效版本將自動歸檔。'}
          </p>
        </div>
      ),
      okText: '確認',
      cancelText: '取消',
      onOk: async () => {
        try {
          await setVersionStatus(row.id, next, expectedRowVersion, operationId)
        } catch (err) {
          reportError(err, '狀態變更失敗')
          throw err
        }
        await refresh()
        message.success(`${row.version} 已${next === 'published' ? '發布' : next === 'archived' ? '歸檔' : '恢復'}`)
      },
    })
  }

  /** 删除版本：仅草稿 / 已归档可删（已发布须先归档）；二次确认 + 级联清理批注与进度 */
  const handleDeleteVersion = (row: PrdDocVersion) => {
    Modal.confirm({
      title: `確認刪除版本 ${row.version}？`,
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>版本：</span><b>{row.version} · {row.title}</b></div>
          <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
            刪除後該版本的批注與閱讀進度將一併移除；清空全部版本後，產品線方可下架刪除。
          </p>
        </div>
      ),
      okText: '刪除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteVersion(row.id)
        } catch (err) {
          reportError(err, '刪除失敗')
          return
        }
        await refresh()
        message.success(`${row.version} 已刪除`)
      },
    })
  }

  if (!product) {
    return (
      <div className="prdr-bleed">
        <div className="prdr-ver">
          <Alert type="error" showIcon message="產品線不存在或已下架"
            action={<Button size="small" onClick={() => navigate('/doc-prd-library')}>返回書架</Button>} />
        </div>
      </div>
    )
  }

  const updated = rows[0]?.createdAt
  const updaters = new Set(rows.map(r => r.author)).size
  return (
    <div className="prdr-bleed">
      <div className="prdr-ver">
        {/* 全局统一页面横幅：橙色渐变动画条 + 返回按钮 + 页面标题（form-page-style） */}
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
            <Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate('/doc-prd-library')}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)', borderRadius: 8,
                height: 36, padding: '0 16px', boxShadow: 'var(--shadow-brand)',
              }}>
              返回
            </Button>
            <div style={{ width: 1, height: 20, background: 'var(--border-2)' }} />
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-brand)' }}>
              {product.name} · 需求文檔版本記錄
            </h2>
            {published && <Tag color="success" style={{ marginInlineEnd: 0 }}>生效 {published.version}</Tag>}
            <div style={{ marginLeft: 'auto' }}>
              {canEdit && (
                <Button type="primary" icon={<PlusOutlined />}
                  onClick={() => navigate(`/doc-prd-library/new-version?product=${product.key}`)}>
                  新建版本
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* 产品信息行 */}
        <div className="prdr-ver-head">
          <span className="prdr-ver-cover"><PrdCover product={product} /></span>
          <div className="prdr-ver-head-info">
            <div className="prdr-eyebrow">PRODUCT REQUIREMENTS</div>
            <div className="prdr-ver-meta">{product.desc} ／ 最近更新於 {updated ?? '—'}</div>
          </div>
        </div>

        {/* 概览统计条：大数字在上、小标签在下，首卡带活跃绿点 */}
        <div className="prdr-stats">
          <div className="prdr-stat">
            <div className="prdr-stat-value"><span className="prdr-stat-dot" />{rows.length}<small>個版本</small></div>
            <div className="prdr-stat-label">版本總數</div>
          </div>
          <div className="prdr-stat">
            <div className="prdr-stat-value">{counts.published}</div>
            <div className="prdr-stat-label">已發布</div>
          </div>
          <div className="prdr-stat">
            <div className="prdr-stat-value">{updaters}</div>
            <div className="prdr-stat-label">更新人數</div>
          </div>
          <div className="prdr-stat">
            <div className="prdr-stat-value">{relativeDate(updated)}</div>
            <div className="prdr-stat-label">最近更新</div>
          </div>
        </div>

        {/* 版本记录区头 */}
        <div className="prdr-ver-section">
          <div className="prdr-ver-section-title">版本記錄<span>追蹤每一次需求演進</span></div>
          <Select
            size="small" variant="borderless" value={sort} onChange={v => setSort(v)}
            className="prdr-ver-sort" style={{ width: 150 }}
            options={[{ value: 'updated', label: '按更新時間排序' }, { value: 'version', label: '按版本號排序' }]}
          />
        </div>

        {/* 筛选：状态页签（带计数）+ 修改人 + 搜索 */}
        <div className="prdr-ver-filters">
          <div className="prdr-status-tabs">
            {STATUS_TABS.map(t => (
              <button
                key={t.key} type="button"
                className={`prdr-status-tab${status === t.key ? ' is-active' : ''}`}
                onClick={() => setStatus(t.key)}
              >
                {t.label} <em>{counts[t.key]}</em>
              </button>
            ))}
          </div>
          <span className="prdr-ver-filter-label">修改人</span>
          <Select
            allowClear placeholder="全部" style={{ width: 120 }} value={author}
            onChange={v => setAuthor(v)} options={authors.map(a => ({ value: a, label: a }))}
          />
          <Input
            allowClear className="prdr-ver-search"
            prefix={<SearchOutlined style={{ color: 'var(--text-3)' }} />}
            placeholder="搜索版本號、標題或摘要" value={keyword} onChange={e => setKeyword(e.target.value)}
          />
        </div>

        {/* 时间线 */}
        {rows.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="該產品線還沒有需求文檔" style={{ padding: '48px 0' }}>
            {canEdit && (
              <Button type="primary" icon={<PlusOutlined />}
                onClick={() => navigate(`/doc-prd-library/new-version?product=${product.key}`)}>
                創建第一個版本
              </Button>
            )}
          </Empty>
        ) : filtered.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有符合篩選條件的版本" style={{ padding: '48px 0' }} />
        ) : (
          <>
            <div className="prdr-timeline">
              {filtered.map((row, i) => (
                <div key={row.id} className={`prdr-ver-item is-${row.status}`} style={{ animationDelay: `${i * 0.05}s` }}>
                  <span className="prdr-ver-dot" />
                  <div
                    className="prdr-ver-card" role="button" tabIndex={0}
                    onClick={() => navigate(`/doc-prd-library/read?id=${row.id}`)}
                    onKeyDown={e => { if (e.key === 'Enter') navigate(`/doc-prd-library/read?id=${row.id}`) }}
                  >
                    <div className="prdr-ver-row1">
                      <span className="prdr-ver-no">{row.version}</span>
                      <span className="prdr-ver-name">{row.title}</span>
                      <span className="prdr-ver-tags" onClick={e => e.stopPropagation()}>
                        <Tag color={VERSION_STATUS_META[row.status].color} style={{ marginInlineEnd: 0 }}>
                          {row.status === 'published' ? '已發布 · 當前版本' : VERSION_STATUS_META[row.status].label}
                        </Tag>
                        <Tag style={{ marginInlineEnd: 0 }}>{CHANGE_KIND_META[row.changeKind].label}</Tag>
                      </span>
                    </div>
                    <div className="prdr-ver-summary">{row.summary}</div>
                    <div className="prdr-ver-foot">
                      <span className="prdr-ver-author">
                        <span className="prdr-avatar">{row.author.slice(0, 1)}</span>
                        {row.author}
                      </span>
                      <span>· {row.status === 'draft' ? '創建於' : '發布於'} {row.publishedAt ?? row.createdAt}</span>
                      <span className="prdr-ver-actions" onClick={e => e.stopPropagation()}>
                        {/* 草稿是「正在写的东西」，直接给编辑入口；否则要先绕阅读页两跳 */}
                        {canEdit && row.status !== 'archived' && (
                          <Button type="link" size="small" icon={<EditOutlined />}
                            onClick={() => navigate(`/doc-prd-library/edit-doc?id=${row.id}`)}>
                            編輯
                          </Button>
                        )}
                        <Button type="link" size="small"
                          onClick={() => navigate(`/doc-prd-library/read?id=${row.id}`)}>
                          閱讀 <ArrowRightOutlined style={{ fontSize: 10 }} />
                        </Button>
                        {canEdit && <Button type="link" size="small"
                          onClick={() => navigate(`/doc-prd-library/read?id=${encodeURIComponent(row.id)}&panel=history`)}>
                          {t('prdRevision.title')}
                        </Button>}
                        {canEdit && row.status === 'draft' && (
                          <Button type="link" size="small" onClick={() => handleStatus(row, 'published')}>發布</Button>
                        )}
                        {canEdit && row.status === 'published' && (
                          <Button type="link" size="small" onClick={() => handleStatus(row, 'archived')}>歸檔</Button>
                        )}
                        {canEdit && row.status === 'archived' && (
                          <Button type="link" size="small" onClick={() => handleStatus(row, 'published')}>恢復</Button>
                        )}
                        {canEdit && row.status !== 'published' && (
                          <Button type="link" size="small" danger onClick={() => handleDeleteVersion(row)}>刪除</Button>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="prdr-ver-foot-note">
              <span>共 {filtered.length} 個版本，按{sort === 'version' ? '版本號' : '更新時間'}降序</span>
              <span>VERSION HISTORY</span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}