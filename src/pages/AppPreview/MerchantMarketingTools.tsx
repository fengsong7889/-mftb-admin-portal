/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import MerchantBottomSheet from './MerchantBottomSheet'

interface MarketingTool {
  key: string
  name: string
  glyph: string
  tone: string
  benefits: string[]
  description: string
}

/** 工具展示目录；配置接口未建设，不把默认示例当作门店的真实使用状态。 */
const TOOLS: MarketingTool[] = [
  { key: 'discount', name: '折扣商品', glyph: '折', tone: 'pink', benefits: ['推新品', '推爆款', '促銷'], description: '為指定商品設定優惠折扣，吸引用戶下單，提升商品銷量。' },
  { key: 'reduction', name: '滿減優惠', glyph: '滿', tone: 'red', benefits: ['提高客單價', '促銷'], description: '訂單達到指定金額即可享受減免，鼓勵用戶多買多省。' },
  { key: 'shipping', name: '減免配送費', glyph: '配', tone: 'blue', benefits: ['引流', '促銷'], description: '透過配送費優惠降低下單門檻，吸引更多用戶進店消費。' },
  { key: 'exchange', name: '超值換購', glyph: '換', tone: 'green', benefits: ['引流', '提高客單價'], description: '訂單達到條件後可優惠換購商品，豐富購物選擇。' },
  { key: 'newCustomer', name: '新客首單減', glyph: '新', tone: 'purple', benefits: ['引流', '拉新'], description: '為首次下單的新客提供專屬優惠，提升新客轉化。' },
  { key: 'orderCoupon', name: '下單返券', glyph: '返', tone: 'cyan', benefits: ['促銷', '復購'], description: '用戶完成下單後獲得優惠券，引導再次進店消費。' },
  { key: 'buyGift', name: '買贈活動', glyph: '贈', tone: 'rose', benefits: ['推新品', '促銷'], description: '購買指定商品可獲贈品，帶動新品及主推商品銷售。' },
  { key: 'spendGift', name: '滿贈活動', glyph: '滿', tone: 'pink', benefits: ['贈品促銷', '提高客單價'], description: '訂單達到指定金額可獲贈品，提升購買意願。' },
  { key: 'bundle', name: '組合價', glyph: '組', tone: 'amber', benefits: ['贈品促銷', '推新品', '推爆款'], description: '將多件商品組成優惠套餐，以組合價格促進銷售。' },
  { key: 'favorite', name: '收藏有禮', glyph: '禮', tone: 'red', benefits: ['提高復購', '漲粉絲'], description: '用戶收藏門店後可獲專屬優惠，增加門店關注。' },
  { key: 'entryCoupon', name: '進店領券', glyph: '券', tone: 'cyan', benefits: ['提高客單價', '引流'], description: '用戶進店即可領取優惠券，促進瀏覽與下單。' },
  { key: 'secondHalf', name: '第二份半價', glyph: '取', tone: 'pink', benefits: ['推爆款', '促銷'], description: '購買指定商品時第二份享半價，帶動商品銷量。' },
  { key: 'points', name: '集點返券', glyph: '集', tone: 'green', benefits: ['提高復購', '黏性'], description: '用戶累積消費集點後可換取優惠券，鼓勵持續回購。' },
  { key: 'pickup', name: '自取單折扣', glyph: '取', tone: 'purple', benefits: ['省成本', '引流'], description: '為自取訂單提供優惠折扣，吸引用戶到店取餐。' },
]

const BENEFIT_KEYS: Record<string, string> = {
  推新品: 'newProducts', 推爆款: 'bestSellers', 促銷: 'promotion', 提高客單價: 'orderValue',
  引流: 'traffic', 拉新: 'newCustomers', 復購: 'repeat', 贈品促銷: 'gifts',
  提高復購: 'repeat', 漲粉絲: 'followers', 黏性: 'retention', 省成本: 'cost',
}

export default function MerchantMarketingTools() {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<MarketingTool | null>(null)
  const toolName = (tool: MarketingTool) => t(`merchantApp.marketing.${tool.key}.name`, { defaultValue: tool.name })
  const benefit = (label: string) => t(`merchantApp.marketingBenefits.${BENEFIT_KEYS[label]}`, { defaultValue: label })
  return (
    <div className="ap-screen ap-marketing-screen ap-screen--dialog-host">
      <div className="ap-body ap-marketing-body">
        <div className="ap-ws-data-note" role="status">{t('merchantApp.marketingUnavailable')}</div>
        <div className="ap-marketing-grid">
          {[0, 1].map(column => (
            <div className="ap-marketing-column" key={column}>
              {TOOLS.filter((_, index) => index % 2 === column).map(tool => (
                <button type="button" key={tool.key} onClick={() => setSelected(tool)}
                  className="ap-marketing-card">
                  <span className="ap-marketing-status">{t('merchantApp.toolStatusPending')}</span>
                  <span className={`ap-marketing-icon ap-marketing-icon--${tool.tone}`}>{tool.glyph}</span>
                  <span className="ap-marketing-name">{toolName(tool)}</span>
                  <span className="ap-marketing-benefits">{tool.benefits.map(label => <span key={label}>{benefit(label)}</span>)}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      <MerchantBottomSheet open={selected !== null} title={selected ? toolName(selected) : ''} onClose={() => setSelected(null)}
        footer={<button type="button" className="ap-account-primary" disabled>{t('merchantApp.settingsUnavailable')}</button>}>
        {selected && <div className="ap-marketing-explanation">
          <span className={`ap-marketing-icon ap-marketing-icon--${selected.tone}`}>{selected.glyph}</span>
          <p>{t(`merchantApp.marketing.${selected.key}.description`, { defaultValue: selected.description })}</p>
          <div className="ap-marketing-benefits">{selected.benefits.map(label => <span key={label}>{benefit(label)}</span>)}</div>
        </div>}
      </MerchantBottomSheet>
    </div>
  )
}
