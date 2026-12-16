/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState, type ReactNode } from 'react'
import { message } from 'antd'
import { RightOutlined, PictureOutlined } from '@ant-design/icons'
import { readCurrentStore } from './MerchantStorePicker'

/**
 * 商家端 APP · 门店基础信息屏（「我的 · 門店基礎信息」进入）。
 *
 * 外賣門店与團購門店两个页签字段不同：外卖多出店铺分、主辅营类型与品类、出餐/繁忙时段、
 * 节假日加收方案；团购则是门店公告、QR Code、设施与服务。本轮值为演示数据。
 */

type InfoTab = 'delivery' | 'groupbuy'

/** 业务频道码值 → 展示名（与门店主数据同一口径） */
const CHANNEL_NAME: Record<string, string> = { '1': '美食外賣', '2': '超市百貨', '3': '團購到店' }

/** 开通平台标签：mFood 橙、閃蜂黄、其余码值归「其它」 */
function platformTags(brand?: string): { label: string; tone: string }[] {
  const codes = (brand ?? '').split(',').map(v => v.trim()).filter(Boolean)
  const tags: { label: string; tone: string }[] = []
  if (codes.includes('flashBee')) tags.push({ label: '閃蜂', tone: 'flashbee' })
  if (codes.includes('mFood')) tags.push({ label: 'mFood', tone: 'mfood' })
  if (codes.some(c => c !== 'flashBee' && c !== 'mFood')) tags.push({ label: '其它', tone: 'other' })
  return tags
}

interface InfoRow {
  label: string
  value?: string
  /** 带右箭头表示可下钻 */
  arrow?: boolean
  /** 自定义右侧内容（标签组 / 头像入口） */
  extra?: ReactNode
}

function InfoCard({ rows }: { rows: InfoRow[] }) {
  return (
    <div className="ap-sinfo-card">
      {rows.map(row => (
        <button
          key={row.label}
          type="button"
          className={`ap-sinfo-row${row.arrow ? ' is-link' : ''}`}
          onClick={() => { if (row.arrow || row.extra) message.info(`${row.label}：功能建設中`) }}
        >
          <span className="ap-sinfo-label">{row.label}</span>
          <span className="ap-sinfo-value">
            {row.extra ?? row.value}
            {row.arrow && <RightOutlined className="ap-sinfo-arrow" />}
          </span>
        </button>
      ))}
    </div>
  )
}

export default function StoreBasicInfo() {
  const store = readCurrentStore()
  const [tab, setTab] = useState<InfoTab>('delivery')

  const channels = (store?.bizChannel ?? '').split(',').map(v => v.trim()).filter(Boolean)
  const channelText = channels.map(c => CHANNEL_NAME[c]).filter(Boolean).join('、') || '美食外賣'
  const tags = platformTags(store?.brand)

  /** 两个页签共用的第一组：头像 / 集团 / 门店ID / 业务频道 / 开通平台 */
  const baseRows: InfoRow[] = [
    { label: '門店頭像', extra: <PictureOutlined className="ap-sinfo-avatar" /> },
    { label: '所屬集團', value: store?.groupName || '麥當勞' },
    { label: '門店ID', value: store?.storeCode || '15555555555' },
    { label: '業務頻道', value: channelText },
    {
      label: '開通平台',
      extra: (
        <span className="ap-sinfo-tags">
          {tags.map(tag => (
            <span key={tag.label} className={`ap-dmanage-tag ap-dmanage-tag--${tag.tone}`}>{tag.label}</span>
          ))}
        </span>
      ),
    },
  ]

  /** 两个页签共用的最后一组：电话 / 地址 / 商圈 */
  const contactRows: InfoRow[] = [
    { label: '門店電話', value: '000-00000' },
    { label: '門店地址', value: store?.address || '澳門半島' },
    { label: '所在商圈', value: '澳門半島' },
  ]

  return (
    <div className="ap-screen ap-sinfo">
      {/* 外賣門店 / 團購門店 两个页签 */}
      <div className="ap-sinfo-tabs" role="tablist" aria-label="門店類型">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'delivery'}
          className={`ap-sinfo-tab${tab === 'delivery' ? ' is-active' : ''}`}
          onClick={() => setTab('delivery')}
        >
          外賣門店
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'groupbuy'}
          className={`ap-sinfo-tab${tab === 'groupbuy' ? ' is-active' : ''}`}
          onClick={() => setTab('groupbuy')}
        >
          團購門店
        </button>
      </div>

      <div className="ap-body ap-sinfo-body">
        {tab === 'delivery' ? (
          <>
            <InfoCard rows={[...baseRows, { label: '店鋪分', value: '500' }]} />
            <InfoCard
              rows={[
                { label: '主營類型', value: '晚餐' },
                { label: '輔應類型', value: '下午茶' },
                { label: '門店主營營養品類', value: '粵菜/晚餐' },
                { label: '門店輔營營業品類', value: '粵菜/晚餐' },
              ]}
            />
            <InfoCard
              rows={[
                { label: '營業狀態', value: '營業中', arrow: true },
                { label: '營業時間', value: '查看詳情', arrow: true },
                { label: '出餐時間', value: '6:00~23:00', arrow: true },
                { label: '繁忙時段', value: '查看詳情', arrow: true },
                { label: '節假日加收方案', value: '查看詳情', arrow: true },
              ]}
            />
            <InfoCard rows={contactRows} />
          </>
        ) : (
          <>
            <InfoCard rows={baseRows} />
            <InfoCard
              rows={[
                { label: '營業狀態', value: '營業中', arrow: true },
                { label: '門店公告', value: '查看詳情', arrow: true },
                { label: '營業時間', value: '6:00~23:00', arrow: true },
                { label: '門店QR Code', value: '查看詳情', arrow: true },
                { label: '門店設施與服務', value: '已選3項', arrow: true },
              ]}
            />
            <InfoCard rows={contactRows} />
          </>
        )}
      </div>
    </div>
  )
}
