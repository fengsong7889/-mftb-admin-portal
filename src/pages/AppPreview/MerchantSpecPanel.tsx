/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端界面交付 · 说明页面板
 *
 * 参考用户端右侧 `ap-spec-panel` 的思路，但商户通界面按「七维度」组织更利于设计核对：
 * 页面名称 / 所属入口·路径 / 触发条件 / 正常状态 / 缺省（未开通·无权限·无广告·空数据） /
 * 提示弹窗·错误 / 关键交互·文案。点某条即驱动左侧手机切到该界面；双击文字可原地改说明，
 * 按分组写回 localStorage（同 groupBuySpec 范式）。
 */
import { useEffect, useState } from 'react'
import {
  MERCHANT_DOC_GROUPS,
  STATE_LABEL,
  loadDocs,
  resetDocs,
  saveDocs,
  stateBadgeTone,
  type MerchantDeliveryGroup,
  type MerchantScreenDoc,
} from './merchantSpec'

/** 单个可原地编辑的说明字段（双击切换为 textarea，失焦提交） */
function DocField({
  label,
  field,
  doc,
  editable,
  onChange,
  tone,
}: {
  label: string
  field: keyof MerchantScreenDoc
  doc: MerchantScreenDoc
  editable?: boolean
  onChange?: (field: keyof MerchantScreenDoc, value: string) => void
  tone?: 'ok' | 'warn' | 'danger' | 'muted'
}) {
  const [editing, setEditing] = useState(false)
  const value = (doc[field] as string | undefined) ?? ''
  const blank = !value || value === '—'
  return (
    <div className="ap-doc-field">
      <span className={`ap-doc-field-label${tone ? ` is-${tone}` : ''}`}>{label}</span>
      {editable && editing ? (
        <textarea
          autoFocus
          rows={3}
          defaultValue={value}
          className="ap-doc-field-input"
          onBlur={(e) => { onChange?.(field, e.target.value); setEditing(false) }}
          onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false) }}
        />
      ) : (
        <span
          className={`ap-doc-field-text${blank ? ' is-blank' : ''}`}
          onDoubleClick={editable ? () => setEditing(true) : undefined}
          title={editable ? '雙擊可編輯' : undefined}
        >
          {blank ? '—' : value}
        </span>
      )}
    </div>
  )
}

/** 一张界面的完整说明卡（画廊大图 / 说明页共用） */
export function MerchantDocCard({
  doc,
  editable,
  onChange,
  selected,
  onSelect,
}: {
  doc: MerchantScreenDoc
  editable?: boolean
  onChange?: (field: keyof MerchantScreenDoc, value: string) => void
  selected?: boolean
  onSelect?: () => void
}) {
  return (
    <article className={`ap-doc-card${selected ? ' is-selected' : ''}`} onClick={onSelect}>
      <header className="ap-doc-card-head">
        <span className={`ap-cap-badge ap-cap-badge--${stateBadgeTone(doc.preview.state)}`}>
          {STATE_LABEL[doc.preview.state ?? 'normal']}
        </span>
        <span className={`ap-cap-portal ap-cap-portal--${doc.preview.channel === 2 ? 'groupbuy' : 'delivery'}`}>
          {doc.preview.channel === 2 ? '到店' : '到家'}
        </span>
        <h4 className="ap-doc-card-title">{doc.name}</h4>
      </header>
      <DocField label="路徑" field="path" doc={doc} editable={editable} onChange={onChange} />
      <DocField label="觸發" field="trigger" doc={doc} editable={editable} onChange={onChange} />
      <DocField label="正常" field="normal" doc={doc} editable={editable} onChange={onChange} tone="ok" />
      <DocField label="缺省" field="empty" doc={doc} editable={editable} onChange={onChange} tone="warn" />
      <DocField label="彈窗·錯誤" field="dialog" doc={doc} editable={editable} onChange={onChange} tone="danger" />
      <DocField label="設計關注" field="designNotes" doc={doc} editable={editable} onChange={onChange} tone="muted" />
      {doc.changed && (
        <p className="ap-doc-changed">本次調整（{doc.changed.date}）：{doc.changed.text}</p>
      )}
    </article>
  )
}

export default function MerchantSpecPanel({
  activeKey,
  onSelect,
}: {
  activeKey: string | null
  onSelect: (doc: MerchantScreenDoc) => void
}) {
  const [group, setGroup] = useState<MerchantDeliveryGroup>('首页')
  const [docs, setDocs] = useState<MerchantScreenDoc[]>(() => loadDocs('首页'))

  useEffect(() => { setDocs(loadDocs(group)) }, [group])

  function handleEdit(key: string, field: keyof MerchantScreenDoc, value: string) {
    const next = docs.map((doc) => (doc.key === key ? { ...doc, [field]: value } : doc))
    setDocs(next)
    saveDocs(group, next)
  }

  function handleReset() {
    resetDocs(group)
    setDocs(loadDocs(group))
  }

  return (
    <div className="ap-spec-panel ap-doc-panel">
      <div className="ap-spec-tabs">
        <div className="ap-gallery-tabs" role="tablist" aria-label="交付分組">
          {MERCHANT_DOC_GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              className={`ap-gallery-tab${group === g ? ' is-on' : ''}`}
              onClick={() => setGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="ap-doc-panel-tools">
          <span className="ap-doc-panel-hint">雙擊說明文字可原地編輯</span>
          <button type="button" className="ap-gallery-reset" onClick={handleReset}>恢復默認</button>
        </div>
      </div>
      <h3>{group} · 界面用途與交互說明</h3>
      {docs.length === 0 ? (
        <p className="ap-doc-panel-empty">「{group}」分組將在第二階段補充界面交付清单。</p>
      ) : (
        <div className="ap-doc-list">
          {docs.map((doc) => (
            <MerchantDocCard
              key={doc.key}
              doc={doc}
              editable
              selected={activeKey === doc.key}
              onSelect={() => onSelect(doc)}
              onChange={(field, value) => handleEdit(doc.key, field, value)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
