/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Spin, message } from 'antd'
import { LeftOutlined, CheckCircleFilled, SearchOutlined } from '@ant-design/icons'
import { fetchStores, type StoreItem } from '@/api/store'
import { getSessionType, readMerchantProfile } from '@/api/merchantAuth'

/** 本次会话选中的门店（仅本次会话有效：每次登录成功都要重新选一次） */
const CURRENT_STORE_KEY = 'mftb_app_current_store'

export function readCurrentStore(): StoreItem | null {
  const raw = sessionStorage.getItem(CURRENT_STORE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as StoreItem
  } catch {
    return null
  }
}

export function clearCurrentStore(): void {
  sessionStorage.removeItem(CURRENT_STORE_KEY)
}

/** 门店开通业务：store.bizChannel 存的是频道码值（逗号多值）：1=美食外賣 2=超市百貨 3=團購到店 */
const BIZ_LABELS: Record<string, string> = { '1': '外賣', '2': '超市', '3': '團購' }
/** 门店所属品牌：store.brand 存的是品牌码值，同样逗号多值（闪蜂 / mFood / 两者都有） */
const BRAND_LABELS: Record<string, string> = { flashBee: '閃蜂', mFood: 'MFOOD' }

/**
 * 登录后的门店选择屏。
 *
 * 口径（2026-12-16 用户定版）：
 * - 商家员工：只看账号绑定的门店（登录返回的 storeIds ∩ 门店主数据）；账号本就挂在某个集团下，
 *   所以不需要先选集团；
 * - 集团员工：按数据权限授权决定可选门店（第二阶段改由统一登录端点直接返回可访问门店，
 *   前端不再自行过滤）；这类会话必须先选集团，本屏只列所选集团内的门店；
 * - 选中结果只存 sessionStorage，刷新保留、重新登录必须重选。
 */
export default function MerchantStorePicker({ onConfirm, onBack, groupId, groupName }: {
  onConfirm: (store: StoreItem) => void
  onBack: () => void
  /** 集团员工先选完集团再进来：只列该集团内的门店；商家员工不传 */
  groupId?: number
  /** 已选集团名（集团员工场景直接显示，不必从门店列表反推） */
  groupName?: string
}) {
  const [stores, setStores] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [keyword, setKeyword] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchStores({ page: 1, size: 200, groupId })
      .then(res => {
        if (cancelled) return
        const list = res.records ?? []
        const profile = readMerchantProfile()
        const isMerchant = getSessionType() === 'merchant'
        const scoped = isMerchant && profile?.storeIds?.length
          ? list.filter(s => profile.storeIds.includes(s.id))
          : list
        setStores(scoped)
      })
      .catch(() => { if (!cancelled) message.error('門店資料載入失敗，請稍後重試') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [groupId])

  /** 搜索：门店名或门店编号都可命中（员工常只记得编号） */
  const visible = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return stores
    return stores.filter(s =>
      (s.storeName ?? '').toLowerCase().includes(kw) || (s.storeCode ?? '').toLowerCase().includes(kw))
  }, [stores, keyword])

  const resolvedGroupName = useMemo(() => groupName || stores[0]?.groupName || '', [groupName, stores])

  const confirm = () => {
    // 必须在过滤后的列表里找：选中项被搜索条件筛掉时不能在列表外凭空选中
    const store = visible.find(s => s.id === selectedId)
    if (!store) return
    sessionStorage.setItem(CURRENT_STORE_KEY, JSON.stringify(store))
    onConfirm(store)
  }

  return (
    <div className="ap-screen ap-store-picker">
      <div className="ap-store-picker-head">
        <button type="button" className="ap-store-picker-back" onClick={onBack} aria-label="返回">
          <LeftOutlined />
        </button>
        <div className="ap-store-picker-title">請選擇需要管理的門店</div>
        <span className="ap-store-picker-spacer" />
      </div>

      <div className="ap-store-picker-body">
        <div className="ap-picker-search">
          <SearchOutlined className="ap-picker-search-icon" />
          <input
            ref={inputRef}
            className="ap-picker-search-input"
            placeholder="搜索門店名稱"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
          />
          {/* 列表随输入即时过滤；按钮只负责收起软键盘，避免键盘挡住下面的门店列表 */}
          <button type="button" className="ap-picker-search-btn" onClick={() => inputRef.current?.blur()}>搜索</button>
        </div>

        <Spin spinning={loading}>
          {resolvedGroupName && <div className="ap-store-picker-group">集團名稱：{resolvedGroupName}</div>}
          {visible.map(store => {
            const biz = (store.bizChannel ?? '').split(',').map(v => BIZ_LABELS[v.trim()]).filter(Boolean)
            // 品牌可多值：拆开后逐个出标签，不能拿整串去查表（否则 "flashBee,mFood" 查不到会把码值原样吐到界面上）
            const brands = (store.brand ?? '').split(',').map(v => v.trim()).filter(Boolean)
            const active = selectedId === store.id
            return (
              <button
                key={store.id}
                type="button"
                className={`ap-store-card${active ? ' is-active' : ''}`}
                onClick={() => setSelectedId(store.id)}
              >
                <span className="ap-store-card-radio">{active && <CheckCircleFilled />}</span>
                <span className="ap-store-card-main">
                  <span className="ap-store-card-row">
                    <span className="ap-store-card-name">{store.storeName}</span>
                    {brands.map(b => (
                      <span key={b} className="ap-store-tag ap-store-tag--brand">{BRAND_LABELS[b] ?? b}</span>
                    ))}
                  </span>
                  <span className="ap-store-card-row ap-store-card-row--sub">
                    <span className="ap-store-card-label">開通業務：</span>
                    <span className="ap-store-card-biz">{biz.length ? biz.join(' ') : '—'}</span>
                  </span>
                </span>
              </button>
            )
          })}
          {!loading && visible.length === 0 && (
            <div className="ap-store-picker-empty">
              {keyword.trim() ? '沒有符合條件的門店' : '暫無可管理的門店，請聯繫集團管理員授權'}
            </div>
          )}
        </Spin>
      </div>

      <div className="ap-store-picker-foot">
        <button type="button" className="ap-store-picker-confirm" disabled={selectedId == null} onClick={confirm}>
          確定
        </button>
      </div>
    </div>
  )
}
