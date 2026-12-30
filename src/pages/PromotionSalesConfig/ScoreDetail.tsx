/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Empty, Form, Select, Spin, Table, Tabs } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ArrowDownOutlined, ArrowUpOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { AppType } from '@mftb/contracts/recommendConstants'
import AnimatedNumber from '@/components/AnimatedNumber'
import DetailPageHeader from '@/components/DetailPageHeader'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { getBrandLabel } from '@/constants/brand'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import { useMerchantPromotionScore } from '@/pages/_shared/ad-promotion/useMerchantPromotionScore'
import {
  MERCHANT_BUSINESS, defaultBusinessOfStore, merchantBusinessType, normalizeMerchantBusiness,
  storeSupportsBusiness, type MerchantBusiness,
} from '@/pages/_shared/ad-promotion/merchantPromotionContext'
import { merchantRankTrendText, useMerchantRankTrend } from '@/pages/TrafficSandbox/organic/display'
import { isOrganicRuleVisible, normalizeOrganicRuleId, type OrganicScoreRule } from '@/pages/Recommend/organicTrafficConfig'
import type { RuleResult } from '@/pages/TrafficSandbox/organic/types'
import { isMerchantAccount, ledgerBrandOptions, ledgerGroupOptions, resolveLedgerBrand, resolveLedgerGroup } from './ledgerScope'
import './LedgerStats.css'
import './ScoreDetail.css'

const USER_LOCATION_RULE_IDS = new Set(['PLT_01', 'GB_PLT_01'])
const LEGACY_HIDDEN_RULE_IDS = new Set(['COM_08', 'COM_11', 'PLT_02B', 'PLT_02C', 'PLT_02D', 'PLT_02E'])
const isActivityScoreRule = (id: string) => id === 'STB_09' || id === 'GB_STB_05'

interface ScoreScope {
  groupCode: string
  storeCode: string
  brand: string
  business: MerchantBusiness
}

interface ScoreRuleRow {
  rule: OrganicScoreRule
  result?: RuleResult
}

/** 列表页内容：集团/门店/品牌草稿只在点查询后写回 URL，统计与表格共用已提交口径。 */
function ScoreDetailContent() {
  const { t } = useTranslation('merchantPromotion')
  const { t: tapp } = useTranslation('merchantApp')
  const { t: tw } = useTranslation('waterfall')
  const { stores, storeCode: sessionStoreCode, groupCode: sessionGroupCode, brand: sessionBrand } = useMerchantSession()
  const [searchParams, setSearchParams] = useSearchParams()
  const merchantAccount = isMerchantAccount()

  const groupOptions = useMemo(() => ledgerGroupOptions(stores), [stores])
  const appliedGroup = resolveLedgerGroup(searchParams, stores, sessionGroupCode)
  const appliedGroupStores = useMemo(() => stores.filter(item => item.groupCode === appliedGroup), [appliedGroup, stores])
  const appliedStore = useMemo(() => appliedGroupStores.find(item => item.storeCode === searchParams.get('storeCode'))
    ?? appliedGroupStores.find(item => item.storeCode === sessionStoreCode)
    ?? appliedGroupStores[0]
    ?? null, [appliedGroupStores, searchParams, sessionStoreCode])
  const appliedBrand = resolveLedgerBrand(searchParams, appliedStore ? [appliedStore] : appliedGroupStores)
  const paramBusiness = normalizeMerchantBusiness(searchParams.get('biz'))
  const appliedBusiness: MerchantBusiness = appliedStore && paramBusiness && storeSupportsBusiness(appliedStore, paramBusiness)
    ? paramBusiness
    : appliedStore ? defaultBusinessOfStore(appliedStore) : MERCHANT_BUSINESS.DELIVERY
  const businessType = merchantBusinessType(appliedBusiness)

  const [groupPick, setGroupPick] = useState(appliedGroup)
  const [storePick, setStorePick] = useState(appliedStore?.storeCode ?? '')
  const [brandPick, setBrandPick] = useState(appliedBrand)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)

  // 浏览器前进/后退或 Tab 切换改变 URL 后，把查询区草稿同步回已提交口径。
  useEffect(() => { setGroupPick(appliedGroup) }, [appliedGroup])
  useEffect(() => { setStorePick(appliedStore?.storeCode ?? '') }, [appliedStore?.storeCode])
  useEffect(() => { setBrandPick(appliedBrand) }, [appliedBrand])
  useEffect(() => { setPage(1) }, [appliedBrand, appliedBusiness, appliedGroup, appliedStore?.storeCode])

  const draftGroup = groupOptions.some(option => option.value === groupPick) ? groupPick : appliedGroup
  const draftGroupStores = useMemo(() => stores.filter(item => item.groupCode === draftGroup), [draftGroup, stores])
  const draftStore = useMemo(() => draftGroupStores.find(item => item.storeCode === storePick)
    ?? (draftGroup === appliedGroup ? appliedStore : null)
    ?? draftGroupStores[0]
    ?? null, [appliedGroup, appliedStore, draftGroup, draftGroupStores, storePick])
  const draftBrands = useMemo(() => ledgerBrandOptions(draftStore ? [draftStore] : []), [draftStore])
  const draftBrand = brandPick && draftBrands.includes(brandPick) ? brandPick : draftBrands[0] ?? ''

  const writeScope = (scope: ScoreScope) => {
    const next = new URLSearchParams(searchParams)
    next.set('groupCode', scope.groupCode)
    next.set('storeCode', scope.storeCode)
    next.set('brand', scope.brand)
    next.set('biz', scope.business)
    setSearchParams(next, { replace: true })
  }

  const handleGroupChange = (value: string) => {
    const nextStores = stores.filter(item => item.groupCode === value)
    const nextStore = nextStores.find(item => item.storeCode === sessionStoreCode) ?? nextStores[0]
    const nextBrands = ledgerBrandOptions(nextStore ? [nextStore] : [])
    setGroupPick(value)
    setStorePick(nextStore?.storeCode ?? '')
    setBrandPick(nextBrands[0] ?? '')
  }

  const handleStoreChange = (value: string) => {
    const nextStore = draftGroupStores.find(item => item.storeCode === value)
    const nextBrands = ledgerBrandOptions(nextStore ? [nextStore] : [])
    setStorePick(value)
    setBrandPick(current => current && nextBrands.includes(current) ? current : nextBrands[0] ?? '')
  }

  const handleSearch = () => {
    if (!draftStore || !draftBrand) return
    writeScope({ groupCode: draftGroup, storeCode: draftStore.storeCode, brand: draftBrand, business: appliedBusiness })
  }

  const handleReset = () => {
    const nextGroup = sessionGroupCode && groupOptions.some(option => option.value === sessionGroupCode)
      ? sessionGroupCode : groupOptions[0]?.value ?? ''
    const nextStores = stores.filter(item => item.groupCode === nextGroup)
    const nextStore = nextStores.find(item => item.storeCode === sessionStoreCode) ?? nextStores[0]
    const nextBrands = ledgerBrandOptions(nextStore ? [nextStore] : [])
    const nextBrand = sessionBrand && nextBrands.includes(sessionBrand) ? sessionBrand : nextBrands[0] ?? ''
    const nextBusiness = nextStore ? defaultBusinessOfStore(nextStore) : MERCHANT_BUSINESS.DELIVERY
    setGroupPick(nextGroup)
    setStorePick(nextStore?.storeCode ?? '')
    setBrandPick(nextBrand)
    if (nextStore) writeScope({ groupCode: nextGroup, storeCode: nextStore.storeCode, brand: nextBrand, business: nextBusiness })
  }

  const handleBusinessChange = (value: MerchantBusiness) => {
    if (!appliedStore || !storeSupportsBusiness(appliedStore, value)) return
    writeScope({ groupCode: appliedGroup, storeCode: appliedStore.storeCode, brand: appliedBrand, business: value })
  }

  const score = useMerchantPromotionScore({
    brand: appliedBrand, businessType, storeCode: appliedStore?.storeCode, enabled: !!appliedStore && !!appliedBrand,
  })
  const current = score.snapshot.stores.find(item => item.storeCode === appliedStore?.storeCode)
  const rankTrend = useMerchantRankTrend(`${appliedBrand}:${businessType}:${appliedStore?.storeCode ?? ''}:${current?.regionId ?? ''}`, current?.regionRank)
  const rules = useMemo(() => {
    const appType = appliedBrand === 'mFood' ? AppType.MFOOD : appliedBrand === 'flashBee' ? AppType.SHANFENG : undefined
    const items = score.catalog.filter(rule => !USER_LOCATION_RULE_IDS.has(rule.id)
      && !LEGACY_HIDDEN_RULE_IDS.has(rule.id)
      && (businessType !== 1 || isOrganicRuleVisible(rule.id, appType)))
    return [...items.filter(rule => !isActivityScoreRule(rule.id)), ...items.filter(rule => isActivityScoreRule(rule.id))]
  }, [appliedBrand, businessType, score.catalog])
  const ruleRows = useMemo<ScoreRuleRow[]>(() => rules.map(rule => ({
    rule,
    result: current?.rules.find(item => item.ruleCode === normalizeOrganicRuleId(rule.id)),
  })), [current, rules])

  const columnMeta = useMemo(() => [
    { key: 'ruleName', title: t('colRuleName') },
    { key: 'score', title: t('colRuleScore') },
    { key: 'description', title: t('colRuleDescription') },
  ], [t])
  const { applyConfig } = useColumnConfig('merchant-promotion-score-detail', columnMeta, [
    { key: 'ruleName', visible: true, locked: 'head' as const },
  ])
  const columns = useMemo<ColumnsType<ScoreRuleRow>>(() => [
    {
      key: 'ruleName', title: t('colRuleName'), width: 220,
      render: (_, row) => tapp(`rules.${row.rule.id}.name`, { defaultValue: row.rule.name }),
    },
    {
      key: 'score', title: t('colRuleScore'), width: 120, align: 'right',
      render: (_, row) => row.result?.rawScore?.toFixed(2) ?? '--',
    },
    {
      key: 'description', title: t('colRuleDescription'), width: 520,
      render: (_, row) => tapp(`rules.${row.rule.id}.description`, { defaultValue: tapp('ruleDescription') }),
    },
  ], [t, tapp])

  const unavailable = !score.loading && !score.failed && !score.businessEnabled
  const statsKey = `stats:${appliedGroup}:${appliedStore?.storeCode ?? ''}:${appliedBrand}:${appliedBusiness}:${score.loading}:${score.failed}:${current?.totalScore ?? ''}:${current?.regionRank ?? ''}:${rankTrend ?? ''}`

  return (
    <div className="merchant-score-detail" data-testid="score-detail-page">
      <DetailPageHeader
        title={t('scoreDetail')}
        meta={appliedStore ? `${appliedStore.storeName}（${appliedStore.storeCode}）` : undefined}
        onBack={() => history.back()}
      />
      <Tabs
        activeKey={appliedBusiness}
        onChange={value => handleBusinessChange(value as MerchantBusiness)}
        className="merchant-score-tabs"
        items={[
          { key: MERCHANT_BUSINESS.DELIVERY, label: tw('bizDelivery'), disabled: !!appliedStore && !storeSupportsBusiness(appliedStore, MERCHANT_BUSINESS.DELIVERY) },
          { key: MERCHANT_BUSINESS.GROUP_BUY, label: tw('bizGroupBuy'), disabled: !!appliedStore && !storeSupportsBusiness(appliedStore, MERCHANT_BUSINESS.GROUP_BUY) },
        ]}
      />
      <div className="search-section">
        <Form layout="inline" onFinish={handleSearch}>
          <Form.Item label={t('colGroup')}>
            <Select
              aria-label={t('colGroup')} placeholder={t('selectGroup')} value={draftGroup || undefined}
              onChange={handleGroupChange} disabled={merchantAccount || groupOptions.length <= 1}
              showSearch optionFilterProp="label" style={{ minWidth: 220 }} options={groupOptions}
            />
          </Form.Item>
          <Form.Item label={t('brand')}>
            <Select
              aria-label={t('brand')} placeholder={t('brand')} value={draftBrand || undefined}
              onChange={setBrandPick} disabled={draftBrands.length <= 1}
              style={{ minWidth: 130 }} options={draftBrands.map(value => ({ value, label: getBrandLabel(value) }))}
            />
          </Form.Item>
          <Form.Item label={t('colStoreIdName')}>
            <Select
              aria-label={t('colStoreIdName')} placeholder={t('selectStore')} value={draftStore?.storeCode}
              onChange={handleStoreChange} showSearch optionFilterProp="label" style={{ minWidth: 200 }}
              options={draftGroupStores.map(item => ({ value: item.storeCode, label: `${item.storeName}（${item.storeCode}）` }))}
            />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" htmlType="submit" icon={<SearchOutlined />} disabled={!draftStore || !draftBrand}>{t('search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {!appliedStore || !appliedBrand ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('noBrand')} />
      ) : unavailable ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={score.message || t('businessNotEnabled')} />
      ) : (
        <>
          <div className="merchant-ledger-stats merchant-score-stats" key={statsKey}>
            <div className="merchant-ledger-stat merchant-ledger-stat--brand">
              <span>{t('weightScore')}</span>
              <b aria-busy={score.loading}>
                {score.loading ? <Spin size="small" /> : current?.totalScore != null
                  ? <AnimatedNumber value={current.totalScore} decimals={2} /> : '--'}
              </b>
            </div>
            <div className="merchant-ledger-stat merchant-score-stat--info">
              <span>{t('regionRank')}</span>
              <b aria-busy={score.loading}>
                {score.loading ? <Spin size="small" /> : current?.regionRank != null
                  ? <AnimatedNumber value={current.regionRank} /> : '--'}
              </b>
            </div>
            <div className="merchant-ledger-stat merchant-score-stat--purple">
              <span>{t('rankTrend')}</span>
              <b>
                {rankTrend == null ? '--' : merchantRankTrendText(rankTrend)}
                {rankTrend != null && rankTrend !== 0 && (rankTrend > 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />)}
              </b>
            </div>
          </div>
          {score.failed ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('loadFailed')}>
              <Button type="primary" onClick={score.retry}>{t('retry')}</Button>
            </Empty>
          ) : (
            <Table<ScoreRuleRow>
              rowKey={row => row.rule.id}
              loading={score.loading}
              columns={applyConfig(columns)}
              dataSource={ruleRows}
              scroll={{ x: 860 }}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('noData')} /> }}
              pagination={{
                current: page,
                pageSize: size,
                total: ruleRows.length,
                showSizeChanger: true,
                showQuickJumper: true,
                pageSizeOptions: ['10', '20', '50', '100'],
                showTotal: count => t('total', { count }),
                onChange: (nextPage, nextSize) => {
                  setPage(nextSize !== size ? 1 : nextPage)
                  setSize(nextSize)
                },
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

export default function ScoreDetail() {
  const { t } = useTranslation('merchantPromotion')
  const { stores, loading, error, retry } = useMerchantSession()

  if (loading) {
    return <div className="merchant-promotion-gate"><Spin size="small" /> {t('loadingStores')}</div>
  }
  if (error) {
    return <Alert type="error" showIcon message={error} action={<Button size="small" onClick={retry}>{t('retry')}</Button>} />
  }
  if (stores.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('noStores')} />
  }
  return <ScoreDetailContent />
}
