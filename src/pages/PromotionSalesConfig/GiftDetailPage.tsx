/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Alert, Button, Empty, Spin, Tabs } from 'antd'
import { useTranslation } from 'react-i18next'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import { MERCHANT_BUSINESS, storeSupportsBusiness } from '@/pages/_shared/ad-promotion/merchantPromotionContext'
import GiftDetail from './GiftDetail'

/**
 * 贈送明細（店鋪隨心推 · 二級菜單，門店維度）。
 *
 * 贈送發放到門店、由門店自行消耗，與推廣金（集團+品牌錢包）維度不同，獨立成菜單。
 * 不設頁頭橫幅（菜單名即標題）：業務頻道 Tab 緊貼查詢區上方，樣式與「廣告推薦系統 > 贈送管理」
 * 的業務切換一致（裸 Tabs、外賣到家／團購到店文案复用 waterfall 命名空間）；
 * 往下直接是查詢區（集團/品牌/門店選擇在查詢區內）→ 統計卡片 → 額度膠囊 → 操作區 → 表格分頁。
 * 業務維度只在本頁 Tab 一處提供入口；會話 loading/error/無門店由本頁自帶門禁兜底。
 * 舊 /gift 路由與舊明細頁 ?ledger=gift 深鏈都重定向到這裡。
 */
export default function GiftDetailPage() {
  const { t } = useTranslation('merchantPromotion')
  const { t: tw } = useTranslation('waterfall')
  const { store, business, setBusiness, stores, loading, error, retry } = useMerchantSession()

  if (loading) {
    return <div className="merchant-promotion-gate"><Spin size="small" /> {t('loadingStores')}</div>
  }
  if (error) {
    return <Alert type="error" showIcon message={error} action={<Button size="small" onClick={retry}>{t('retry')}</Button>} />
  }
  if (stores.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('noStores')} />
  }

  return (
    <div className="merchant-credits-detail" data-testid="gift-detail-page">
      {/* 業務頻道即整頁口徑：贈送天數與投流曝光按業務分別入账，Tab 切換寫回 URL ?biz（會話同步） */}
      <Tabs
        activeKey={business}
        onChange={value => setBusiness(value as typeof business)}
        items={[
          { key: MERCHANT_BUSINESS.DELIVERY, label: tw('bizDelivery'), disabled: !!store && !storeSupportsBusiness(store, MERCHANT_BUSINESS.DELIVERY) },
          { key: MERCHANT_BUSINESS.GROUP_BUY, label: tw('bizGroupBuy'), disabled: !!store && !storeSupportsBusiness(store, MERCHANT_BUSINESS.GROUP_BUY) },
        ]}
      />
      <GiftDetail embedded />
    </div>
  )
}