/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Alert, Button, Empty, Spin } from 'antd'
import { useTranslation } from 'react-i18next'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import BalanceDetail from './BalanceDetail'

/**
 * 推廣金明細（店鋪隨心推 · 二級菜單，集團+品牌維度）。
 *
 * 標準列表頁形态：不設頁頭標題（菜單名即標題），直接是
 * 說明橫幅 → 查詢區（集團→品牌→門店→區間→類型→扣款方式）→ 統計卡片 → 操作區 → 表格分頁。
 * 商家帳號按集團新增、僅門店數據權限不同：推廣金錢包按集團+品牌+幣種記賬（充值也按品牌入賬），
 * 不同門店消耗同一個錢包，因此本頁不依賴已選門店——集團/品牌在查詢區切換（寫回 URL），
 * 商家帳號集團固定禁用，平台會話（含多集團員工）可在數據權限內選集團。
 * 贈送賬本（門店維度）在獨立「贈送明細」菜單（/gift-ledger）。
 * 舊 /insights、/balance、/overview 路由與頂部指標模塊深鏈（帶 groupCode/brand）都落到這裡。
 */
export default function CreditsDetail() {
  const { t } = useTranslation('merchantPromotion')
  const { stores, loading, error, retry } = useMerchantSession()

  // 會話門禁由本頁自帶（外層路由不套 ready 門禁）：載入中/失敗/無門店各有兜底，不讓賬本空轉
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
    <div className="merchant-credits-detail" data-testid="credits-detail-page">
      <BalanceDetail embedded />
    </div>
  )
}