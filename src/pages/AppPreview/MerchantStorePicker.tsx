/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Spin, message } from 'antd'
import { LeftOutlined, CheckOutlined, SearchOutlined, ShopFilled, ApartmentOutlined, InboxOutlined } from '@ant-design/icons'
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

export function saveCurrentStore(store: StoreItem): void {
  sessionStorage.setItem(CURRENT_STORE_KEY, JSON.stringify(store))
}

export function clearCurrentStore(): void {
  sessionStorage.removeItem(CURRENT_STORE_KEY)
}

/** 门店开通业务：store.bizChannel 存的是频道码值（逗号多值）：1=美食外賣 2=超市百貨 3=團購到店；tone 决定标签圆点配色 */
const BIZ_CHANNELS: Record<string, { labelKey: string; tone: 'delivery' | 'market' | 'groupbuy' }> = {
  '1': { labelKey: 'merchantApp.storePickerBizDelivery', tone: 'delivery' },
  '2': { labelKey: 'merchantApp.storePickerBizMarket', tone: 'market' },
  '3': { labelKey: 'merchantApp.storePickerBizGroupbuy', tone: 'groupbuy' },
}

/**
 * 门店品牌标签：mFood 橙、閃蜂黄、其余码值一律归「其它」，复用「外卖管理」「门店基础信息」
 * 共用的 ap-dmanage-tag 平面色胶囊（2026-12-22 用户定版）：本屏不再用后台 BrandTag 的
 * 渐变 + 投影标签，改为纯色平面胶囊，弱化视觉层级、不抢门店名。
 */
function brandTags(brand?: string): { label: string; tone: string }[] {
  // 品牌可多值：拆开后逐个比对，不能拿整串去比对（否则 "flashBee,mFood" 会被当成一个品牌）
  const codes = (brand ?? '').split(',').map(v => v.trim()).filter(Boolean)
  const tags: { label: string; tone: string }[] = []
  if (codes.includes('mFood')) tags.push({ label: 'mFood', tone: 'mfood' })
  if (codes.includes('flashBee')) tags.push({ label: '閃蜂', tone: 'flashbee' })
  // 既有品牌之外的码值不原样吐出，统一显示「其它」
  if (codes.some(c => c !== 'mFood' && c !== 'flashBee')) tags.push({ label: '其它', tone: 'other' })
  return tags
}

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
  const { t } = useTranslation()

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
      .catch(() => { if (!cancelled) message.error(t('merchantApp.storePickerLoadFailed')) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [groupId, t])

  /** 商家端按门店名称搜索，不展示或提供内部编号搜索入口。 */
  const visible = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return stores
    return stores.filter(s => (s.storeName ?? '').toLowerCase().includes(kw))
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
        <button type="button" className="ap-store-picker-back" onClick={onBack} aria-label={t('common.back')}>
          <LeftOutlined />
        </button>
        <div className="ap-store-picker-title">{t('merchantApp.storePickerTitle')}</div>
        <span className="ap-store-picker-spacer" />
      </div>

      <div className="ap-store-picker-body">
        <div className="ap-picker-search">
          <SearchOutlined className="ap-picker-search-icon" />
          <input
            ref={inputRef}
            className="ap-picker-search-input"
            placeholder={t('merchantApp.storePickerSearchPlaceholder')}
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
          />
          {/* 列表随输入即时过滤；按钮只负责收起软键盘，避免键盘挡住下面的门店列表 */}
          <button type="button" className="ap-picker-search-btn" onClick={() => inputRef.current?.blur()}>{t('merchantApp.storePickerSearch')}</button>
        </div>

        <Spin spinning={loading}>
          {resolvedGroupName && (
            <div className="ap-store-picker-group">
              <span className="ap-store-picker-group-icon" aria-hidden="true"><ApartmentOutlined /></span>
              <span className="ap-store-picker-group-name">{resolvedGroupName}</span>
              {!loading && <span className="ap-store-picker-group-count">{t('merchantApp.storePickerCount', { count: visible.length })}</span>}
            </div>
          )}
          <div className="ap-store-list" role="radiogroup" aria-label={t('merchantApp.storePickerListAria')}>
            {visible.map(store => {
              const biz = (store.bizChannel ?? '').split(',').map(v => BIZ_CHANNELS[v.trim()]).filter(Boolean)
              const tags = brandTags(store.brand)
              const active = selectedId === store.id
              return (
                <button
                  key={store.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`ap-store-card${active ? ' is-active' : ''}`}
                  onClick={() => setSelectedId(store.id)}
                >
                  {/* 上层：门店身份（名称 + 品牌）；下层：经营信息，内嵌浅底条拉开层次 */}
                  <span className="ap-store-card-top">
                    <span className="ap-store-card-avatar" aria-hidden="true"><ShopFilled /></span>
                    <span className="ap-store-card-head">
                      <span className="ap-store-card-title">
                        <span className="ap-store-card-name">{store.storeName}</span>
                        {tags.map(tag => (
                          <span key={tag.label} className={`ap-dmanage-tag ap-dmanage-tag--${tag.tone}`}>{tag.label}</span>
                        ))}
                      </span>
                    </span>
                    <span className="ap-store-card-radio" aria-hidden="true">{active && <CheckOutlined />}</span>
                  </span>
                  <span className="ap-store-card-biz">
                    <span className="ap-store-card-label">{t('merchantApp.storePickerBizLabel')}</span>
                    <span className="ap-store-card-chips">
                      {biz.length ? biz.map(item => (
                        <span key={item.tone} className={`ap-store-biz-chip ap-store-biz-chip--${item.tone}`}>{t(item.labelKey)}</span>
                      )) : <span className="ap-store-card-none">{t('merchantApp.storePickerBizNone')}</span>}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          {!loading && visible.length === 0 && (
            <div className="ap-store-picker-empty">
              <InboxOutlined className="ap-store-picker-empty-icon" />
              <span>{keyword.trim() ? t('merchantApp.storePickerEmptyFiltered') : t('merchantApp.storePickerEmptyNone')}</span>
            </div>
          )}
        </Spin>
      </div>

      <div className="ap-store-picker-foot">
        <button type="button" className="ap-store-picker-confirm" disabled={selectedId == null} onClick={confirm}>
          {t('common.confirm')}
        </button>
      </div>
    </div>
  )
}
