/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Button, Empty, Select, Spin, Tabs } from 'antd'
import { useTranslation } from 'react-i18next'
import { MERCHANT_BUSINESS, storeSupportsBusiness } from '@/pages/_shared/ad-promotion/merchantPromotionContext'
import { useMerchantSession } from './MerchantSessionContext'
import './MerchantContextBar.css'

export default function MerchantContextBar() {
  const { t } = useTranslation('merchantPromotion')
  const {
    stores, loading, error, retry, store, storeCode, groupCode, groupName, brand, brands,
    business, setStore, setBrand, setBusiness,
  } = useMerchantSession()

  if (loading) return <div className="merchant-context-bar is-loading"><Spin size="small" /> {t('loadingStores')}</div>
  if (error) return (
    <div className="merchant-context-bar is-error" role="alert">
      <span>{error}</span>
      <Button size="small" onClick={retry}>{t('retry')}</Button>
    </div>
  )
  if (stores.length === 0) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('noStores')} />

  return (
    <div className="merchant-context-bar">
      <div className="merchant-context-bar__identity">
        <span className="merchant-context-bar__group" title={groupName}>{groupName || groupCode || '--'}</span>
        <Select
          aria-label={t('store')}
          className="merchant-context-bar__select merchant-context-bar__select--store"
          value={storeCode || undefined}
          placeholder={t('selectStore')}
          onChange={setStore}
          options={stores.map(item => ({ value: item.storeCode, label: `${item.storeName}（${item.storeCode}）` }))}
        />
        <Select
          aria-label={t('brand')}
          className="merchant-context-bar__select merchant-context-bar__select--brand"
          value={brand || undefined}
          placeholder={t('noBrand')}
          disabled={brands.length <= 1}
          onChange={setBrand}
          options={brands.map(value => ({ value, label: value === 'flashBee' ? '閃蜂' : value === 'mFood' ? 'mFood' : value }))}
        />
      </div>
      <Tabs
        activeKey={business}
        onChange={value => setBusiness(value as typeof business)}
        className="merchant-context-bar__tabs"
        items={[
          { key: MERCHANT_BUSINESS.DELIVERY, label: t('deliveryPortal'), disabled: !!store && !storeSupportsBusiness(store, MERCHANT_BUSINESS.DELIVERY) },
          { key: MERCHANT_BUSINESS.GROUP_BUY, label: t('groupBuyPortal'), disabled: !!store && !storeSupportsBusiness(store, MERCHANT_BUSINESS.GROUP_BUY) },
        ]}
      />
    </div>
  )
}
