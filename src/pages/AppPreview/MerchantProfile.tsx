/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import type { ReactNode } from 'react'
import { message } from 'antd'
import {
  ShopOutlined,
  UserOutlined,
  FileTextOutlined,
  PrinterOutlined,
  PhoneOutlined,
  QuestionCircleOutlined,
  InfoCircleOutlined,
  SafetyCertificateOutlined,
  SoundOutlined,
  LogoutOutlined,
  BellOutlined,
  RightOutlined,
  SwapOutlined,
} from '@ant-design/icons'
import { readCurrentStore } from './MerchantStorePicker'
import { getSessionType, readMerchantProfile, readStaffProfile } from '@/api/merchantAuth'

/**
 * 商家端 APP · 我的屏。
 *
 * 顶部集团卡片展示当前会话身份与已选门店，「切換門店」回到选择屏；
 * 下方功能列表本轮只做界面，点击先给「功能建設中」提示。
 */

/** 功能入口：icon 为文字时用 text 字段（语言切换的 Aa、代理设置的 代）；entry 为 true 时走跳转而不是提示 */
interface MenuItem {
  key: string
  label: string
  /** 图标圆形底色 tone，配色落在 appPreview.css 壳内豁免区 */
  tone: string
  icon?: ReactNode
  text?: string
  entry?: boolean
}

const MENU_ITEMS: MenuItem[] = [
  { key: 'store', label: '門店基礎信息', tone: 'lime', icon: <ShopOutlined />, entry: true },
  { key: 'account', label: '賬戶信息', tone: 'purple', icon: <UserOutlined /> },
  { key: 'order', label: '接單設置', tone: 'orange', icon: <FileTextOutlined /> },
  { key: 'print', label: '打印設置', tone: 'teal', icon: <PrinterOutlined /> },
  { key: 'service', label: '聯繫客服中心', tone: 'lime', icon: <PhoneOutlined /> },
  { key: 'bdDelivery', label: '外賣-聯繫業務經理', tone: 'orange', icon: <PhoneOutlined /> },
  { key: 'bdGroupbuy', label: '團購-聯繫業務經理', tone: 'pink', icon: <PhoneOutlined /> },
  { key: 'help', label: '幫助與反饋', tone: 'lime', icon: <QuestionCircleOutlined /> },
  { key: 'about', label: '關於我們', tone: 'orange', icon: <InfoCircleOutlined /> },
  { key: 'lang', label: '語言切換', tone: 'gold', text: 'Aa' },
  { key: 'perm', label: '權限測試', tone: 'lime', icon: <SafetyCertificateOutlined /> },
  { key: 'agent', label: '代理設置', tone: 'orange', text: '代' },
  { key: 'play', label: '播放設置', tone: 'orange', icon: <SoundOutlined /> },
]

/** 门店已开通业务：1/2 为外卖到家，3 为团购到店 */
const BIZ_TAGS: { code: string; label: string; tone: string }[] = [
  { code: '1', label: '外賣', tone: 'delivery' },
  { code: '2', label: '外賣', tone: 'delivery' },
  { code: '3', label: '團購', tone: 'groupbuy' },
]

export default function MerchantProfile({ onSwitchStore, onLogout, onOpenStoreInfo, onOpenAccountInfo }: {
  onSwitchStore: () => void
  /** 退出登录由壳根统一弹二次确认（参考图列表里没有这一项，但根屏不再有导航栏，不给入口就没法退出） */
  onLogout: () => void
  /** 进入门店基础信息屏 */
  onOpenStoreInfo?: () => void
  /** 进入只读账户信息屏，只提供修改密码入口 */
  onOpenAccountInfo?: () => void
}) {
  const store = readCurrentStore()
  const isStaff = getSessionType() === 'merchant-staff'
  const profile = isStaff ? readStaffProfile() : readMerchantProfile()
  const displayName = profile?.name || '商家'
  const channels = (store?.bizChannel ?? '').split(',').map(v => v.trim()).filter(Boolean)
  // 1 与 2 都归外卖，同名标签只出一个
  const tags = BIZ_TAGS.filter(t => channels.includes(t.code))
    .filter((t, i, arr) => arr.findIndex(x => x.label === t.label) === i)

  return (
    <div className="ap-screen ap-profile">
      {/* 滚动容器统一走 .ap-body（本壳唯一被验证有效的纵向滚动类），顶部橙色区靠自身负内边距铺满 */}
      <div className="ap-body ap-profile-body">
      {/* 顶部：问候语分两行（您好 / 姓名 + 身份徽章），铃铛单独成圆形按钮 */}
      <div className="ap-profile-top">
        <div className="ap-profile-head">
          <span className="ap-profile-greet">您好</span>
          <div className="ap-profile-hi">
            <span className="ap-profile-name">{displayName}</span>
            <span className="ap-profile-badge">{isStaff ? '員工賬號' : '商家賬號'}</span>
          </div>
        </div>
        <button
          type="button"
          className="ap-profile-bell"
          aria-label="消息通知"
          onClick={() => message.info('消息通知：功能建設中')}
        >
          <BellOutlined />
          <i className="ap-profile-bell-badge">100</i>
        </button>
      </div>

      {/* 集团卡片：当前集团 + 已选门店，可切门店 */}
      <div className="ap-profile-group">
        <div className="ap-profile-group-row">
          <span className="ap-profile-group-name">集團：{store?.groupName || '—'}</span>
          <button type="button" className="ap-profile-switch" onClick={onSwitchStore}>
            切換門店 <SwapOutlined />
          </button>
        </div>
        <div className="ap-profile-store-row">
          <span className="ap-profile-store-name">{store?.storeName || '尚未選擇門店'}</span>
          {tags.map(tag => (
            <span key={tag.label} className={`ap-profile-tag ap-profile-tag--${tag.tone}`}>{tag.label}</span>
          ))}
        </div>
      </div>

      {/* 功能入口列表 */}
      <div className="ap-profile-menu">
        {MENU_ITEMS.map(item => (
          <button
            key={item.key}
            type="button"
            className="ap-profile-item"
            onClick={() => {
              if (item.key === 'account' && onOpenAccountInfo) { onOpenAccountInfo(); return }
              if (item.entry && onOpenStoreInfo) { onOpenStoreInfo(); return }
              message.info(`${item.label}：功能建設中`)
            }}
          >
            <span className={`ap-profile-item-icon ap-tone-bg-${item.tone}`}>
              {item.icon ?? item.text}
            </span>
            <span className="ap-profile-item-label">{item.label}</span>
            <RightOutlined className="ap-profile-item-arrow" />
          </button>
        ))}
        <button type="button" className="ap-profile-item" onClick={onLogout}>
          <span className="ap-profile-item-icon ap-tone-bg-danger">
            <LogoutOutlined />
          </span>
          <span className="ap-profile-item-label ap-profile-item-label--danger">退出登錄</span>
          <RightOutlined className="ap-profile-item-arrow" />
        </button>
      </div>
      </div>
    </div>
  )
}
