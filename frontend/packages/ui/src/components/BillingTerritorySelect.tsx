/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { useContext } from 'react'
import { Button, Empty, Select, Space, Spin, message } from 'antd'
import { useTranslation } from 'react-i18next'
import { BillingCurrencyContext } from '@/contexts/BillingCurrencyContext'
import { LEGACY_BILLING_TERRITORY_CODE } from '@mftb/contracts/money'
import HelpPopover from './HelpPopover'

/** 顶栏与 APP 共用唯一交易 Context，语言切换不决定币种。 */
export default function BillingTerritorySelect({ id, className, disabled = false }: {
  id?: string
  className?: string
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const billing = useContext(BillingCurrencyContext)
  const ready = billing?.status === 'ready'
  if (billing?.status === 'legacy') return <Space size={4}>
    <Select id={id} aria-label={t('billing.territory')} className={className} disabled value={LEGACY_BILLING_TERRITORY_CODE}
      options={[{ value: LEGACY_BILLING_TERRITORY_CODE, label: t('billing.territories.MO') }]} />
    <HelpPopover title={t('billing.title')} ariaLabel={t('billing.help')} content={t('billing.safetyHint')} />
  </Space>
  if (billing?.status === 'error') return <Button id={id} className={className} onClick={() => { void billing.refresh() }}>{t('billing.retry')}</Button>
  return <Select id={id} aria-label={t('billing.territory')} className={className}
    value={billing?.activeTerritory?.territoryCode} placeholder={t('billing.territory')}
    disabled={disabled || !ready} loading={billing?.status === 'loading' || billing?.status === 'switching'}
    options={billing?.metadata?.territories.filter(territory => territory.enabled && billing.metadata?.currencies.some(currency => currency.currencyCode === territory.currencyCode && currency.enabled))
      .map(territory => ({ value: territory.territoryCode, label: t(territory.nameKey, territory.nameZh) })) ?? []}
    showSearch optionFilterProp="label" popupMatchSelectWidth={false}
    onChange={async code => {
      if (billing && !await billing.switchTerritory(code)) message.info(t('billing.switchNotApplied'))
    }}
    notFoundContent={billing?.status === 'loading' ? <Spin size="small" /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={t('billing.loadFailed')} />}
  />
}
