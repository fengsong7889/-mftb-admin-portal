/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import {
  SearchOutlined,
  PhoneOutlined,
  ExclamationCircleOutlined,
  DownOutlined,
  UpOutlined,
  RightOutlined,
} from '@ant-design/icons'

/**
 * 商家端 APP · 外卖订单屏（门店选择确认后的落地屏）。
 *
 * 第一阶段只做界面：订单为演示数据，接单/拒單/重印小票等按钮暂不落库。
 * 顶部「營業中 / 待處理 / 歷史訂單」是门店经营状态切换，下方四个子页签是订单状态；
 * 订单卡的商品明细默认收起，点「展開完整訂單」才露出商品行与费用明细。
 */

/** 顶部门店经营状态；dot/arrow 为可选修饰。
 * 必须显式声明类型：写成 as const 会把三个元素推成互不相同的字面量类型，
 * 读 item.dot / item.arrow 会直接报 TS2339（只有第一项带这两个字段）。 */
const SHOP_STATUS: { key: string; label: string; dot?: boolean; arrow?: boolean }[] = [
  { key: 'open', label: '營業中', dot: true, arrow: true },
  { key: 'pending', label: '待處理' },
  { key: 'history', label: '歷史訂單' },
]

/** 订单状态子页签；count 为空表示不显示角标 */
const ORDER_TABS = [
  { key: 'new', label: '新訂單', count: undefined },
  { key: 'cooking', label: '待出餐', count: 6 },
  { key: 'done', label: '待完成', count: undefined },
  { key: 'refund', label: '待退款', count: undefined },
] as const

/** 商品行：badge 为左侧红标（折/赠/返），originPrice 为划线原价 */
interface GoodsItem {
  badge?: string
  name: string
  price?: string
  originPrice?: string
  qty?: string
  spec?: string
  attr?: string
  detail?: string
}

/** 口袋：一组商品（同一次下单拆出的分组） */
interface Pocket {
  name: string
  items: GoodsItem[]
}

/** 演示订单：第一阶段不接后端 */
const DEMO_ORDER = {
  delivery: '專送',
  no: 'P#1',
  expect: '2026-06-26~13:00',
  tags: [
    { label: 'mFood', tone: 'brand' },
    { label: '預訂單', tone: 'green' },
    { label: '已打印', tone: 'soft' },
  ],
  customer: '卡先生',
  phone: '86-155****2222',
  customerOrders: 6,
  remark: '用戶備註用戶備註用戶備註用戶備註',
  goodsCount: 2,
  tableware: '需要餐具',
  pockets: [
    {
      name: '口袋1',
      items: [
        { badge: '折', name: '商品名稱', price: '$20', qty: '3份', spec: '規格沒錯沒錯', attr: '屬性沒錯沒錯' },
        {
          name: '(含酒精)商品名稱',
          price: '$20',
          originPrice: '$20',
          qty: '3份',
          spec: '規格沒錯沒錯',
          detail: '套餐的名稱*數量',
        },
      ],
    },
    {
      name: '口袋2',
      items: [
        { name: '(生鮮)商品名稱', price: '$20', qty: '3份', spec: '規格沒錯沒錯', attr: '屬性沒錯沒錯' },
        { badge: '赠', name: '滿100贈50', qty: '3份' },
        { badge: '返', name: '返 滿100贈減50商家券' },
      ],
    },
  ] as Pocket[],
  fees: [
    { name: '餐盒費', amount: '$20' },
    { name: '廚房費', amount: '$20' },
    { name: '商家活動名稱', amount: '$20' },
    { name: '總計', amount: '$20' },
  ],
  deliveryFee: '$20',
  platformFee: '-$20',
  income: '$80',
  customerPaid: '$120',
  turnover: '$80',
  orderNo: '55505505948484515',
}

export default function DeliveryOrders() {
  const [shopStatus, setShopStatus] = useState<string>('pending')
  const [orderTab, setOrderTab] = useState<string>('new')
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="ap-screen ap-dorders">
      {/* 顶部：门店经营状态 + 搜索/预订入口 */}
      <div className="ap-dorders-top">
        <div className="ap-dorders-status" role="tablist" aria-label="門店狀態">
          {SHOP_STATUS.map(item => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={shopStatus === item.key}
              className={`ap-dorders-status-item${shopStatus === item.key ? ' is-active' : ''}${item.dot ? ' is-open' : ''}`}
              onClick={() => setShopStatus(item.key)}
            >
              {item.dot && <i className="ap-dorders-dot" />}
              {item.label}
              {item.arrow && <RightOutlined className="ap-dorders-status-arrow" />}
            </button>
          ))}
        </div>
        <div className="ap-dorders-tools">
          <SearchOutlined className="ap-dorders-tool" />
          <span className="ap-dorders-preset">
            預
            <i className="ap-dorders-preset-badge">6</i>
          </span>
        </div>
      </div>

      {/* 订单状态子页签 */}
      <div className="ap-dorders-tabs" role="tablist" aria-label="訂單狀態">
        {ORDER_TABS.map(tab => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={orderTab === tab.key}
            className={`ap-dorders-tab${orderTab === tab.key ? ' is-active' : ''}`}
            onClick={() => setOrderTab(tab.key)}
          >
            {tab.label}
            {tab.count !== undefined && <i className="ap-dorders-tab-badge">{tab.count}</i>}
          </button>
        ))}
      </div>

      <div className="ap-body ap-dorders-body">
        <div className="ap-dorders-tip">
          <ExclamationCircleOutlined />
          <span>此單為大額訂單，將自動延長出餐時間15分鐘</span>
        </div>

        <div className="ap-dorder-card">
          <div className="ap-dorder-head">
            <span className="ap-dorder-delivery">{DEMO_ORDER.delivery}</span>
            <span className="ap-dorder-no">{DEMO_ORDER.no}</span>
            <button type="button" className="ap-dorder-track">訂單跟蹤 <RightOutlined /></button>
          </div>

          <div className="ap-dorder-row">
            <span className="ap-dorder-expect">
              期望 <b>{DEMO_ORDER.expect}</b> 送達
            </span>
          </div>

          <div className="ap-dorder-row ap-dorder-tags">
            {DEMO_ORDER.tags.map(tag => (
              <span key={tag.label} className={`ap-dorder-tag ap-dorder-tag--${tag.tone}`}>{tag.label}</span>
            ))}
            <button type="button" className="ap-dorder-tag ap-dorder-tag--link">重印小票</button>
          </div>

          <div className="ap-dorder-row ap-dorder-customer">
            <span className="ap-dorder-customer-text">
              <b>{DEMO_ORDER.customer}</b> {DEMO_ORDER.phone}
              <em>下單{DEMO_ORDER.customerOrders}次</em>
            </span>
            <button type="button" className="ap-dorder-call" aria-label="撥打電話"><PhoneOutlined /></button>
          </div>

          <div className="ap-dorder-remark">
            <b>用戶備註：</b>{DEMO_ORDER.remark}
          </div>

          <div className="ap-dorder-btns">
            <button type="button" className="ap-dorder-btn">拒單</button>
            <button type="button" className="ap-dorder-btn is-primary">接單</button>
          </div>

          <div className="ap-dorder-goods">商品信息({DEMO_ORDER.goodsCount}件商品)</div>

          {expanded && (
            <>
              <div className="ap-dorder-tableware">餐具：{DEMO_ORDER.tableware}</div>

              {DEMO_ORDER.pockets.map(pocket => (
                <div key={pocket.name} className="ap-dorder-pocket">
                  <div className="ap-dorder-pocket-title">
                    <i className="ap-dorder-pocket-dot" />
                    {pocket.name}
                  </div>
                  {pocket.items.map((item, index) => (
                    <div key={`${pocket.name}-${index}`} className="ap-dorder-item">
                      <div className="ap-dorder-item-head">
                        {item.badge && <span className="ap-dorder-item-badge">{item.badge}</span>}
                        <span className="ap-dorder-item-name">{item.name}</span>
                        {item.price && (
                          <span className="ap-dorder-item-price">
                            {item.originPrice && <s>{item.originPrice}</s>}
                            {item.price}
                          </span>
                        )}
                      </div>
                      {item.qty && <div className="ap-dorder-item-line">數量：{item.qty}</div>}
                      {item.spec && <div className="ap-dorder-item-line is-spec">規格：{item.spec}</div>}
                      {item.attr && <div className="ap-dorder-item-line">屬性：{item.attr}</div>}
                      {item.detail && <div className="ap-dorder-item-line">商品詳情：{item.detail}</div>}
                    </div>
                  ))}
                </div>
              ))}

              <div className="ap-dorder-fees">
                {DEMO_ORDER.fees.map(fee => (
                  <div key={fee.name} className="ap-dorder-fee">
                    <span>{fee.name}</span>
                    <span>{fee.amount}</span>
                  </div>
                ))}
              </div>
              <div className="ap-dorder-fee ap-dorder-fee--split">
                <span>配送費</span>
                <span>{DEMO_ORDER.deliveryFee}</span>
              </div>
              <div className="ap-dorder-fee">
                <span>平台服務費</span>
                <span>{DEMO_ORDER.platformFee}</span>
              </div>
            </>
          )}

          <div className="ap-dorder-income">
            預計收入：<b>{DEMO_ORDER.income}</b>
          </div>
          {expanded && (
            <>
              <div className="ap-dorder-paid">
                <i className="ap-dorder-paid-no">2</i>顧客實際支付：{DEMO_ORDER.customerPaid}
              </div>
              <div className="ap-dorder-turnover">
                營業額：<b>{DEMO_ORDER.turnover}</b>
              </div>
            </>
          )}

          <div className="ap-dorder-orderno">
            <span>訂單編號：</span>
            <span className="ap-dorder-orderno-value">{DEMO_ORDER.orderNo}</span>
            <button type="button" className="ap-dorder-copy">複製</button>
          </div>
          <button type="button" className="ap-dorder-expand" onClick={() => setExpanded(v => !v)}>
            {expanded ? '收起' : '展開完整訂單'} {expanded ? <UpOutlined /> : <DownOutlined />}
          </button>
        </div>
      </div>
    </div>
  )
}
