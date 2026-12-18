/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { type ReactNode } from 'react'
import { message } from 'antd'
import {
  ShopOutlined,
  BookOutlined,
  SettingOutlined,
  FireOutlined,
  ShoppingOutlined,
  CommentOutlined,
  PieChartOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { readCurrentStore } from './MerchantStorePicker'

/**
 * 商家端 APP · 外卖管理屏。
 *
 * 顶部门店卡片展示当前门店与营业状态，BANNER 本轮为占位（图上即「BANNER佔位佔位」），
 * 下方两组入口（經營工具 / 門店管理）点击先给「功能建設中」提示。
 */

interface ManageItem {
  key: string
  label: string
  tone: string
  icon: ReactNode
  badge?: string
}

/** 經營工具组；entry 为 true 的项由入口跳到推广中心而不是给「功能建設中」提示 */
const TOOL_ITEMS: (ManageItem & { entry?: boolean })[] = [
  { key: 'merchant', label: '到家商戶通', tone: 'orange', icon: <ShopOutlined />, entry: true },
  { key: 'activity', label: '到家平台活動', tone: 'sky', icon: <BookOutlined />, badge: '新活動' },
  { key: 'marketing', label: '到家商家營銷工具', tone: 'purple', icon: <SettingOutlined /> },
  { key: 'precise', label: '精準營銷', tone: 'red', icon: <FireOutlined /> },
]

/** 門店管理组 */
const STORE_ITEMS: ManageItem[] = [
  { key: 'goods', label: '商品管理', tone: 'orange', icon: <ShoppingOutlined /> },
  { key: 'review', label: '外賣評價', tone: 'purple', icon: <CommentOutlined /> },
  { key: 'analysis', label: '經營分析', tone: 'red', icon: <PieChartOutlined /> },
]

/** 门店品牌标签：mFood 橙、閃蜂黄、其余码值一律归「其它」 */
function brandTags(brand?: string): { label: string; tone: string }[] {
  const codes = (brand ?? '').split(',').map(v => v.trim()).filter(Boolean)
  const tags: { label: string; tone: string }[] = []
  if (codes.includes('mFood')) tags.push({ label: 'mFood', tone: 'mfood' })
  if (codes.includes('flashBee')) tags.push({ label: '閃蜂', tone: 'flashbee' })
  // 既有品牌之外的码值不原样吐出，统一显示「其它」
  if (codes.some(c => c !== 'mFood' && c !== 'flashBee')) tags.push({ label: '其它', tone: 'other' })
  return tags
}

function ManageList({ items, onEntry, onOpenMarketing, onOpenActivities }: {
  items: (ManageItem & { entry?: boolean })[]
  /** entry 项的跳转回调（进入推广中心）；未提供时退回「功能建設中」提示 */
  onEntry?: () => void
  onOpenMarketing?: () => void
  onOpenActivities?: () => void
}) {
  return (
    <div className="ap-dmanage-list">
      {items.map(item => (
        <button
          key={item.key}
          type="button"
          className="ap-dmanage-item"
          onClick={() => {
            if (item.entry && onEntry) { onEntry(); return }
            if (item.key === 'marketing' && onOpenMarketing) { onOpenMarketing(); return }
            if (item.key === 'activity' && onOpenActivities) { onOpenActivities(); return }
            message.info(`${item.label}：功能建設中`)
          }}
        >
          <span className={`ap-dmanage-item-icon ap-tone-fg-${item.tone}`}>{item.icon}</span>
          <span className="ap-dmanage-item-label">{item.label}</span>
          {item.badge && <span className="ap-dmanage-item-badge">{item.badge}</span>}
          <RightOutlined className="ap-dmanage-item-arrow" />
        </button>
      ))}
    </div>
  )
}

export default function DeliveryManage({ onOpenAds, onOpenMarketing, onOpenActivities }: {
  /** 进入推广中心（外賣口径）：由壳根写入频道并压栈，本屏不关心导航结构 */
  onOpenAds?: () => void
  onOpenMarketing?: () => void
  onOpenActivities?: () => void
}) {
  const store = readCurrentStore()
  const tags = brandTags(store?.brand)

  return (
    <div className="ap-screen ap-dmanage">
      <div className="ap-body ap-dmanage-body">
        {/* 当前门店 + 营业状态 */}
        <div className="ap-dmanage-store">
          <div className="ap-dmanage-store-row">
            <span className="ap-dmanage-store-name">{store?.storeName || '尚未選擇門店'}</span>
            <button
              type="button"
              className="ap-dmanage-status"
              onClick={() => message.info('營業狀態切換：功能建設中')}
            >
              <i className="ap-dmanage-status-dot" />
              營業中
              <RightOutlined className="ap-dmanage-status-arrow" />
            </button>
          </div>
          {tags.length > 0 && (
            <div className="ap-dmanage-store-tags">
              {tags.map(tag => (
                <span key={tag.label} className={`ap-dmanage-tag ap-dmanage-tag--${tag.tone}`}>{tag.label}</span>
              ))}
            </div>
          )}
        </div>

        {/* 运营位：图上即为占位内容，后续替换真实 BANNER */}
        <div className="ap-dmanage-banner">
          <div className="ap-dmanage-banner-text">
            <div className="ap-dmanage-banner-title">BANNER佔位佔位</div>
            <div className="ap-dmanage-banner-sub">副標題副標題副標題</div>
            <button
              type="button"
              className="ap-dmanage-banner-btn"
              onClick={() => message.info('BANNER 跳轉：功能建設中')}
            >
              button <RightOutlined />
            </button>
          </div>
          <div className="ap-dmanage-banner-art" aria-hidden="true">🎁</div>
        </div>

        <div className="ap-dmanage-section">經營工具</div>
        <ManageList items={TOOL_ITEMS} onEntry={onOpenAds} onOpenMarketing={onOpenMarketing} onOpenActivities={onOpenActivities} />

        <div className="ap-dmanage-section">門店管理</div>
        <ManageList items={STORE_ITEMS} />
      </div>
    </div>
  )
}
