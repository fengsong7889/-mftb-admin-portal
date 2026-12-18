/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { type ReactNode } from 'react'
import { message } from 'antd'
import { useTranslation } from 'react-i18next'
import {
  ScanOutlined,
  NumberOutlined,
  PhoneOutlined,
  BarChartOutlined,
  FileTextOutlined,
  AppstoreOutlined,
  CommentOutlined,
  HomeOutlined,
  SettingOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { readCurrentStore } from './MerchantStorePicker'

/**
 * 商家端 APP · 团购核销屏。
 *
 * 三个核销主入口（扫码 / 输码 / 预约单）+ 验证记录、六宫格经营入口、
 * 按品牌分组的核销经营数据。数据本轮为演示值，入口点击先给「功能建設中」提示。
 */

interface EntryItem {
  key: string
  label: string
  /** 图标圆形底色 tone，配色落在 appPreview.css 壳内豁免区 */
  tone: string
  icon: ReactNode
  badge?: number
}

/** 三个核销主入口 */
const VERIFY_ENTRIES: EntryItem[] = [
  { key: 'scan', label: '掃碼驗券', tone: 'amber', icon: <ScanOutlined /> },
  { key: 'code', label: '輸碼驗證', tone: 'blue', icon: <NumberOutlined /> },
  { key: 'booking', label: '預約單管理', tone: 'green', icon: <PhoneOutlined />, badge: 6 },
]

interface GridItem {
  key: string
  label: string
  tone: string
  icon: ReactNode
  /** 为 true 时点击进入推广中心（團購口径），而不是给「功能建設中」提示 */
  entry?: boolean
}

/** 六宫格经营入口 */
const GRID_ITEMS: GridItem[] = [
  { key: 'data', label: '經營數據', tone: 'blue', icon: <BarChartOutlined /> },
  { key: 'recon', label: '團購對賬', tone: 'amber', icon: <FileTextOutlined /> },
  { key: 'promo', label: '團購推廣碼', tone: 'magenta', icon: <AppstoreOutlined /> },
  { key: 'review', label: '評價管理', tone: 'green', icon: <CommentOutlined /> },
  { key: 'decor', label: '門店裝修', tone: 'green', icon: <HomeOutlined /> },
  { key: 'merchant', label: '到店商戶通', tone: 'red', icon: <SettingOutlined />, entry: true },
]

/** 核销经营数据：trend 决定涨跌配色（up 红、down 绿、flat 灰） */
const STAT_CARDS = [
  { key: 'amount', label: '核銷金額', value: '9999', trend: '比昨日 ↑100', tone: 'orange', trendTone: 'up' },
  { key: 'count', label: '核銷份數', value: '9999999', trend: '比昨日 ↓100', tone: 'green', trendTone: 'down' },
  { key: 'settle', label: '結算金額', value: '999999999', trend: '比昨日 持平', tone: 'red', trendTone: 'flat' },
] as const

/** 按品牌分组的两组经营数据 */
const BRAND_STATS = [
  { key: 'mfood', label: 'mFood', tone: 'mfood' },
  { key: 'flashbee', label: '閃蜂', tone: 'flashbee' },
] as const

function StatBlock({ brand }: { brand: typeof BRAND_STATS[number] }) {
  return (
    <div className="ap-gverify-stat">
      <div className="ap-gverify-stat-head">
        <span className={`ap-gverify-stat-brand ap-gverify-stat-brand--${brand.tone}`}>{brand.label}</span>
        <button
          type="button"
          className="ap-gverify-stat-more"
          onClick={() => message.info(`${brand.label} 經營數據：功能建設中`)}
        >
          更多經營數據 <RightOutlined />
        </button>
      </div>
      <div className="ap-gverify-stat-cards">
        {STAT_CARDS.map(card => (
          <div key={card.key} className="ap-gverify-stat-card">
            <div className="ap-gverify-stat-label">{card.label}</div>
            <div className={`ap-gverify-stat-value ap-gverify-stat-value--${card.tone}`}>{card.value}</div>
            <div className={`ap-gverify-stat-trend ap-gverify-stat-trend--${card.trendTone}`}>{card.trend}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function GroupbuyVerify({ onOpenAds }: {
  /** 进入推广中心（團購口径）：由壳根写入频道并压栈，本屏不关心导航结构 */
  onOpenAds?: () => void
}) {
  const { t } = useTranslation()
  const store = readCurrentStore()

  return (
    <div className="ap-screen ap-gverify">
      <div className="ap-body ap-gverify-body">
        {/* 当前门店 + 当前套餐 */}
        <div className="ap-gverify-store">
          <div className="ap-gverify-store-row">
            <span className="ap-gverify-store-name">{store?.storeName || '尚未選擇門店'}</span>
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
          <div className="ap-gverify-plan">
            <span className="ap-gverify-plan-label">當前套餐</span>
            <span className="ap-gverify-plan-name">團購到店-精選2級</span>
            <button
              type="button"
              className="ap-gverify-plan-up"
              onClick={() => message.info('升級套餐：功能建設中')}
            >
              升級套餐 <RightOutlined />
            </button>
          </div>
        </div>

        {/* 三个核销主入口 + 验证记录 */}
        <div className="ap-gverify-entry">
          <div className="ap-gverify-entry-row">
            {VERIFY_ENTRIES.map(item => (
              <button
                key={item.key}
                type="button"
                className="ap-gverify-entry-item"
                onClick={() => message.info(`${item.label}：功能建設中`)}
              >
                <span className={`ap-gverify-entry-icon ap-tone-bg-${item.tone}`}>{item.icon}</span>
                <span className="ap-gverify-entry-label">{item.label}</span>
                {item.badge !== undefined && <i className="ap-gverify-entry-badge">{item.badge}</i>}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ap-gverify-record"
            onClick={() => message.info('驗證記錄：功能建設中')}
          >
            驗證記錄 <RightOutlined />
          </button>
        </div>

        {/* 运营位：与外賣管理同一枚占位 BANNER */}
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

        {/* 六宫格经营入口 */}
        <div className="ap-gverify-grid">
          {GRID_ITEMS.map(item => (
            <button
              key={item.key}
              type="button"
              className="ap-gverify-grid-item"
              onClick={() => {
                if (item.entry && onOpenAds) { onOpenAds(); return }
                message.info(`${item.label}：功能建設中`)
              }}
            >
              <span className={`ap-gverify-grid-icon ap-tone-fg-${item.tone}`}>{item.icon}</span>
              <span className="ap-gverify-grid-label">{item.entry ? t('merchantApp.groupBuyPortal') : item.label}</span>
            </button>
          ))}
        </div>

        {/* 按品牌分组的核销经营数据 */}
        {BRAND_STATS.map(brand => <StatBlock key={brand.key} brand={brand} />)}
      </div>
    </div>
  )
}
