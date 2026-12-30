/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 非无敌星星类型的选购动线（第 3 批）
 *
 * 统一外壳：選門店 → 選範圍 → 確認 → 完成。四种类型共用同一套步骤与视觉，
 * 只在「選範圍」一步按类型分派，避免每类广告各长一套流程、商家每换一个广告就要重新学习。
 *
 * 各类型的真实契约差异（均已核对 @/api/adPromotion）：
 * - 盤活復蘇：按「商圈 × 日期」售卖，价格取库存接口的 dailyPrice；
 * - 新店廣告：按天售卖且由贈送天數全額抵扣（實付 0），库存接口只回贈送餘額、不回逐日格子；
 * - 人氣商家：按「皮膚 × 日期」售卖，**库存接口的 algoId 传的是定價配置ID**（历史契约），
 *   因此必须先用算法ID查出启用中的定价，再拿定价ID查库存与下单；
 * - 金字招牌：按「標籤 × 日期」售卖，标签带资格校验（qualified），未达资格的标签不可选。
 *
 * 时段推荐使用 MerchantTimeSlotBuy 独立界面，读取真实定价及已购时段；
 * 界面确认前只展示选购草稿，不执行扣款。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Spin, message } from 'antd'
import { useTranslation } from 'react-i18next'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import dayjs from 'dayjs'
import type { StoreItem } from '@/api/store'
import { fetchFinAccountBalance } from '@/api/finance'
import {
  fetchAdReviveInventory,
  placeAdReviveOrder,
  fetchAdNewStoreInventory,
  placeAdNewStoreOrder,
  fetchAdHotPricingList,
  fetchAdHotInventory,
  placeAdHotOrder,
  fetchAdSignboardInventory,
  fetchAdSignboardPricingList,
  placeAdSignboardOrder,
  setAdSalesListContext,
  type AdAlgorithm,
  type AdReviveInventoryCell,
  type AdHotInventoryCell,
  type AdSignboardLabelPrice,
  type AdSignboardInventoryCell,
} from '@/api/adPromotion'
import { AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import AdPromotionBalanceNote from '../_shared/ad-promotion/AdPromotionBalanceNote'
import { formatAdNumber } from '../_shared/ad-promotion/adCurrency'
import { useMerchant } from './merchantContext'
import { adBusinessChannel, adIdSuffix, adTypeName } from './adCatalog'
import { MerchantAdChoice, MerchantAdPreview } from './AdExampleBanner'
import MerchantBottomSheet from './MerchantBottomSheet'
import AdRefundNotice from '../_shared/ad-promotion/AdRefundNotice'
import MerchantReviveBuy from './MerchantReviveBuy'
import MerchantTrafficBuy from './MerchantTrafficBuy'
import MerchantTimeSlotBuy from './MerchantTimeSlotBuy'
import MerchantNewStoreBuy from './MerchantNewStoreBuy'
import MerchantGoldenSignboardBuy from './MerchantGoldenSignboardBuy'
import MerchantPopularBuy from './MerchantPopularBuy'
import MerchantPopularBuyGb from './MerchantPopularBuyGb'
import { readCurrentStore } from './MerchantStorePicker'
import { showMerchantPurchaseSuccess, type MerchantPurchaseOrder, type MobileNavApi, type MerchantScreen } from './nav'

/** 步骤：直接展示当前门店的可购内容；不再出现选店步骤 */

/** 可选日期窗口：与后台 ROLLING_WINDOW_DAYS 同口径（今天起 12 天） */
const WINDOW_DAYS = 12

/** 日期窗口（含今天） */
function dateWindow(): string[] {
  const today = dayjs()
  return Array.from({ length: WINDOW_DAYS }, (_, i) => today.add(i, 'day').format('YYYY-MM-DD'))
}

/** 日期展示：週幾 + 月/日 */
function dateLabel(date: string): { week: string; day: string } {
  const d = dayjs(date)
  const week = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'][d.day()]
  return { week, day: d.format('MM/DD') }
}

function formatMop(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 選中的格子：不同类型只用到的字段不同，统一成一个松散结构便于汇总 */
interface Chosen {
  bizDate: string
  /** 復蘇：商圈；人氣：皮膚名；招牌：標籤 */
  variant?: string
  /** 單價（新店為 0，由贈送天數抵扣） */
  price: number
  /** 招牌：場景 */
  scenario?: string | null
}

interface MerchantBuyProps {
  algoType: number
  algoId: number
  /** 保留给后续“方案名”展示；按用户要求卡片不展示几号位，本页暂不使用 */
  algoName: string
  algorithms?: AdAlgorithm[]
  /** 后端展示频道（RecommendChannel）：外卖到家=2、团购到店=4 */
  channel: number
  /** 人气商家等独立定价类型使用，避免把定价 ID 与算法 ID 混用 */
  pricingId?: number
  /** 推广对象（批次 4）：团购频道下门店/商品下传，同层同维度与星星商品页一致；外卖不传保持旧行为。 */
  target?: 'store' | 'product'
  nav: MobileNavApi<MerchantScreen>
}

/** 按广告类型分发购买页；盘活复苏使用独立多定价购买动线 */
export default function MerchantBuy(props: MerchantBuyProps) {
  if (props.algoType === AlgorithmType.HOT_REVIVE_AD) return <MerchantReviveBuy {...props} />
  if (props.algoType === AlgorithmType.TRAFFIC_AD) return <MerchantTrafficBuy key={`${props.channel}:${props.target ?? 'store'}`} {...props} />
  if (props.algoType === AlgorithmType.TIME_SLOT_AD) return <MerchantTimeSlotBuy {...props} />
  if (props.algoType === AlgorithmType.NEW_STORE_AD) return <MerchantNewStoreBuy key={`${props.channel}:${props.algoId}`} {...props} />
  if (props.algoType === AlgorithmType.GOLDEN_SIGNBOARD) return <MerchantGoldenSignboardBuy key={`${props.channel}:${props.algoId}`} {...props} />
  // 人氣商家兩個商戶通各自一份獨立實現（2026-12-26 用戶要求）：團購到店走 Gb 副本，與到家動線互不耦合
  if (props.algoType === AlgorithmType.POPULAR_MERCHANT_KA) {
    return props.channel === RecommendChannel.GROUP_BUY
      ? <MerchantPopularBuyGb key={`gb-${props.channel}:${props.pricingId ?? props.algoId}`} {...props} />
      : <MerchantPopularBuy key={`${props.channel}:${props.pricingId ?? props.algoId}`} {...props} />
  }
  return <MerchantGenericBuy key={`${props.algoType}:${props.channel}:${props.algoId}`} {...props} />
}

function MerchantGenericBuy(props: MerchantBuyProps) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const { algoType, algoId, channel, nav } = props
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [pricingKeyword, setPricingKeyword] = useState('')
  const [pendingAlgoId, setPendingAlgoId] = useState<number | null>(null)
  const { brand, store: contextStore, adCatalog } = useMerchant()
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const displayChannel = channel === 4 ? 2 : 1

  // 商家端取價一律走「可售」口徑：已停售的廣告不應在 APP 出現（服務端按卡片級總開關過濾）
  useEffect(() => {
    setAdSalesListContext({ salesChannel: channel === 4 ? 2 : 1 })
    return () => setAdSalesListContext(null)
  }, [channel])

  const [store] = useState<StoreItem | null>(() => readCurrentStore() ?? contextStore)

  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [pricingExampleImg, setPricingExampleImg] = useState<string | null | undefined>(undefined)
  const [pricingReady, setPricingReady] = useState(false)
  // 兼容人氣（AdPricingHot）與金字招牌（AdPricingSignboard）兩類定價：cancelFeeTiers 允許 null。
  const [pricingDisplay, setPricingDisplay] = useState<{ id?: number; pricingNo?: string | null; channel?: number; adName?: string; refundEnabled?: number; cancelFeeTiers?: string | null } | null>(null)
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [balance, setBalance] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  /** 各类型的库存原始数据 */
  const [reviveCells, setReviveCells] = useState<AdReviveInventoryCell[]>([])
  const [hotCells, setHotCells] = useState<AdHotInventoryCell[]>([])
  const [signLabels, setSignLabels] = useState<AdSignboardLabelPrice[]>([])
  const [signCells, setSignCells] = useState<AdSignboardInventoryCell[]>([])
  const [giftDays, setGiftDays] = useState(0)
  /** 人氣：当前选中的皮膚（不选时默认第一套，避免日期全部不可选） */
  const [skin, setSkin] = useState('')
  /** 招牌：当前选中的標籤（含場景） */
  const [labelPick, setLabelPick] = useState<{ labelType: string; scenario?: string | null } | null>(null)

  const dates = useMemo(() => dateWindow(), [])
  const typeName = adTypeName(algoType)
  // 复用首页已加载的可售方案，仅切换界面选择，不另建取价或资格判定口径。
  const algorithms = props.algorithms ?? []
  const selectedAlgorithm = algorithms.find(item => item.id === algoId)
  const planName = selectedAlgorithm?.algoName || props.algoName || typeName
  const visibleAlgorithms = algorithms.filter(item => !pricingKeyword.trim()
    || (item.id === algoId ? pricingDisplay?.adName || item.algoName : item.algoName)
      .toLowerCase().includes(pricingKeyword.trim().toLowerCase()))

  const applyAlgorithm = (id: number) => {
    setChosen([])
    setSkin('')
    setLabelPick(null)
    setSelectorOpen(false)
    setPendingAlgoId(null)
    // 换方案时重建该购买页，避免上一方案尚未完成的请求覆盖新方案界面。
    nav.replace({ key: 'buy', algoType, algoId: id, algoName: props.algoName, channel, algorithms })
  }
  const handleSelectAlgorithm = (id: number) => {
    if (id === algoId) { setSelectorOpen(false); return }
    if (chosen.length > 0) { setSelectorOpen(false); setPendingAlgoId(id); return }
    applyAlgorithm(id)
  }
  const adPreview = (
    <MerchantAdPreview
      key={algoId}
      channel={displayChannel}
      algoType={algoType}
      brand={backendBrand}
      exampleImg={pricingReady ? pricingExampleImg : undefined}
      name={pricingDisplay?.adName || planName}
      pricingNo={pricingDisplay?.pricingNo}
      businessChannel={adBusinessChannel(pricingDisplay ?? selectedAlgorithm ?? { channel })}
      onOpenPlans={algorithms.length > 1 ? () => setSelectorOpen(true) : undefined}
    />
  )
  const planSelector = (
    <>
      <MerchantBottomSheet open={selectorOpen} title="選擇推廣" onClose={() => setSelectorOpen(false)}>
        <input className="ap-revive-search" value={pricingKeyword}
          onChange={event => setPricingKeyword(event.target.value)} placeholder="搜索推廣" />
        <div className="ap-revive-options">
          {visibleAlgorithms.map(item => (
            <button key={item.id} type="button"
              className={`ap-revive-option${item.id === algoId ? ' is-active' : ''}`}
              aria-pressed={item.id === algoId}
              onClick={() => item.id != null && handleSelectAlgorithm(item.id)}>
              <MerchantAdChoice name={item.id === algoId ? pricingDisplay?.adName || item.algoName : item.algoName}
                              idSuffix={adIdSuffix(item.id === algoId && pricingDisplay ? pricingDisplay : item)}
                              businessChannel={adBusinessChannel(item.id === algoId && pricingDisplay ? pricingDisplay : item)}
                              selected={item.id === algoId} />
            </button>
          ))}
          {visibleAlgorithms.length === 0 && <div className="ap-empty-tip">沒有匹配的廣告方案</div>}
        </div>
      </MerchantBottomSheet>
      <MerchantBottomSheet open={pendingAlgoId != null} title="更換推廣？" onClose={() => setPendingAlgoId(null)}
        footer={<div className="ap-sheet-actions">
          <button type="button" className="ap-adcard-btn" onClick={() => setPendingAlgoId(null)}>取消</button>
          <button type="button" className="ap-adcard-btn is-primary" onClick={() => pendingAlgoId != null && applyAlgorithm(pendingAlgoId)}>確認更換</button>
        </div>}>
        <div className="ap-revive-confirm-text">更換推廣後，已選日期與結算信息將被清空。</div>
      </MerchantBottomSheet>
    </>
  )

  /* 余额：确认页展示，金额以后端扣款结果为准 */
  useEffect(() => {
    if (!store?.groupCode) { setBalance(null); return }
    let alive = true
    fetchFinAccountBalance(store.groupCode, backendBrand)
      .then((bal) => { if (alive) setBalance(bal ? Number(bal.virtualBalance) : null) })
      .catch(() => { if (alive) setBalance(null) })
    return () => { alive = false }
  }, [store?.groupCode, backendBrand])

  /** 拉取库存：按类型分派；人气需先把算法ID换成定价ID */
  const loadInventory = useCallback(async () => {
    if (!store) return
    setLoading(true)
    setFailed(false)
    setPricingExampleImg(undefined)
    setPricingReady(false)
    setPricingDisplay(null)
    setChosen([])
    try {
      if (algoType === AlgorithmType.HOT_REVIVE_AD) {
        const res = await fetchAdReviveInventory(algoId, store.storeCode, store.groupCode, channel)
        setReviveCells(res.cells ?? [])
      } else if (algoType === AlgorithmType.NEW_STORE_AD) {
        const res = await fetchAdNewStoreInventory(algoId, store.storeCode)
        setGiftDays(Number(res.remainingGiftDays ?? 0))
      } else if (algoType === AlgorithmType.POPULAR_MERCHANT_KA) {
        // 契约陷阱：人气库存接口的 algoId 实为定价配置ID
        const pricing = await fetchAdHotPricingList({ algoId, brand: backendBrand, channel, status: 1, page: 1, size: 200 })
        const currentPricing = pricing.records?.find(item => item.channel === channel && item.brand === backendBrand)
        const pricingId = currentPricing?.id
        setPricingExampleImg(currentPricing?.exampleImg)
        setPricingDisplay(currentPricing ?? null)
        if (!pricingId) throw new Error('NO_PRICING')
        const res = await fetchAdHotInventory(pricingId, store.storeCode, store.groupCode)
        setHotCells(res.cells ?? [])
      } else if (algoType === AlgorithmType.GOLDEN_SIGNBOARD) {
        const pricing = await fetchAdSignboardPricingList({
          algoId, brand: backendBrand, status: 1, page: 1, size: 200,
        })
        const currentPricing = pricing.records?.find(item => item.channel === channel && item.brand === backendBrand)
        if (!currentPricing?.id) throw new Error('NO_PRICING')
        setPricingExampleImg(currentPricing?.exampleImg)
        setPricingDisplay(currentPricing ?? null)
        const res = await fetchAdSignboardInventory(algoId, store.storeCode, store.groupCode, channel, currentPricing.id)
        setSignLabels(res.labels ?? [])
        setSignCells(res.cells ?? [])
      }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
      setPricingReady(true)
    }
  }, [algoType, algoId, backendBrand, channel, store])

  useEffect(() => {
    loadInventory()
  }, [loadInventory])

  /* ── 可选维度 ───────────────────────────────────────────── */

  /** 復蘇：门店所属商圈即唯一售卖维度 */
  const reviveRegion = store?.region ?? null

  /** 人氣：去重皮肤名 */
  const hotSkins = useMemo(
    () => [...new Set(hotCells.map((c) => c.skinName))],
    [hotCells],
  )

  /** 招牌：仅展示已达资格的标签 */
  const signLabelOptions = useMemo(
    () => signLabels.filter((l) => l.enabled === 1 || l.enabled === true)
      .filter((l) => l.qualified !== false),
    [signLabels],
  )

  const toggle = (cell: Chosen) => {
    const key = `${cell.bizDate}|${cell.variant ?? ''}|${cell.scenario ?? ''}`
    setChosen((prev) => {
      const exists = prev.some((c) => `${c.bizDate}|${c.variant ?? ''}|${c.scenario ?? ''}` === key)
      return exists
        ? prev.filter((c) => `${c.bizDate}|${c.variant ?? ''}|${c.scenario ?? ''}` !== key)
        : [...prev, cell]
    })
  }

  const isChosen = (cell: Chosen) => {
    const key = `${cell.bizDate}|${cell.variant ?? ''}|${cell.scenario ?? ''}`
    return chosen.some((c) => `${c.bizDate}|${c.variant ?? ''}|${c.scenario ?? ''}` === key)
  }

  const total = useMemo(() => chosen.reduce((sum, c) => sum + (c.price || 0), 0), [chosen])

  /* ── 提交 ───────────────────────────────────────────────── */

  const submit = async () => {
    if (!store || chosen.length === 0) return
    setSubmitting(true)
    try {
      let placedOrder: MerchantPurchaseOrder | undefined
      if (algoType === AlgorithmType.HOT_REVIVE_AD) {
        const order = await placeAdReviveOrder({
          algoId, groupCode: store.groupCode, storeCode: store.storeCode, channel,
          cells: chosen.map((c) => ({ bizDate: c.bizDate, region: Number(c.variant) })),
        })
        placedOrder = order
      } else if (algoType === AlgorithmType.NEW_STORE_AD) {
        const order = await placeAdNewStoreOrder({
          algoId, groupCode: store.groupCode, storeCode: store.storeCode,
          giftDays: chosen.length,
          cells: chosen.map((c) => ({ bizDate: c.bizDate })),
        })
        placedOrder = order
      } else if (algoType === AlgorithmType.POPULAR_MERCHANT_KA) {
        const pricingId = pricingDisplay?.id
        if (!pricingId) throw new Error('NO_PRICING')
        const order = await placeAdHotOrder({
          algoId: pricingId, groupCode: store.groupCode, storeCode: store.storeCode,
          cells: chosen.map((c) => ({ bizDate: c.bizDate, skinName: c.variant ?? '' })),
        })
        placedOrder = order
      } else if (algoType === AlgorithmType.GOLDEN_SIGNBOARD) {
        if (!pricingDisplay?.id) throw new Error('NO_PRICING')
        const order = await placeAdSignboardOrder({
          algoId, pricingId: pricingDisplay.id, groupCode: store.groupCode, storeCode: store.storeCode, channel,
          cells: chosen.map((c) => ({ bizDate: c.bizDate, labelType: c.variant ?? '', scenario: c.scenario ?? null })),
        })
        placedOrder = order
      }
      if (!placedOrder) throw new Error(t('merchantApp.purchaseOrderResultMissing'))
      setConfirmOpen(false)
      showMerchantPurchaseSuccess(nav, { order: placedOrder,
        returnTo: { key: 'buy', algoType, algoId, algoName: props.algoName, channel, algorithms: props.algorithms },
        storeName: store.storeName, planName: pricingDisplay?.adName || props.algoName,
        identifier: adIdSuffix(pricingDisplay ?? {}), catalogScope: adCatalog?.scope })
    } catch (err) {
      setConfirmOpen(false)
      message.error(err instanceof Error ? err.message : '下單失敗，請稍後重試')
    } finally {
      setSubmitting(false)
    }
  }

  /* ── 渲染 ───────────────────────────────────────────────── */

    if (!store) {
      return (
        <div className="ap-body">
          <div className="ap-empty">
            <div className="ap-empty-icon" aria-hidden="true">🏪</div>
            <div className="ap-empty-title">未找到當前門店</div>
            <div className="ap-empty-sub">請重新登入並選擇門店後再購買廣告</div>
          </div>
        </div>
      )
    }
    if (algoType === AlgorithmType.TRAFFIC_AD) {
      return (
        <div className="ap-body">
          <div className="ap-empty">
            <div className="ap-empty-icon" aria-hidden="true">📊</div>
            <div className="ap-empty-title">投流廣告購買頁面正在遷移</div>
            <div className="ap-empty-sub">後端已支持下單，APP 選購界面完成後即可購買</div>
          </div>
        </div>
      )
    }
    return (
      <>
      <div className="ap-body ap-ad-purchase">
        {adPreview}

        {loading ? (
          <div className="ap-empty-tip"><Spin /></div>
        ) : failed ? (
          <div className="ap-empty">
            <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
            <div className="ap-empty-title">庫存加載失敗</div>
            <div className="ap-empty-sub">可能尚未配置定價，或網絡/權限異常</div>
            <button type="button" className="ap-retry" onClick={loadInventory}>重新載入</button>
          </div>
        ) : (
          <>
            <section className="ap-traffic-section ap-ad-purchase-section" aria-label="投放安排">
              <div className="ap-ad-purchase-section-head">
                <div>
                  <div className="ap-traffic-section-title">投放安排</div>
                  <div className="ap-traffic-section-desc">選擇投放日期{algoType === AlgorithmType.POPULAR_MERCHANT_KA ? '與廣告皮膚' : algoType === AlgorithmType.GOLDEN_SIGNBOARD ? '與招牌標籤' : ''}</div>
                </div>
                <span className="ap-sec-sub">{store.storeName}</span>
              </div>
            {/* 人氣：先選皮膚 */}
            {algoType === AlgorithmType.POPULAR_MERCHANT_KA && (
              <div className="ap-buy-variants">
                {hotSkins.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`ap-buy-variant${(skin || hotSkins[0]) === s ? ' is-active' : ''}`}
                    aria-pressed={(skin || hotSkins[0]) === s}
                    onClick={() => setSkin(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {/* 招牌：先選標籤（僅展示已達資格的） */}
            {algoType === AlgorithmType.GOLDEN_SIGNBOARD && (
              <div className="ap-buy-variants">
                {signLabelOptions.map((label) => {
                  const key = `${label.labelType}|${label.scenario ?? ''}`
                  const active = labelPick
                    ? `${labelPick.labelType}|${labelPick.scenario ?? ''}` === key
                    : false
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`ap-buy-variant${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => setLabelPick({ labelType: label.labelType, scenario: label.scenario ?? null })}
                    >
                      {label.labelType}
                    </button>
                  )
                })}
              </div>
            )}

            {/* 新店：贈送天數提示 */}
            {algoType === AlgorithmType.NEW_STORE_AD && (
              <div className="ap-buy-hint">
                新店廣告由贈送天數全額抵扣，實付 MOP 0；當前可用 <b>{giftDays}</b> 天
              </div>
            )}

            <div className="ap-buy-grid">
              {dates.map((date) => {
                const { week, day } = dateLabel(date)
                let price = 0
                let soldOut = false
                let variant: string | undefined
                let scenario: string | null | undefined

                if (algoType === AlgorithmType.HOT_REVIVE_AD) {
                  // 盤活復蘇按商圈售卖；门店未配置商圈时无法定价，全部置为不可选
                  const cell = reviveRegion === null
                    ? undefined
                    : reviveCells.find((c) => c.bizDate === date && c.region === reviveRegion)
                  price = cell?.dailyPrice ?? 0
                  soldOut = !cell || cell.status === 'soldOut' || cell.remaining <= 0
                  variant = reviveRegion === null ? undefined : String(reviveRegion)
                } else if (algoType === AlgorithmType.NEW_STORE_AD) {
                  soldOut = giftDays <= 0
                } else if (algoType === AlgorithmType.POPULAR_MERCHANT_KA) {
                  const pickedSkin = skin || hotSkins[0]
                  const cell = pickedSkin
                    ? hotCells.find((c) => c.bizDate === date && c.skinName === pickedSkin)
                    : undefined
                  price = cell?.price ?? 0
                  soldOut = !cell || cell.status !== 'available'
                  variant = pickedSkin
                } else if (algoType === AlgorithmType.GOLDEN_SIGNBOARD) {
                  const pick = labelPick ?? (signLabelOptions[0]
                    ? { labelType: signLabelOptions[0].labelType, scenario: signLabelOptions[0].scenario ?? null }
                    : null)
                  const cell = pick
                    ? signCells.find((c) => c.bizDate === date
                        && c.labelType === pick.labelType
                        && (c.scenario ?? null) === (pick.scenario ?? null))
                    : undefined
                  price = cell?.pricePerDay ?? 0
                  soldOut = !cell || cell.status !== 'available'
                  variant = pick?.labelType
                  scenario = pick?.scenario ?? null
                }

                const cell: Chosen = { bizDate: date, variant, price, scenario }
                const active = isChosen(cell)
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={soldOut}
                    className={`ap-buy-date${active ? ' is-active' : ''}${soldOut ? ' is-disabled' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggle(cell)}
                  >
                    <span className="ap-buy-date-week">{week}</span>
                    <span className="ap-buy-date-day">{day}</span>
                    <span className="ap-buy-date-price">
                      {algoType === AlgorithmType.NEW_STORE_AD ? t('merchantApp.purchaseGiftTag') : price > 0 ? formatAdNumber(price, 0) : soldOut ? t('merchantApp.purchaseSoldOut') : '—'}
                    </span>
                    {active && <strong className="ap-traffic-tier-check" aria-hidden="true">✓</strong>}
                  </button>
                )
              })}
            </div>

            </section>
            <div className="ap-revive-bottom-bar">
              <div className="ap-revive-bottom-info">
                <div className="ap-revive-bottom-total">{chosen.length > 0 ? `MOP ${formatMop(total)}` : '--'}</div>
                <div className="ap-revive-bottom-sub">{chosen.length > 0 ? `已選 ${chosen.length} 天` : '請選擇投放日期'}</div>
              </div>
              <button type="button" className="ap-adcard-btn is-primary" disabled={chosen.length === 0} onClick={() => setConfirmOpen(true)}>
                {purchaseText.confirmOrder}
              </button>
            </div>
          </>
        )}

      </div>
        {planSelector}
        <MerchantBottomSheet
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          closeDisabled={submitting}
          title={purchaseText.confirmOrder}
        >
          <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseAdName')}</span><b>{planName}</b></div>
          <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseBizChannel')}</span><b>{adBusinessChannel(pricingDisplay ?? selectedAlgorithm ?? { channel })}</b></div>
          <div className="ap-buy-sheet-row"><span>廣告類型</span><b>{typeName}</b></div>
          <div className="ap-buy-sheet-row"><span>門店</span><b>{store?.storeName}</b></div>
          <div className="ap-buy-sheet-row"><span>投放數量</span><b>{chosen.length} 個</b></div>
          <div className="ap-buy-sheet-row">
            <span>應付金額</span>
            <b style={{ color: 'var(--brand)' }}>MOP {formatMop(total)}</b>
          </div>
          <AdPromotionBalanceNote amount={balance === null ? '--' : `MOP ${formatMop(balance)}`} />
          <AdRefundNotice variant="mobile" refundEnabled={pricingDisplay?.refundEnabled} cancelFeeTiers={pricingDisplay?.cancelFeeTiers} />
          <button
            type="button"
            className="ap-buy-submit"
            disabled={submitting}
            onClick={submit}
          >
            {submitting ? purchaseText.submitting : purchaseText.confirmPurchase}
          </button>
        </MerchantBottomSheet>
      </>
    )
}
