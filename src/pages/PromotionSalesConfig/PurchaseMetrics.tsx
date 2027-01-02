/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Select, Spin, Tag } from 'antd'
import { EyeInvisibleOutlined, EyeOutlined, GiftOutlined, LineChartOutlined, SearchOutlined, TrophyOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import AnimatedNumber from '@/components/AnimatedNumber'
import BrandTag from '@/components/BrandTag'
import HelpPopover from '@/components/HelpPopover'
import { fetchFinAccountBalance, type FinAccountBalance } from '@/api/finance'
import { fetchGiftBrandSummary, type GiftAvailableSummary } from '@/api/gift'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import { useMerchantPromotionScore } from '@/pages/_shared/ad-promotion/useMerchantPromotionScore'
import { type MerchantBusinessType } from '@/pages/_shared/ad-promotion/merchantPromotionContext'
import { isMerchantAccount, ledgerBrandOptions, ledgerGroupOptions } from './ledgerScope'
import './PurchaseMetrics.css'

/** 帳戶狀態色與文案复用「賬戶餘額」菜單同一套 i18n，不另造譯名 */
const ACCOUNT_STATUS: Record<string, { key: string; color: string }> = {
  normal: { key: 'statusNormal', color: 'success' },
  frozen: { key: 'statusFrozen', color: 'error' },
  mergeFrozen: { key: 'statusMergeFrozen', color: 'warning' },
  cancelled: { key: 'statusCancelled', color: 'default' },
}

/** 單個品牌的指標快照：推廣金隨集團+品牌錢包；贈送隨所選門店（按品牌+頻道切片） */
interface BrandMetrics {
  balance: FinAccountBalance | null
  balanceLoading: boolean
  giftDelivery: GiftAvailableSummary | null
  giftGroupBuy: GiftAvailableSummary | null
  giftLoading: boolean
}

const emptyMetrics = (loading: boolean): BrandMetrics => ({
  balance: null, balanceLoading: loading, giftDelivery: null, giftGroupBuy: null, giftLoading: loading,
})

/**
 * 單品牌權重分塊：門店提交查詢後按品牌各掛一個評分 hook（hook 不能條件調用，故拆子組件按品牌掛載）。
 * 品牌順序與推廣金卡一致（BRAND_OPTIONS：mFood 在前）；業務頻道跟隨頁內購買 Tab；
 * 區域排名只展示名次不展示總數；失敗「--」＋重試，業務未開通如實提示，不偽造 0 分。
 * masked 由推广资产模块的脱敏开关下传：分数与名次同属经营数字，必须一起盖住。
 */
function StoreBrandScore({ storeCode, brand, businessType, masked }: { storeCode: string; brand: string; businessType: MerchantBusinessType; masked: boolean }) {
  const { t } = useTranslation('merchantPromotion')
  const navigate = useNavigate()
  const score = useMerchantPromotionScore({ brand, businessType, storeCode, enabled: true })
  const current = score.snapshot.stores.find(item => item.storeCode === storeCode)
  const scoreReady = !score.loading && !score.failed && score.businessEnabled && !!current
  const scoreUrl = `/promotion-sales-config/score?${new URLSearchParams({
    storeCode, brand, biz: businessType === 2 ? 'groupBuy' : 'delivery',
  }).toString()}`
  return (
    <div className="merchant-score-strip__brand">
      <BrandTag value={brand} />
      <div className="merchant-score-strip__metric">
        <span><LineChartOutlined /> {t('weightScore')}</span>
        <b aria-busy={score.loading}>
          {score.loading ? <Spin size="small" /> : scoreReady && current
            ? (masked ? '******' : <AnimatedNumber value={current.totalScore ?? 0} decimals={2} />) : '--'}
        </b>
      </div>
      <div className="merchant-score-strip__metric">
        <span><TrophyOutlined /> {t('regionRank')}</span>
        <b aria-busy={score.loading}>
          {score.loading ? <Spin size="small" /> : scoreReady && current?.regionRank != null
            ? (masked ? '******' : <AnimatedNumber value={current.regionRank} />) : '--'}
        </b>
      </div>
      {!score.loading && !score.failed && !score.businessEnabled && (
        <span className="merchant-score-strip__hint">{score.message || t('businessNotEnabled')}</span>
      )}
      <Button type="link" size="small" onClick={score.failed ? score.retry : () => navigate(scoreUrl)}>
        {score.failed ? t('retry') : t('viewScoreDetail')}
      </Button>
    </div>
  )
}

/**
 * 門店推廣（購買入口）頂部推廣資產模塊。
 *
 * 商家帳號按集團新增、僅門店數據權限不同；平台側集團員工可能擁有多個集團的數據權限，
 * 因此模塊頂部先明確「看哪個集團、哪個門店」，再展示指標——
 *  - 集團選擇器：商家帳號（sessionType=merchant）單集團禁用不可選；平台會話可選，
 *    選項一律從後端按數據權限收斂的門店列表派生，只能選到授權範圍內的集團；
 *  - 門店選擇器＋查詢按鈕：切店只改草稿，點「查詢」才提交——贈送與權重分按提交門店更新，
 *    避免每切一次門店就打一輪請求；推廣金是集團品牌錢包，不隨門店變化；
 *  - 虛擬推廣金按所選集團的品牌（mFood／閃蜂，順序與明細頁一致）分卡，錢包口徑與
 *    「財務結算系統 > 賬戶餘額」一致；可用贈送為所選門店下所有廣告贈送合計，
 *    再分外賣到家／團購到店兩行（後端 /gifts/available-summary-brand 帶 storeId 收斂）；
 *  - 權重分按提交門店直顯各品牌分數與區域排名（只展示名次）。
 * 接口失敗一律「--」＋重試，不偽造零。購買動線（Tab 資格、卡片排序、選購與訂單入口）不受本模塊影響。
 */
export default function PurchaseMetrics({ businessType }: { businessType: MerchantBusinessType }) {
  const { t } = useTranslation('merchantPromotion')
  const { t: ta } = useTranslation('accountBalance')
  const { t: tad } = useTranslation('adSales')
  const navigate = useNavigate()
  const { stores, storeCode: sessionStoreCode, groupCode: sessionGroupCode } = useMerchantSession()
  const merchantAccount = isMerchantAccount()
  /**
   * 脱敏开关：开启后本模块全部数字（两品牌虚拟推广金、可用赠送两频道、权重分与区域排名）显示 ******。
   * 只改展示不拦取数、不影响明细深链与购买动线；加载中仍给加载指示、无数据仍给 --，
   * 不把「没有数据」伪装成「已隐藏」。默认不脱敏、不持久化，避免上次的隐藏状态被带到下次演示。
   */
  const [masked, setMasked] = useState(false)

  // ── 集團＋門店選擇（本地快照，不寫會話 URL，避免干擾購買動線的門店資格判定） ──
  const groupOptions = useMemo(() => ledgerGroupOptions(stores), [stores])
  const [pickGroup, setPickGroup] = useState<string>()
  const [pickStoreCode, setPickStoreCode] = useState<string>()
  const [submittedStoreCode, setSubmittedStoreCode] = useState<string>()
  // 生效集團：用戶選擇優先（需在授權選項內），其次會話當前集團，最後回落首個授權集團
  const effectiveGroup = pickGroup && groupOptions.some(option => option.value === pickGroup)
    ? pickGroup
    : sessionGroupCode && groupOptions.some(option => option.value === sessionGroupCode)
      ? sessionGroupCode
      : groupOptions[0]?.value ?? ''
  const groupStores = useMemo(() => stores.filter(store => store.groupCode === effectiveGroup), [effectiveGroup, stores])
  // 生效門店（已提交口徑）：提交值優先，其次會話當前門店（需屬所選集團），最後回落集團首個門店
  const effectiveStoreCode = submittedStoreCode && groupStores.some(store => store.storeCode === submittedStoreCode)
    ? submittedStoreCode
    : sessionStoreCode && groupStores.some(store => store.storeCode === sessionStoreCode)
      ? sessionStoreCode
      : groupStores[0]?.storeCode ?? ''
  const submittedStore = groupStores.find(store => store.storeCode === effectiveStoreCode) ?? null
  // 下拉顯示草稿優先：切店未查詢時下拉停留在草稿值，指標仍按已提交門店展示
  const storeSelectValue = pickStoreCode ?? effectiveStoreCode
  const storeOptions = groupStores.map(store => ({ value: store.storeCode, label: `${store.storeName}（${store.storeCode}）` }))

  const handleGroupChange = (value: string) => {
    setPickGroup(value)
    setPickStoreCode(undefined)
    setSubmittedStoreCode(undefined)
  }
  const handleStoreQuery = () => {
    if (!storeSelectValue) return
    setSubmittedStoreCode(storeSelectValue)
    setPickStoreCode(undefined)
  }

  // 品牌並集：所選集團下門店的品牌（按 BRAND_OPTIONS 順序，mFood 在前），與明細頁同一套解析
  const brands = useMemo(() => ledgerBrandOptions(groupStores), [groupStores])
  const brandsKey = brands.join(',')

  const [metrics, setMetrics] = useState<Record<string, BrandMetrics>>({})
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision(value => value + 1), [])

  // 推廣金：集團+品牌錢包維度，只隨集團/重試變化，不隨門店查詢變化
  useEffect(() => {
    let active = true
    if (!effectiveGroup || brands.length === 0) { setMetrics({}); return }
    setMetrics(prev => Object.fromEntries(brands.map(brand => [brand, { ...(prev[brand] ?? emptyMetrics(false)), balanceLoading: true }])))
    brands.forEach(brand => {
      void fetchFinAccountBalance(effectiveGroup, brand).then(balance => {
        if (!active) return
        setMetrics(prev => ({ ...prev, [brand]: { ...(prev[brand] ?? emptyMetrics(false)), balance, balanceLoading: false } }))
      }).catch(() => {
        if (active) setMetrics(prev => ({ ...prev, [brand]: { ...(prev[brand] ?? emptyMetrics(false)), balance: null, balanceLoading: false } }))
      })
    })
    return () => { active = false }
    // brandsKey 是品牌並集的穩定快照，避免 stores 引用變化引發重複取數
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandsKey, effectiveGroup, revision])

  // 可用贈送：門店維度（贈送發放到門店），隨集團＋提交門店＋重試變化
  useEffect(() => {
    let active = true
    if (!effectiveGroup || brands.length === 0) return
    if (!submittedStore) {
      setMetrics(prev => Object.fromEntries(brands.map(brand => [brand, { ...(prev[brand] ?? emptyMetrics(false)), giftDelivery: null, giftGroupBuy: null, giftLoading: false }])))
      return
    }
    setMetrics(prev => Object.fromEntries(brands.map(brand => [brand, { ...(prev[brand] ?? emptyMetrics(false)), giftLoading: true }])))
    brands.forEach(brand => {
      void Promise.all([
        fetchGiftBrandSummary(effectiveGroup, brand, 1, submittedStore.id),
        fetchGiftBrandSummary(effectiveGroup, brand, 2, submittedStore.id),
      ]).then(([giftDelivery, giftGroupBuy]) => {
        if (!active) return
        setMetrics(prev => ({ ...prev, [brand]: { ...(prev[brand] ?? emptyMetrics(false)), giftDelivery, giftGroupBuy, giftLoading: false } }))
      }).catch(() => {
        if (active) setMetrics(prev => ({ ...prev, [brand]: { ...(prev[brand] ?? emptyMetrics(false)), giftDelivery: null, giftGroupBuy: null, giftLoading: false } }))
      })
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandsKey, effectiveGroup, submittedStore?.id, revision])

  /** 推廣金明細深鏈：顯式帶集團+品牌，明細頁讀 URL 參數定位對應錢包（不帶門店篩選，錢包流水默認全門店） */
  const creditsUrl = (brand: string) =>
    `/promotion-sales-config/credits?${new URLSearchParams({ groupCode: effectiveGroup, walletBrand: brand }).toString()}`
  /** 贈送明細深鏈：門店維度，帶已提交門店與業務頻道，落到獨立贈送菜單 */
  const giftLedgerUrl = () => {
    const params = new URLSearchParams()
    if (effectiveStoreCode) params.set('storeCode', effectiveStoreCode)
    params.set('biz', businessType === 2 ? 'groupBuy' : 'delivery')
    return `/promotion-sales-config/gift-ledger?${params.toString()}`
  }

  /** 贈送行數值：天數與曝光分列不跨單位相加；兩項都為 0 顯示 0，只顯示非零項，不拿 0 充數 */
  const giftValue = (summary: GiftAvailableSummary | null, data: BrandMetrics) => {
    if (data.giftLoading) return <Spin size="small" />
    if (summary == null) return '--'
    // 0 也是数字，脱敏时同样盖住，否则从「0 天」仍能读出额度状况
    if (masked) return '******'
    if (summary.totalDays <= 0 && summary.totalExposures <= 0) return <AnimatedNumber value={0} />
    return (
      <span className="merchant-brand-card__dual">
        {summary.totalDays > 0 && <AnimatedNumber value={summary.totalDays} suffix={t('dayUnit')} />}
        {summary.totalDays > 0 && summary.totalExposures > 0 && <span className="merchant-brand-card__divider">·</span>}
        {summary.totalExposures > 0 && <AnimatedNumber value={summary.totalExposures} suffix={t('exposureUnit')} />}
      </span>
    )
  }

  // 權重分品牌順序與推廣金卡一致（mFood 在前），不跟門店 brand 字串原始順序
  const scoreBrands = submittedStore ? ledgerBrandOptions([submittedStore]) : []

  return (
    <section className="merchant-purchase-metrics" aria-label={t('purchaseMetricsTitle')}>
      <div className="merchant-purchase-metrics__head">
        <h3>{t('purchaseMetricsTitle')}</h3>
        <span className="merchant-purchase-metrics__desc">{t('purchaseMetricsDesc')}</span>
        <HelpPopover title={t('brandMetricsHelpTitle')} content={t('brandMetricsHelp')} ariaLabel={t('brandMetricsHelpTitle')} />
        {/* 脱敏开关：只改展示不拦取数，开启后本模块全部经营数字显示 ****** */}
        <Button
          size="small"
          className="merchant-purchase-metrics__mask"
          icon={masked ? <EyeInvisibleOutlined /> : <EyeOutlined />}
          aria-pressed={masked}
          onClick={() => setMasked(prev => !prev)}
        >
          {masked ? t('showAmounts') : t('maskAmounts')}
        </Button>
      </div>
      {/* 集團＋門店選擇：商家帳號集團禁用（單集團），平台會話可選授權集團；切店只改草稿，點查詢才更新贈送與權重分 */}
      <div className="merchant-purchase-metrics__scope">
        <Select
          aria-label={t('group')} placeholder={t('selectGroup')}
          value={effectiveGroup || undefined}
          onChange={handleGroupChange}
          disabled={merchantAccount || groupOptions.length <= 1}
          options={groupOptions}
          style={{ minWidth: 200 }}
        />
        <Select
          showSearch optionFilterProp="label"
          aria-label={t('store')} placeholder={t('selectStore')}
          value={storeSelectValue || undefined}
          onChange={setPickStoreCode}
          options={storeOptions}
          style={{ minWidth: 220 }}
        />
        <Button type="primary" icon={<SearchOutlined />} disabled={!storeSelectValue} onClick={handleStoreQuery}>
          {t('search')}
        </Button>
      </div>
      <div className="merchant-brand-grid" key={`brands:${brandsKey}:${effectiveGroup}:${revision}`}>
        {brands.map(brand => {
          const data = metrics[brand] ?? emptyMetrics(true)
          const balanceFailed = !data.balanceLoading && data.balance == null
          const giftFailed = !data.giftLoading && (data.giftDelivery == null || data.giftGroupBuy == null)
          const statusMeta = data.balance?.status ? ACCOUNT_STATUS[data.balance.status] : undefined
          return (
            <div className="merchant-brand-card" key={brand}>
              <div className="merchant-brand-card__head">
                <BrandTag value={brand} />
                {statusMeta && <Tag color={statusMeta.color}>{ta(statusMeta.key)}</Tag>}
                {(balanceFailed || giftFailed) && <Button type="link" size="small" className="merchant-brand-card__retry" onClick={retry}>{t('retry')}</Button>}
              </div>
              <div className="merchant-brand-card__row">
                <span className="merchant-brand-card__label">{t('virtualPromo')}（{t('giftIncluded')}）</span>
                {/* 商家端不展示幣種單位，只留千分位+兩位小數 */}
                <span className="merchant-brand-card__value merchant-brand-card__value--brand" aria-busy={data.balanceLoading}>
                  {data.balanceLoading ? <Spin size="small" /> : data.balance == null ? '--'
                    : masked ? '******'
                    : <AnimatedNumber value={Number(data.balance.virtualBalance ?? 0)} decimals={2} />}
                </span>
              </div>
              <div className="merchant-brand-card__row">
                <span className="merchant-brand-card__label"><GiftOutlined /> {t('availableGift')} · {tad('deliveryTab')}</span>
                <span className="merchant-brand-card__value" aria-busy={data.giftLoading}>{giftValue(data.giftDelivery, data)}</span>
              </div>
              <div className="merchant-brand-card__row">
                <span className="merchant-brand-card__label"><GiftOutlined /> {t('availableGift')} · {tad('groupBuyTab')}</span>
                <span className="merchant-brand-card__value" aria-busy={data.giftLoading}>{giftValue(data.giftGroupBuy, data)}</span>
              </div>
              {/* 口徑備註與明細入口並排：左側兩行備註（贈送隨門店/推廣金隨集團），右側兩個明細字段 */}
              <div className="merchant-brand-card__foot">
                <div className="merchant-brand-card__note">
                  <span>{t('giftScopeHintGift')}</span>
                  <span>{t('giftScopeHintCredits')}</span>
                </div>
                <div className="merchant-brand-card__links">
                  <Button type="link" size="small" onClick={() => navigate(creditsUrl(brand))}>{t('balanceTab')}</Button>
                  <Button type="link" size="small" onClick={() => navigate(giftLedgerUrl())}>{t('giftTab')}</Button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {/* 權重分按已提交門店直顯各品牌分數與名次，不再單獨選店；頻道跟隨頁內購買 Tab */}
      <div className="merchant-score-strip">
        <div className="merchant-score-strip__head">
          <span className="merchant-score-strip__title"><LineChartOutlined /> {t('weightScore')}</span>
          {submittedStore && (
            <span className="merchant-score-strip__context">{submittedStore.storeName}（{submittedStore.storeCode}）</span>
          )}
        </div>
        <div className="merchant-score-strip__result">
          {!submittedStore || scoreBrands.length === 0 ? (
            <span className="merchant-score-strip__hint">{t('scoreStoreHint')}</span>
          ) : (
            scoreBrands.map(brand => (
              <StoreBrandScore key={`${effectiveStoreCode}:${brand}:${businessType}`} storeCode={effectiveStoreCode} brand={brand} businessType={businessType} masked={masked} />
            ))
          )}
        </div>
      </div>
    </section>
  )
}