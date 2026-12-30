import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { Button, Card, Empty, Form, InputNumber, Modal, Radio, Select, Space, Tag, message } from 'antd'
import { ReloadOutlined, SearchOutlined, ShoppingCartOutlined, WalletOutlined } from '@ant-design/icons'
import { BIZ_CHANNEL } from '@/constants/bizChannel'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { StarTarget } from '@mftb/contracts/starAlgorithm'
import { fetchAdAlgorithms, placeAdTrafficOrder, type AdAlgorithm } from '@/api/adPromotion'
import { fetchCatalogGroups, searchWaterfallCatalog, type WaterfallCatalogItem } from '@/api/waterfallCatalog'
import { usePaymentRule } from '@/hooks/usePaymentRule'
import {
  type TrafficPackageTier,
  type TrafficChannelPricing,
  findLadderUnitPrice,
  calcCustomAmount,
} from './types'
import { loadTrafficChannelPricing } from '../_shared/ad-promotion/trafficPricing'
import AdRefundEntry from '../_shared/ad-promotion/AdRefundEntry'
import AdRefundNotice from '../_shared/ad-promotion/AdRefundNotice'
import { fetchStores, type StoreItem } from '@/api/store'
import { fetchGiftAvailableDays } from '@/api/gift'
import { fetchFinAccountBalance } from '@/api/finance'
import { UI_TO_BACKEND_BRAND, ALL_TRAFFIC_BIZ_CHANNELS } from '../_shared/ad-promotion/gridConstants'
import { GIFT_BUSINESS } from '../_shared/ad-promotion/adPromotionConstants'
import { MEAL_SLOT_KEYS, MEAL_SLOT_LABELS, getMealSlotWindow } from '../_shared/ad-promotion/mealSlotWindows'
import NoPricingOption from '../_shared/ad-promotion/components/NoPricingOption'
import { AdPurchaseDiscountBadge, AdPurchaseDiscountDate } from './components/pickerShared'

/** 投流廣告廣告類型標識（規則配置/贈送管理一致） */
const GIFT_AD_TYPE_TRAFFIC = 'traffic_ad'

/**
 * 開始推廣日期最遠可預約天數（相對今天）。
 * <p>
 * 預約過遠會讓定價、門店狀態與推廣金長期掛賬（且商家可能改主意），7 天足以覆蓋短期促銷排期，
 * 又不允許「明年才推」這種已經失去售賣意義的預約。改口徑只改這一個常量。
 */
const MAX_PROMO_START_OFFSET_DAYS = 7
const MIN_BOOKING_LEAD_MS = 60 * 60 * 1000
const TIME_STEP_MINUTES = 30

type TrafficDeliverySlot = 'business' | 'allday'
interface TrafficStartChoice { date: string; time: string }

function trafficBookingDateAvailable(date: string, now: number, slot: TrafficDeliverySlot, mainStart?: number): boolean {
  const day = dayjs(date)
  if (!day.isValid() || day.isBefore(dayjs(now), 'day')
    || day.isAfter(dayjs(now).add(MAX_PROMO_START_OFFSET_DAYS, 'day'), 'day')) return false
  return slot === 'allday' ? day.hour(23).minute(30).valueOf() > now + MIN_BOOKING_LEAD_MS
    : mainStart != null && day.startOf('day').add(mainStart, 'minute').valueOf() > now
}

function trafficBookingTimes(date: string, now: number): string[] {
  if (!date) return []
  return Array.from({ length: 24 * 60 / TIME_STEP_MINUTES }, (_, index) => {
    const minutes = index * TIME_STEP_MINUTES
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  }).filter(time => dayjs(`${date}T${time}`).valueOf() > now + MIN_BOOKING_LEAD_MS)
}

/** 日期与时刻仅作为弹层草稿，确定才保存；关闭不改变购买页的安排。 */
function TrafficTimingPicker({ dates, initial, slot, mainStart, mainPeriodText, now, onClose, onConfirm }: {
  dates: string[]; initial?: TrafficStartChoice; slot: TrafficDeliverySlot; mainStart?: number
  mainPeriodText: string | null; now: number; onClose: () => void; onConfirm: (choice: TrafficStartChoice) => void
}) {
  const { t } = useTranslation('adSales')
  const allDay = slot === 'allday'
  const [draft, setDraft] = useState<TrafficStartChoice>(() => {
    const cutoff = Date.now()
    const date = initial && trafficBookingDateAvailable(initial.date, cutoff, slot, mainStart)
      ? initial.date : dates.find(value => trafficBookingDateAvailable(value, cutoff, slot, mainStart)) ?? ''
    const times = allDay ? trafficBookingTimes(date, cutoff) : []
    return { date, time: initial && times.includes(initial.time) ? initial.time : times[0] ?? '' }
  })
  const times = useMemo(() => allDay ? trafficBookingTimes(draft.date, now) : [], [allDay, draft.date, now])
  const valid = trafficBookingDateAvailable(draft.date, now, slot, mainStart) && (!allDay || times.includes(draft.time))
  const handleDateChange = (date: string) => {
    const options = allDay ? trafficBookingTimes(date, Date.now()) : []
    setDraft(current => ({ date, time: options.includes(current.time) ? current.time : options[0] ?? '' }))
  }
  const handleConfirm = () => {
    const cutoff = Date.now()
    if (!trafficBookingDateAvailable(draft.date, cutoff, slot, mainStart)) {
      message.warning(allDay ? t('adSales:trafficTiming.dateExpired') : t('adSales:trafficTiming.businessExpired'))
      return
    }
    if (allDay && !trafficBookingTimes(draft.date, cutoff).includes(draft.time)) {
      message.warning(t('adSales:trafficTiming.timeTooSoon'))
      return
    }
    onConfirm({ date: draft.date, time: allDay ? draft.time : '' })
  }
  return <Modal open centered title={allDay ? t('adSales:trafficTiming.chooseTimeTitle') : t('adSales:trafficTiming.chooseDate')} width={560}
    onCancel={onClose} footer={[
      <Button key="cancel" onClick={onClose}>{t('common:cancel')}</Button>,
      <Button key="confirm" type="primary" disabled={!valid} onClick={handleConfirm}>{allDay ? t('adSales:trafficTiming.savePreview') : t('adSales:trafficTiming.confirmDate')}</Button>,
    ]}>
    <div className="ad-traffic-timing__hint">
      {allDay ? t('adSales:trafficTiming.timePickerHint')
        : t('adSales:trafficTiming.businessPickerHint', { name: mainPeriodText ?? t('adSales:trafficTiming.business') })}
    </div>
    <div className="ad-traffic-timing__picker-head"><b>{t('adSales:trafficTiming.dateLabel')}</b><span>{t('adSales:trafficTiming.dateRange')}</span></div>
    <div className="ad-traffic-timing__dates" role="group" aria-label={t('adSales:trafficTiming.chooseDate')}>
      {dates.map(date => {
        const day = dayjs(date)
        const available = trafficBookingDateAvailable(date, now, slot, mainStart)
        const label = day.isSame(dayjs(now), 'day') ? t('adSales:trafficTiming.today') : day.isSame(dayjs(now).add(1, 'day'), 'day') ? t('adSales:trafficTiming.tomorrow')
          : t(`adSales:trafficTiming.weekdays.${day.day()}`)
        return <Button key={date} disabled={!available} type={draft.date === date ? 'primary' : 'default'}
          className="ad-traffic-timing__date" aria-pressed={draft.date === date} onClick={() => handleDateChange(date)}>
          <span>{label}</span><b>{day.format('M/D')}</b>
          <small>{available ? draft.date === date ? t('adSales:trafficTiming.selected') : '\u00a0' : mainStart == null && !allDay ? t('adSales:trafficTiming.unconfigured') : t('adSales:trafficTiming.unavailable')}</small>
        </Button>
      })}
    </div>
    {!allDay && <div className="ad-traffic-timing__hint">{t('adSales:trafficTiming.dateRule')}</div>}
    {allDay && <div className="ad-traffic-timing__time">
      <span>{t('adSales:trafficTiming.timeLabel')}</span>
      <Select aria-label={t('adSales:trafficTiming.timeLabel')} value={times.includes(draft.time) ? draft.time : undefined} placeholder={t('adSales:trafficTiming.chooseTime')}
        options={times.map(value => ({ value, label: value }))}
        onChange={time => setDraft(current => ({ ...current, time }))} />
      <small>{t('adSales:trafficTiming.timeStep')}</small>
    </div>}
    {!valid && <div className="ad-traffic-timing__error" role="status">{t('adSales:trafficTiming.invalidSelection')}</div>}
  </Modal>
}

/**
 * 投流廣告購買頁（廣告投放）
 * 佈局與金字招牌/人氣商家購買頁保持一致：
 * 查詢區（品牌/算法/門店/歸屬BD）→ 空狀態 → 左側選擇流量包 + 右側當前所選與訂單結算 → 確認訂單彈窗
 */
/**
 * 投流廣告購買頁（廣告投放）
 * 佈局與金字招牌/人氣商家購買頁保持一致：
 * 查詢區（品牌/算法/門店/歸屬BD）→ 空狀態 → 左側選擇流量包 + 右側當前所選與訂單結算 → 確認訂單彈窗
 *
 * 批次 3 新增 targetType 参数：
 * - 1/undefined（默认）= 門店投流，保持旧 UI：品牌/頻道/定價/門店/BD
 * - 2 = 商品投流，团购专属：品牌/頻道/定價/集團/商品/BD（不选门店）
 */
export default function TrafficPackagePicker({ storeMode, viewOrdersUrl, allowedChannels, entryLine, targetType }: {
  storeMode?: boolean
  viewOrdersUrl?: string
  /**
   * 本入口允許的業務頻道（業務頻道碼值域：1=美食外賣 2=超市百貨 3=團購到店）。
   * <p>
   * 頻道候選真值是「算法×頻道」定價表，不收窄就會把團購到店遞進外賣到家 Tab——
   * 投流廣告不允許跨業務場景售賣。未傳時保持原行為（不收窄）。
   */
  allowedChannels?: number[]
  /** 下單入口業務線：服務端據此再裁一次（最終仍以門店實際開通頻道為準） */
  entryLine?: 'delivery' | 'groupBuy'
  /** 推廣對象（1=門店 / 2=商品）；不传默认門店，与旧行为一致。 */
  targetType?: 1 | 2
}) {
  const { t } = useTranslation('adSales')
  const navigate = useNavigate()
  /** 商品投流模式：入口只在团购到店下开启，外卖旧链路保持 undefined→false。 */
  const isProductMode = targetType === StarTarget.PRODUCT
  // 僅展示啟用中的頻道定價（停用頻道停止售賣）：真值來自後端 biz_ad_pricing_traffic
  const [pricing, setPricing] = useState<TrafficChannelPricing[]>([])
  /** 業務頻道 i18n 標籤映射（useMemo 保持引用穩定，供下級 useMemo 作為依賴） */
  const BIZ_CHANNEL_I18N_MAP = useMemo<Record<string, string>>(() => ({
    [BIZ_CHANNEL.FOOD_DELIVERY]: t('bizChannelFoodDelivery'),
    [BIZ_CHANNEL.SUPERMARKET]: t('bizChannelSupermarket'),
    [BIZ_CHANNEL.GROUP_BUY]: t('bizChannelGroupBuy'),
  }), [t])

  /* ── 查詢區狀態 ── */
  const [searchBrand, setSearchBrand] = useState<string | undefined>('shanfeng')
  const [searchAlgorithm, setSearchAlgorithm] = useState<number | null>(null)
  /** 選中的定價方案（按廣告名稱選；同算法同頻道可并存多條啟用定價，必須按 pricingId 定位） */
  const [selectedPricingId, setSelectedPricingId] = useState<number | null>(null)
  const [algorithmOptions, setAlgorithmOptions] = useState<AdAlgorithm[]>([])
  const [searchStoreName, setSearchStoreName] = useState<string | null>(null)
  const [searchBD, setSearchBD] = useState<string | null>(null)
  /** 查詢區業務頻道（1=美食外賣 2=超市百貨 3=團購到店）：先選頻道再選算法，與銷售定價同口径 */
  const [searchChannel, setSearchChannel] = useState<number | null>(null)
  const [hasSearched, setHasSearched] = useState(false)
  /** 門店下拉（真實門店，value=storeCode）與 storeCode → 門店實例映射 */
  const [storeOptions, setStoreOptions] = useState<Array<{ label: string; value: string }>>([])
  const [storeMap, setStoreMap] = useState<Record<string, StoreItem>>({})
  /** BD 選項：選門店後由門店已綁定BD帶出（與金字招牌/人氣商家一致） */
  const [bdOptions, setBdOptions] = useState<Array<{ label: string; value: string }>>([])
  /**
   * 商品投流模式下的集團/商品候选：
   * - 集團真源 = biz_merchant_group（与无敌星星商品链路共享 fetchCatalogGroups）
   * - 商品真源 = biz_groupbuy_product（searchWaterfallCatalog 仅返回当前集团 enabled=1 的行）
   * 旧门店模式下不拉取，避免无谓接口开销。
   */
  const [catalogGroups, setCatalogGroups] = useState<Array<{ groupCode: string; groupName: string }>>([])
  const [searchGroup, setSearchGroup] = useState<string | null>(null)
  const [productOptions, setProductOptions] = useState<WaterfallCatalogItem[]>([])
  const [searchProductId, setSearchProductId] = useState<string | null>(null)

  /* ── 選購狀態（預設檔位與自定義數量同屏展示，二者互斥選擇） ── */
  const [selectedTierId, setSelectedTierId] = useState<string | null>(null)
  const [customQtyDraft, setCustomQtyDraft] = useState<number | null>(null) // 自定義數量草稿（輸入中，未確認）
  const [customQty, setCustomQty] = useState<number | null>(null)           // 自定義數量已確認值（計入當前所選）
  // 投流時段：主營時段投流 / 全天投流（門店打烊不投流不消耗）
  const [deliverySlot, setDeliverySlot] = useState<TrafficDeliverySlot>('business')
  const [timingMode, setTimingMode] = useState<'immediate' | 'custom'>('immediate')
  const [customStarts, setCustomStarts] = useState<Partial<Record<TrafficDeliverySlot, TrafficStartChoice>>>({})
  const [timingPickerOpen, setTimingPickerOpen] = useState(false)
  const [clockNow, setClockNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])
  const [confirmOpen, setConfirmOpen] = useState(false)
  /** 下單提交中（真實接口，失敗時不關彈窗讓用戶看到原因） */
  const [submitting, setSubmitting] = useState(false)
  // Mock數據 - 商家推廣金餘額（同其它購買頁）
  // 商家推廣金餘額：本頁尚未接入門店/集團上下文, 未取到時一律顯示 '--', 不得用假餘額誤導下單判斷
  const [merchantBalance, setMerchantBalance] = useState<number | null>(null)

  /* ── 支付方式（與金字招牌/人氣商家/盤活復蘇結算區一致） ── */
  // 贈送曝光次數餘額：選擇門店後讀取赠送管理真實餘額（投流廣告贈送名額以曝光次數計）
  const [giftExposureBalance, setGiftExposureBalance] = useState(0)
  const [giftExposureUsed, setGiftExposureUsed] = useState(0)
  const { mixedPayment, switchable, mode } = usePaymentRule(GIFT_AD_TYPE_TRAFFIC)
  // 非混合支付時的選擇模式：'promo' = 推廣金支付, 'gift' = 贈送曝光次數抵扣
  const [paymentMode, setPaymentMode] = useState<'promo' | 'gift'>('promo')
  // 強制模式：僅推廣金/僅贈送抵扣時固定支付方式，否則跟隨用戶切換
  const activeMode: 'promo' | 'gift' = mode === 'promo_only' ? 'promo' : mode === 'gift_only' ? 'gift' : paymentMode

  /* ── 加載投流廣告算法下拉 ── */
  useEffect(() => {
    fetchAdAlgorithms({ page: 1, size: 500 })
      .then(res => setAlgorithmOptions((res.records ?? []).filter(a => a.algoType === AlgorithmType.TRAFFIC_AD)))
      .catch(() => { /* 算法庫不可用時允許跳過 */ })
  }, [])

  /** 算法下拉只展示「已配置啟用中流量包定價」的算法：與其它購買頁 hasPricing 口徑一致，未定價算法不可售賣 */
  const pricedAlgorithmOptions = useMemo(
    () => {
      const pricedAlgoIds = new Set(pricing.map(p => p.algoId))
      return algorithmOptions.filter(a => pricedAlgoIds.has(a.id))
    },
    [algorithmOptions, pricing],
  )

  /* 已選算法的定價被停用/下架後不再出現在下拉中時，同步清空選擇 */
  useEffect(() => {
    if (searchAlgorithm == null) return
    if (!pricedAlgorithmOptions.some(a => a.id === searchAlgorithm)) setSearchAlgorithm(null)
  }, [pricedAlgorithmOptions, searchAlgorithm])

  /* 業務頻道候选：本入口允許的全部頻道（2026-12-15 用戶口徑），不再按定價表收窄。
     品牌沒有配置定價時頻道也必須可選，否則「業務頻道 + 廣告名稱」同時空掉會被誤判成系統故障；
     「該頻道沒有定價」改由廣告名稱下拉的空態文案承擔。外賣到家 Tab 仍由 allowedChannels 擋掉團購到店。 */
  const visibleChannels = allowedChannels ?? ALL_TRAFFIC_BIZ_CHANNELS

  const channelOptions = useMemo(
    () => visibleChannels.map(code => ({ label: BIZ_CHANNEL_I18N_MAP[String(code)] ?? String(code), value: code })),
    [visibleChannels, BIZ_CHANNEL_I18N_MAP],
  )

  /* 頻道失效時重置；只剩唯一候選時自動帶出（与其它購買頁一致，多頻道時不默认） */
  useEffect(() => {
    if (searchChannel != null && !visibleChannels.includes(searchChannel)) setSearchChannel(null)
    if (searchChannel == null && visibleChannels.length === 1) setSearchChannel(visibleChannels[0])
  }, [visibleChannels, searchChannel])

  /* 頻道變更後只保留在該頻道下有啟用定價的算法；已選算法不再可用時清空 */
  const channelAlgorithmOptions = useMemo(
    () => (searchChannel == null ? [] : pricedAlgorithmOptions.filter(a => pricing.some(p => p.bizChannel === String(searchChannel) && p.algoId === a.id))),
    [pricedAlgorithmOptions, pricing, searchChannel],
  )
  useEffect(() => {
    if (searchAlgorithm == null || searchChannel == null) return
    if (!channelAlgorithmOptions.some(a => a.id === searchAlgorithm)) setSearchAlgorithm(null)
  }, [channelAlgorithmOptions, searchAlgorithm, searchChannel])

  /* ── 載入頻道定價配置（僅啟用中：停用頻道停止售賣） ── */
  useEffect(() => {
    let cancelled = false
    // 商品模式下服务端 slice target_type=2（包含旧 NULL 行为门店，不会串到商品页），
    // 门店模式不传 targetType，保持旧行为同时返回两类行，同算法多目标不会默默隐去。
    loadTrafficChannelPricing(isProductMode ? { status: 1, targetType: StarTarget.PRODUCT } : { status: 1 })
      // 後端按 id 倒序返回，這裡按業務頻道升序排，保證默認落在美食外賣
      .then(list => { if (!cancelled) setPricing([...list].sort((a, b) => a.bizChannel.localeCompare(b.bizChannel))) })
      .catch(() => { if (!cancelled) setPricing([]) })
    return () => { cancelled = true }
  }, [isProductMode])

  /* ── 商品模式：品牌切换后拉当前品牌的团购目录集团候选（与无敌星星商品模式同机制，无 Mock 回落） ── */
  useEffect(() => {
    if (!isProductMode) { setCatalogGroups([]); setSearchGroup(null); return }
    const backendBrand = searchBrand ? UI_TO_BACKEND_BRAND[searchBrand] : undefined
    if (!backendBrand) { setCatalogGroups([]); setSearchGroup(null); return }
    fetchCatalogGroups({ brand: backendBrand, contentType: 'product', channel: 'groupBuy' })
      .then(groups => { setCatalogGroups(groups ?? []); setSearchGroup(null) })
      .catch(() => { setCatalogGroups([]); setSearchGroup(null) })
  }, [isProductMode, searchBrand])

  /* ── 商品模式：选定集团后拉该集团下 enabled=1 的商品候选 ── */
  useEffect(() => {
    if (!isProductMode || !searchGroup) { setProductOptions([]); setSearchProductId(null); return }
    const backendBrand = searchBrand ? UI_TO_BACKEND_BRAND[searchBrand] : undefined
    if (!backendBrand) { setProductOptions([]); setSearchProductId(null); return }
    let cancelled = false
    searchWaterfallCatalog({
      contentType: 'product', brand: backendBrand, groupCode: searchGroup, channel: 'groupBuy',
      page: 1, size: 200,
    })
      .then(res => { if (!cancelled) setProductOptions((res.records ?? []).filter(item => item.enabled)) })
      .catch(() => { if (!cancelled) setProductOptions([]) })
      .finally(() => { setSearchProductId(null) })
    return () => { cancelled = true }
  }, [isProductMode, searchGroup, searchBrand])

  /* ── 門店下拉（真實門店，含集團編碼與已綁定BD）：選品牌後按品牌過濾 ── */
  useEffect(() => {
    const backendBrand = searchBrand ? UI_TO_BACKEND_BRAND[searchBrand] : undefined
    fetchStores({ page: 1, size: 500 })
      .then(res => {
        const stores = (res.records ?? []).filter(s => {
          if (!backendBrand) return true
          // 未配置品牌的門店不隱藏，避免門店數據缺失導致無法查詢
          if (!s.brand) return true
          return s.brand.split(',').some(b => b.trim() === backendBrand)
        })
        const map: Record<string, StoreItem> = {}
        stores.forEach(s => { if (s.storeCode) map[s.storeCode] = s })
        setStoreMap(map)
        setStoreOptions(stores.map(s => ({ label: `${s.storeName}（${s.storeCode}）`, value: s.storeCode })))
      })
      .catch(() => { setStoreOptions([]); setStoreMap({}) })
  }, [searchBrand])

  /* 品牌切換後已選門店不在當前品牌範圍時清空（連同帶出的BD與贈送餘額） */
  useEffect(() => {
    if (!searchStoreName || Object.keys(storeMap).length === 0) return
    if (!storeMap[searchStoreName]) {
      setSearchStoreName(null)
      setSearchBD(null)
      setBdOptions([])
      setGiftExposureBalance(0)
      setGiftExposureUsed(0)
    }
  }, [storeMap, searchStoreName])

  /* ── 查詢 / 重置 ── */
  const handleSearch = () => {
    if (searchChannel == null) {
      message.warning(t('channelRequired'))
      return
    }
    if (selectedPricingId == null) {
      // 該品牌在此頻道沒有啟用中的定價時，廣告名稱下拉已用空態說明；查詢這裡再擋一次，避免進入空白選購區
      message.warning(t('trafficAdNameSelectPlaceholder'))
      return
    }
    if (isProductMode) {
      if (!searchGroup) { message.warning(t('trafficSelectGroupFirst', { defaultValue: '請先選擇集團' })); return }
      if (!searchProductId) { message.warning(t('trafficSelectProductFirst', { defaultValue: '請先選擇推廣商品' })); return }
    } else if (!storeMode && !searchStoreName) {
      message.warning(t('trafficSelectStoreFirst'))
      return
    }
    // 推廣金餘額（集團+品牌）：取不到時保持 null 顯示 '--'，不得用假餘額誤導下單判斷。
    // 商品模式直接用选定集团的 groupCode；门店模式保持从门店回取。
    const groupCode = isProductMode ? searchGroup : (searchStoreName ? storeMap[searchStoreName]?.groupCode : undefined)
    if (groupCode && searchBrand) {
      fetchFinAccountBalance(groupCode, UI_TO_BACKEND_BRAND[searchBrand])
        .then(bal => setMerchantBalance(bal ? Number(bal.virtualBalance) : null))
        .catch(() => setMerchantBalance(null))
    } else {
      setMerchantBalance(null)
    }
    setHasSearched(true)
  }

  /** 門店變更：帶出BD（真實數據，不再使用固定值）；赠送余额由下方按业务的 effect 统一取 */
  const handleStoreChange = (value: string | null) => {
    setSearchStoreName(value)
    setTimingPickerOpen(false)
    setCustomStarts({})
    setGiftExposureUsed(0)
    const store = value ? storeMap[value] : undefined
    const bds = (store?.bdList ?? []).map(b => ({ label: b.bdName || b.bdEmpId, value: b.bdEmpId }))
    setBdOptions(bds)
    setSearchBD(bds[0]?.value ?? null)
    if (!store) setGiftExposureBalance(0)
  }

  /**
   * 赠送曝光余额按业务取数：频道 3=團購到店 → 业务 2，否则归外卖；未选频道时跟入口 Tab。
   * <p>服务端下单时会按定价频道再裁一次，这里不同步就会显示「有额度却抵扣不了」。
   * 商品投流本批次不支持赠送抵扣（服务端 prepareOrder 已拒绝 giftImpressions>0），前端同步强制为 0。
   */
  useEffect(() => {
    if (isProductMode) { setGiftExposureBalance(0); setGiftExposureUsed(0); return }
    const store = searchStoreName ? storeMap[searchStoreName] : undefined
    if (!store) { setGiftExposureBalance(0); return }
    const business = searchChannel != null
      ? (String(searchChannel) === BIZ_CHANNEL.GROUP_BUY ? GIFT_BUSINESS.GROUP_BUY : GIFT_BUSINESS.DELIVERY)
      : (entryLine === 'groupBuy' ? GIFT_BUSINESS.GROUP_BUY : GIFT_BUSINESS.DELIVERY)
    fetchGiftAvailableDays(store.id, GIFT_AD_TYPE_TRAFFIC, business)
      .then(setGiftExposureBalance)
      .catch(() => setGiftExposureBalance(0))
  }, [isProductMode, searchStoreName, searchChannel, entryLine, storeMap])

  const handleReset = () => {
    setSearchAlgorithm(null)
    setSearchChannel(null)
    setSearchStoreName(null)
    setSearchBD(null)
    setBdOptions([])
    // 商品模式下的集团/商品候选与选中商品一并重置，与旧门店重置保持同级“不残留”行为。
    setSearchGroup(null)
    setSearchProductId(null)
    setProductOptions([])
    setSelectedTierId(null)
    setCustomQtyDraft(null)
    setCustomQty(null)
    setDeliverySlot('business')
    setTimingMode('immediate')
    setCustomStarts({})
    setTimingPickerOpen(false)
    setClockNow(Date.now())
    setHasSearched(false)
    setGiftExposureBalance(0)
    setGiftExposureUsed(0)
    setMerchantBalance(null)
  }

  /** 確認自定義數量：草稿值計入當前所選（與檔位選擇互斥） */
  const handleConfirmCustom = () => {
    if (customQtyDraft == null || draftUnit == null) return
    setCustomQty(customQtyDraft)
    setSelectedTierId(null)
    message.success(t('trafficCustomConfirmedMsg'))
  }

  /* ── 計價 ── */
  // 投流定價按「算法 × 業務頻道」存儲，但同算法同頻道可并存多條啟用定價，故一律按選中的 pricingId 定位
  const current = searchChannel == null ? undefined : pricing.find(p => p.pricingId === selectedPricingId)
  const onSaleTiers = (current?.tiers ?? []).filter(tier => tier.onSale).sort((a, b) => a.sort - b.sort)
  const selectedTier: TrafficPackageTier | null = onSaleTiers.find(tier => tier.id === selectedTierId) ?? null

  /** 檔位折後價（折扣開啟時 = 原價 × 折扣 / 10） */
  const tierDiscounted = (tier: TrafficPackageTier): number => {
    if (tier.discountEnabled && tier.discount != null) {
      return Math.round(tier.price * tier.discount / 10 * 100) / 100
    }
    return tier.price
  }
  const tierHasDiscount = (tier: TrafficPackageTier): boolean =>
    !!tier.discountEnabled && tier.discount != null && tier.discount < 10

  /* ── 計價：草稿用於實時預覽，已確認值用於當前所選與結算 ── */
  const draftUnit = current && customQtyDraft != null ? findLadderUnitPrice(current.ladder, customQtyDraft) : null
  const draftAmount = current && customQtyDraft != null ? calcCustomAmount(current.ladder, customQtyDraft) : 0
  const customUnit = current && customQty != null ? findLadderUnitPrice(current.ladder, customQty) : null
  const customAmount = current && customQty != null ? calcCustomAmount(current.ladder, customQty) : 0

  /** 訂單匯總：original=原價，amount=實付（自定義數量優先，其次選中的檔位） */
  const summary = customQty != null && customUnit !== null
    ? { impressions: customQty, original: customAmount, amount: customAmount, tierName: undefined }
    : selectedTier
      ? { impressions: selectedTier.impressions, original: selectedTier.price, amount: tierDiscounted(selectedTier), tierName: selectedTier.name }
      : null

  const discountAmount = summary ? Math.round((summary.original - summary.amount) * 100) / 100 : 0

  const storeMainPeriod = useMemo(() => {
    const code = searchStoreName ? storeMap[searchStoreName]?.mainPeriod : undefined
    if (code == null || code < 1 || code > MEAL_SLOT_KEYS.length) return null
    const key = MEAL_SLOT_KEYS[code - 1]
    const window = getMealSlotWindow(key)
    return { window, text: `${MEAL_SLOT_LABELS[key]} ${window.startLabel}-${window.endLabel}` }
  }, [searchStoreName, storeMap])
  const storeMainPeriodText = storeMainPeriod?.text ?? null
  const today = dayjs(clockNow).format('YYYY-MM-DD')
  const startDates = useMemo(() => Array.from({ length: MAX_PROMO_START_OFFSET_DAYS + 1 }, (_, index) => (
    dayjs(today).add(index, 'day').format('YYYY-MM-DD')
  )), [today])
  const customStart = customStarts[deliverySlot]
  const promoStartDate = timingMode === 'immediate' ? dayjs(today) : customStart?.date ? dayjs(customStart.date) : null
  const scheduleReady = timingMode === 'immediate' || !!customStart
    && trafficBookingDateAvailable(customStart.date, clockNow, deliverySlot, storeMainPeriod?.window.startMin)
    && (deliverySlot === 'business' || trafficBookingTimes(customStart.date, clockNow).includes(customStart.time))
  // 全天预约同时提交具体时刻，服务端重验预约提前量、日期及门店归属。
  // 商品模式不选门店，targetReady 以商品选中为准（服务端会从 biz_groupbuy_product 回取归属）。
  const targetReady = isProductMode ? !!searchProductId : (storeMode || !!searchStoreName)
  const canSubmit = targetReady && !!summary && scheduleReady
  const currentMinutes = dayjs(clockNow).hour() * 60 + dayjs(clockNow).minute()
  const mainWindow = storeMainPeriod?.window
  const inMainPeriod = !!mainWindow && (currentMinutes >= mainWindow.startMin && currentMinutes < mainWindow.endMin
    || mainWindow.endMin > 24 * 60 && currentMinutes < mainWindow.endMin - 24 * 60)
  const immediateBusinessHint = !mainWindow ? t('adSales:trafficTiming.businessUnconfiguredHint')
    : inMainPeriod ? t('adSales:trafficTiming.businessCurrentHint')
      : currentMinutes < mainWindow.startMin ? t('adSales:trafficTiming.businessBeforeHint', { time: mainWindow.startLabel })
        : t('adSales:trafficTiming.businessAfterHint')
  const timingHint = timingMode === 'immediate'
    ? deliverySlot === 'allday' ? t('adSales:trafficTiming.immediateAllDayHint') : immediateBusinessHint
    : deliverySlot === 'allday' ? t('adSales:trafficTiming.customAllDayHint')
      : t('adSales:trafficTiming.customBusinessHint')
  const scheduleIssue = !scheduleReady ? !mainWindow && deliverySlot === 'business' ? t('adSales:trafficTiming.missingBusiness')
      : customStart ? t('adSales:trafficTiming.invalidDate') : t('adSales:trafficTiming.dateRequired') : ''
  const scheduleSummary = timingMode === 'immediate'
    ? deliverySlot === 'allday' ? t('adSales:trafficTiming.summaryAllDayImmediate') : t('adSales:trafficTiming.summaryBusinessImmediate')
    : !customStart ? t('adSales:trafficTiming.summaryUnselected')
      : t('adSales:trafficTiming.summaryCustom', { date: dayjs(customStart.date).format('YYYY-MM-DD'),
        time: deliverySlot === 'allday' ? customStart.time : mainWindow?.startLabel ?? t('adSales:trafficTiming.businessStart') })
  const handleTimingChange = (next: 'immediate' | 'custom') => {
    setTimingMode(next)
    setClockNow(Date.now())
  }
  const handleDeliverySlotChange = (next: TrafficDeliverySlot) => {
    setDeliverySlot(next)
    setClockNow(Date.now())
  }
  const validateSchedule = () => {
    const cutoff = Date.now()
    setClockNow(cutoff)
    if (timingMode === 'custom' && (!customStart
      || !trafficBookingDateAvailable(customStart.date, cutoff, deliverySlot, mainWindow?.startMin)
      || deliverySlot === 'allday' && !trafficBookingTimes(customStart.date, cutoff).includes(customStart.time))) {
      message.warning(t('adSales:trafficTiming.dateRevalidate'))
      return false
    }
    return true
  }

  /* ── 贈送曝光次數抵扣（投流按曝光計價：1 個贈送名額 = 1 次曝光，按訂單折算單價抵扣） ── */
  // 每次曝光折算金額：訂單金額 ÷ 購買曝光數（下單前以檔位/自定義原價折算；未選檔位時兜底 0.05）
  const orderAmount = summary?.amount ?? 0
  const giftUnitValue = summary && summary.impressions > 0
    ? (orderAmount > 0 ? Math.round((orderAmount / summary.impressions) * 10000) / 10000 : 0)
    : 0.05
  // 最多可抵扣曝光次數 = min(贈送餘額, 本次訂單的曝光數)
  const maxGiftExposuresUsable = orderAmount > 0 && summary ? Math.min(giftExposureBalance, summary.impressions) : 0
  // 非混合支付選擇贈送抵扣時自動全部抵扣；混合支付時才允許用戶手動選擇抵扣數量
  const effectiveGiftExposures = !mixedPayment && activeMode === 'promo'
    ? 0
    : !mixedPayment && activeMode === 'gift'
      ? maxGiftExposuresUsable
      : Math.min(giftExposureUsed, maxGiftExposuresUsable)
  // 贈送抵扣金額（不超過訂單金額）
  const giftDeductAmount = Math.min(effectiveGiftExposures * giftUnitValue, orderAmount)
  // 實付金額（推廣金部分）
  const payableAmount = Math.max(0, Math.round((orderAmount - giftDeductAmount) * 100) / 100)

  /* ── 支付前校驗（與金字招牌/人氣商家一致） ── */
  const handlePayment = () => {
    if (!summary || !validateSchedule()) return
    if (!mixedPayment && activeMode === 'gift') {
      if (giftExposureBalance * giftUnitValue < orderAmount) {
        message.error('贈送曝光次數餘額不足，無法全額抵扣')
        return
      }
    } else if (merchantBalance != null && payableAmount > merchantBalance) {
      message.error('推廣金餘額不足，請充值後再試')
      return
    }
    setConfirmOpen(true)
  }

  /**
   * 商品模式下 deliverySlot 强制 allday：服务端 prepareOrder 会拒绝商品模式传 business（
   * 团购商家不区分餐段）。前端同步强制避免 UI 与服务端不一致。
   */
  useEffect(() => {
    if (isProductMode && deliverySlot !== 'allday') setDeliverySlot('allday')
  }, [isProductMode, deliverySlot])

  /* ── 提交订单（真实下单：金额/抵扣/起投日由服务端裁决，成功后跳订单管理） ── */
  const handleConfirm = async () => {
    const store = searchStoreName ? storeMap[searchStoreName] : undefined
    // 商品模式不选门店，集团与商品从目录候选取；服务端会从 biz_groupbuy_product 回取归属与快照。
    const selectedProduct = isProductMode ? productOptions.find(p => p.id === searchProductId) : undefined
    if (isProductMode ? (!selectedProduct || !searchGroup) : (!store || !summary || !current?.pricingId)) return
    if (!summary || !current?.pricingId || submitting || !validateSchedule()) return
    try {
      setSubmitting(true)
      // 金額、抵扣與起投日一律由服務端按定價裁決，前端只傳選購意圖
      await placeAdTrafficOrder({
        pricingId: current.pricingId,
        mode: summary.tierName ? 'tier' : 'custom',
        tierId: summary.tierName && selectedTier ? Number(selectedTier.id) : undefined,
        impressions: summary.tierName ? undefined : summary.impressions,
        deliverySlot: isProductMode ? 'allday' : deliverySlot,
        promoStartDate: promoStartDate ? promoStartDate.format('YYYY-MM-DD') : undefined,
        promoStartAt: !isProductMode && timingMode === 'custom' && deliverySlot === 'allday' && customStart ? `${customStart.date}T${customStart.time}:00` : undefined,
        entryLine,
        // 推廣對象：商品模式写 2；门店模式不传（保持旧行为，服务端按定價行 target_type 回填）。
        targetType: isProductMode ? StarTarget.PRODUCT : undefined,
        productId: isProductMode ? selectedProduct?.id : undefined,
        groupCode: isProductMode ? searchGroup! : store!.groupCode ?? '',
        storeCode: isProductMode ? undefined : store!.storeCode,
        bdEmpId: searchBD ?? undefined,
        giftImpressions: isProductMode ? 0 : effectiveGiftExposures,
      })
      setConfirmOpen(false)
      message.success(t('trafficOrderSuccess'))
      navigate(viewOrdersUrl || '/promotion-order-manage?type=投流廣告&from=ad-sales')
    } catch (err) {
      message.error((err as Error).message || t('trafficOrderFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  /* ── 檔位卡片 ── */
  const renderTierCard = (tier: TrafficPackageTier) => {
    const selected = selectedTierId === tier.id
    const discounted = tierDiscounted(tier)
    const hasDiscount = tierHasDiscount(tier) && Number(tier.discount) > 0
    const limited = hasDiscount && tier.discountTimeMode === 'limited'
    const unit = discounted / tier.impressions
    return (
      <div
        key={tier.id}
        onClick={() => { setSelectedTierId(tier.id); setCustomQtyDraft(null); setCustomQty(null) }}
        style={{
          padding: '16px', borderRadius: 10, cursor: 'pointer', textAlign: 'center',
          border: selected ? '1.5px solid var(--brand)' : '1px solid var(--border-3)',
          background: selected ? 'var(--warning-soft)' : 'var(--surface-2)',
          boxShadow: selected ? 'var(--shadow-brand)' : 'var(--shadow-card-soft)',
          transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
          <span style={{ minWidth: 0, fontSize: 15, fontWeight: 600, color: 'var(--text-1)', textAlign: 'left', overflowWrap: 'anywhere' }}>{tier.name}</span>
          {hasDiscount && <AdPurchaseDiscountBadge discount={Number(tier.discount)} limited={limited} discountUnit={t('trafficDiscountBadge')} />}
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--brand)' }}>
          {tier.impressions.toLocaleString()}
          <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-3)', marginLeft: 4 }}>{t('trafficImpressionsUnit')}</span>
        </div>
        <div style={{ marginTop: 6, display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>
            {discounted.toLocaleString()} {t('trafficMopUnit')}
          </span>
          {hasDiscount && (
            <span style={{ fontSize: 12, color: 'var(--text-3)', textDecoration: 'line-through' }}>
              {tier.price.toLocaleString()}
            </span>
          )}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
          {t('trafficUnitPriceConverted')} {unit.toFixed(3)} {t('trafficMopUnit')}/{t('trafficImpressionsUnit')}
        </div>
        {limited && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
          <AdPurchaseDiscountDate startDate={tier.discountStartDate} endDate={tier.discountEndDate} />
        </div>}
      </div>
    )
  }

  return (
    <div>
      {/* 查詢區域 - 與其它購買界面保持一致 */}
      <div className="search-section" style={{ marginBottom: 16 }}>
        <Form layout="inline" style={{ display: 'grid', gridTemplateColumns: storeMode ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '16px 12px' }}>
          <Form.Item label={t('brandLabel')}>
            <Select
              placeholder={t('brandAutoHint')}
              value={searchBrand}
              onChange={v => { setSearchBrand(v); setSearchAlgorithm(null); setSearchChannel(null); setSelectedPricingId(null) }}
              allowClear
              options={[{ label: '閃蜂', value: 'shanfeng' }, { label: 'mFood', value: 'mfood' }]}
            />
          </Form.Item>
          <Form.Item label={t('channelLabel')}>
            <Select
              placeholder={searchBrand ? t('channelLabel') : t('selectBrandFirst')}
              value={searchChannel}
              onChange={v => { setSearchChannel(v); setSearchAlgorithm(null); setSelectedPricingId(null) }}
              allowClear
              options={channelOptions}
            />
          </Form.Item>
          <Form.Item label={t('adNameLabel')}>
            <Select
              placeholder={searchBrand ? t('trafficAdNameSelectPlaceholder') : t('selectBrandFirst')}
              value={selectedPricingId}
              onChange={setSelectedPricingId}
              allowClear
              showSearch
              optionFilterProp="label"
              disabled={!searchBrand || searchChannel == null}
              notFoundContent={<NoPricingOption channelSelected={searchChannel != null} />}
              options={pricing
                .filter(p => p.bizChannel === String(searchChannel))
                // 定價列表按全部品牌拉取：必須按所選品牌再過濾，否則品牌無定價時會把其它品牌的定價遞進來
                .filter(p => !searchBrand || p.brand === UI_TO_BACKEND_BRAND[searchBrand])
                .map(p => ({
                  // 存量行無廣告名稱時回落算法名稱，編號保證唯一可分辨
                  label: `${p.adName || algorithmOptions.find(a => a.id === p.algoId)?.algoName || '-'}（${p.pricingNo ?? '-'}）`,
                  value: p.pricingId as number,
                }))}
            />
          </Form.Item>
          {isProductMode && (
            <Form.Item label={t('trafficGroupLabel', { defaultValue: '集團名稱' })}>
              <Select
                placeholder={searchBrand ? t('trafficGroupPlaceholder', { defaultValue: '選擇集團' }) : t('selectBrandFirst')}
                value={searchGroup ?? undefined}
                onChange={v => { setSearchGroup(v ?? null); setSearchProductId(null) }}
                allowClear
                showSearch
                optionFilterProp="label"
                disabled={!searchBrand}
                notFoundContent={t('trafficGroupEmpty', { defaultValue: '當前品牌暫無可投團購集團' })}
                options={catalogGroups.map(g => ({ label: `${g.groupName}（${g.groupCode}）`, value: g.groupCode }))}
              />
            </Form.Item>
          )}
          {isProductMode && (
            <Form.Item label={t('trafficProductLabel', { defaultValue: '推廣商品' })}>
              <Select
                placeholder={searchGroup ? t('trafficProductPlaceholder', { defaultValue: '選擇商品' }) : t('trafficSelectGroupFirst', { defaultValue: '請先選擇集團' })}
                value={searchProductId ?? undefined}
                onChange={v => setSearchProductId(v ?? null)}
                allowClear
                showSearch
                optionFilterProp="label"
                disabled={!searchGroup}
                notFoundContent={t('trafficProductEmpty', { defaultValue: '當前集團暫無可投團購商品' })}
                options={productOptions.map(item => ({
                  label: `${item.name}（${item.id}）`,
                  value: item.id,
                }))}
              />
            </Form.Item>
          )}
          {!storeMode && !isProductMode && (
            <Form.Item label={t('storeNameLabel')}>
              <Select
                placeholder={t('storeSearchHint')}
                value={searchStoreName}
                onChange={handleStoreChange}
                allowClear
                showSearch
                optionFilterProp="label"
                options={storeOptions}
              />
            </Form.Item>
          )}
          {!storeMode && !isProductMode && (
            <Form.Item label={t('bdLabel')}>
              <Select
                placeholder={t('bdAutoHint')}
                value={searchBD}
                onChange={(v) => setSearchBD(v)}
                allowClear
                showSearch
                filterOption={(input, option) => {
                  const keyword = input.toLowerCase()
                  const label = (option?.label ?? '').toString().toLowerCase()
                  return label.includes(keyword)
                }}
                options={bdOptions}
              />
            </Form.Item>
          )}
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('searchQuery')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 未查詢時展示空狀態 */}
      {!hasSearched && (
        <Card bodyStyle={{ padding: '48px 24px' }}>
          <Empty description={t('trafficEmptySearchHint')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
        </Card>
      )}

      {hasSearched && (
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          {/* 左側：選擇流量包（預設檔位 / 自定義數量） */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <Card
              title={
                <Space>
                  <span>📊</span>
                  <span>{t('trafficPackageSelectTitle')}</span>
                  <span style={{ fontSize: 12, color: '#8C8C8C', fontWeight: 400 }}>{t('trafficPackageSelectHint')}</span>
                </Space>
              }
              extra={<AdRefundEntry mode="traffic" refundEnabled={current?.allowRefund} refundFeePercent={current?.refundFeePercent} />}
              bodyStyle={{ padding: '16px 20px' }}
            >
              {/* ── ① 預設檔位：卡片網格 ── */}
              <div style={{ fontSize: 12, color: '#8C8C8C', marginBottom: 8, fontWeight: 500 }}>📦 {t('trafficBuyTierMode')}</div>
              {onSaleTiers.length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 16 }}>
                  {onSaleTiers.map(renderTierCard)}
                </div>
              ) : (
                <Empty description={t('trafficNoPackage')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}

              {/* ── ② 自定義數量：輸入 + 實時預覽 + 確定後計入當前所選 ── */}
              <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px dashed #E8E8E8' }}>
                <div style={{ fontSize: 12, color: '#8C8C8C', marginBottom: 8, fontWeight: 500 }}>✏️ {t('trafficBuyCustomMode')}</div>
                {current && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, color: '#595959' }}>{t('trafficCustomQtyLabel')}</span>
                      <InputNumber
                        min={current.customMinQty}
                        precision={0}
                        value={customQtyDraft}
                        onChange={setCustomQtyDraft}
                        style={{ width: 160 }}
                        addonAfter={t('trafficImpressionsUnit')}
                      />
                      <Button
                        type="primary"
                        disabled={customQtyDraft == null || draftUnit == null}
                        onClick={handleConfirmCustom}
                        style={{
                          background: customQtyDraft != null && draftUnit != null ? '#E8720C' : undefined,
                          borderColor: customQtyDraft != null && draftUnit != null ? '#E8720C' : undefined,
                        }}
                      >
                        {t('trafficConfirmCustom')}
                      </Button>
                      {customQty != null && (
                        <Tag color="success" style={{ marginLeft: 4 }}>
                          {t('trafficCustomConfirmedTag')
                            .replace('{{qty}}', customQty.toLocaleString())
                            .replace('{{amount}}', customAmount.toLocaleString())}
                        </Tag>
                      )}
                    </div>
                    <div style={{ padding: '10px 14px', background: '#fafafa', border: '1px solid #f0f0f0', borderRadius: 8, fontSize: 12, color: '#595959', lineHeight: '20px' }}>
                      {customQtyDraft != null && draftUnit != null ? (
                        <>
                          <div>{t('trafficHitLadder')}：<span style={{ fontWeight: 600, color: '#E8720C' }}>{draftUnit} {t('trafficMopUnit')}/{t('trafficImpressionsUnit')}</span></div>
                          <div>{t('trafficTotalAmount')}：<span style={{ fontWeight: 700, color: '#E8720C', fontSize: 14 }}>{draftAmount.toLocaleString()} {t('trafficMopUnit')}</span></div>
                        </>
                      ) : (
                        <span style={{ color: '#8c8c8c' }}>{t('trafficCustomQtyHint').replace('{{min}}', String(current.customMinQty))}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <section className="ad-traffic-timing" aria-label={t('adSales:trafficTiming.title')}>
                <div className="ad-traffic-timing__head"><b>{t('adSales:trafficTiming.title')}</b><span>{t('adSales:trafficTiming.description')}</span></div>
                {/* 商品投流无主营/全天区分（团购商家不区分餐段，与方案“移除时段与候补”同机制），隐藏步骤 1，固定 allday 写回服务端。 */}
                {!isProductMode && (
                <div className="ad-traffic-timing__group">
                  <div className="ad-traffic-timing__label"><i aria-hidden="true">1</i>{t('adSales:trafficTiming.slot')}</div>
                  <div className="ad-traffic-timing__control">
                    <Radio.Group value={deliverySlot} onChange={e => handleDeliverySlotChange(e.target.value)} buttonStyle="solid">
                      <Radio.Button value="business">{t('adSales:trafficTiming.business')}</Radio.Button>
                      <Radio.Button value="allday">{t('adSales:trafficTiming.allDay')}</Radio.Button>
                    </Radio.Group>
                    {deliverySlot === 'business' && <span className="ad-traffic-timing__period">{storeMainPeriodText ?? t('trafficMainPeriodEmpty')}</span>}
                  </div>
                </div>
                )}
                <div className="ad-traffic-timing__group">
                  <div className="ad-traffic-timing__label"><i aria-hidden="true">{isProductMode ? 1 : 2}</i>{t('adSales:trafficTiming.mode')}</div>
                  <div className="ad-traffic-timing__control">
                    <Radio.Group value={timingMode} onChange={e => handleTimingChange(e.target.value)} buttonStyle="solid">
                      <Radio.Button value="immediate">{t('adSales:trafficTiming.immediate')}</Radio.Button>
                      <Radio.Button value="custom">{t('adSales:trafficTiming.custom')}</Radio.Button>
                    </Radio.Group>
                  </div>
                  <div className="ad-traffic-timing__hint">{timingHint}</div>
                  {timingMode === 'custom' && <Button className="ad-traffic-timing__trigger"
                    disabled={deliverySlot === 'business' && !mainWindow} aria-haspopup="dialog"
                    onClick={() => { setClockNow(Date.now()); setTimingPickerOpen(true) }}>
                    <span><b>{customStart ? `${dayjs(customStart.date).format('YYYY-MM-DD')}${deliverySlot === 'allday' ? ` ${customStart.time}` : ''}`
                      : deliverySlot === 'allday' ? t('adSales:trafficTiming.chooseDateTime') : t('adSales:trafficTiming.chooseDate')}</b>
                      <small>{deliverySlot === 'allday' ? t('adSales:trafficTiming.previewBookingHint')
                        : mainWindow ? t('adSales:trafficTiming.businessBookingHint', { time: mainWindow.startLabel }) : t('adSales:trafficTiming.businessNotConfigured')}</small></span>
                    <em>{customStart ? t('common:edit') : t('common:select')} ›</em>
                  </Button>}
                  {timingMode === 'custom' && !scheduleReady && (customStart || !mainWindow && deliverySlot === 'business')
                    && <div className="ad-traffic-timing__error" role="status">{scheduleIssue}</div>}
                </div>
              </section>
            </Card>
          </div>

          {/* 右側：當前所選 + 訂單結算 */}
          <div style={{ width: 380, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* 當前所選 */}
            <Card size="small" title={<Space><WalletOutlined /><span>{t('currentSelection')}</span></Space>}>
              {summary ? (
                <div style={{ fontSize: 13, color: '#595959', lineHeight: '26px' }}>
                  {!storeMode && searchStoreName && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#8c8c8c' }}>{t('storeNameLabel')}</span>
                      <span style={{ fontWeight: 600, color: '#262626', maxWidth: 230, textAlign: 'right' }}>
                        {storeMap[searchStoreName]?.storeName ?? searchStoreName}
                      </span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#8c8c8c' }}>{t('channelLabel')}</span>
                    <span style={{ fontWeight: 600, color: '#262626' }}>{searchChannel != null ? (BIZ_CHANNEL_I18N_MAP[String(searchChannel)] ?? String(searchChannel)) : '-'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#8c8c8c' }}>{t('trafficPackageNameLabel')}</span>
                    <span style={{ fontWeight: 600, color: '#262626' }}>
                      {summary.tierName ?? t('trafficCustomPackageName')}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#8c8c8c' }}>{t('trafficImpressions')}</span>
                    <span style={{ fontWeight: 600, color: '#262626' }}>
                      {summary.impressions.toLocaleString()} {t('trafficImpressionsUnit')}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#8c8c8c' }}>{t('trafficUnitPriceConverted')}</span>
                    <span style={{ fontWeight: 600, color: '#262626' }}>
                      {(summary.amount / summary.impressions).toFixed(3)} {t('trafficMopUnit')}/{t('trafficImpressionsUnit')}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#8c8c8c' }}>{t('trafficEnjoyDiscount')}</span>
                    {summary.tierName && selectedTier && tierHasDiscount(selectedTier) ? (
                      <span style={{ fontWeight: 600, color: '#52C41A' }}>{selectedTier.discount}{t('trafficDiscountBadge')}</span>
                    ) : (
                      <span style={{ color: '#BFBFBF' }}>{t('trafficNoDiscount')}</span>
                    )}
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 12, color: '#8c8c8c', padding: '8px 0' }}>{t('trafficSummaryEmpty')}</div>
              )}
            </Card>

            {/* 訂單結算（與無敵星星/金字招牌購買頁保持一致） */}
            <Card size="small" title={t('trafficCheckoutTitle')}>
              {/* 支付方式選擇（可切換模式） */}
              {switchable && (
                <div style={{ marginBottom: 12, padding: '10px 12px', background: '#F6FFED', border: '1px solid #B7EB8F', borderRadius: 6 }}>
                  <div style={{ fontSize: 12, color: '#595959', marginBottom: 8, fontWeight: 500 }}>支付方式選擇</div>
                  <Radio.Group value={paymentMode} onChange={e => setPaymentMode(e.target.value)}>
                    <Radio value="promo">推廣金支付</Radio>
                    <Radio value="gift">贈送曝光次數抵扣</Radio>
                  </Radio.Group>
                </div>
              )}
              {/* 推廣金餘額 */}
              {(mixedPayment || activeMode === 'promo') && (
                <div style={{
                  padding: '12px 16px',
                  marginBottom: 12,
                  background: 'linear-gradient(135deg, #E8720C 0%, #F39C12 100%)',
                  borderRadius: 6,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <span style={{ fontSize: 13, color: '#fff', opacity: 0.9 }}>{t('promoBalance')}</span>
                  <span style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>{merchantBalance == null ? '--' : `MOP ${merchantBalance.toLocaleString()}`}</span>
                </div>
              )}
              {/* 贈送曝光次數餘額 */}
              {(mixedPayment || activeMode === 'gift') && (
                <div style={{
                  padding: '12px 16px',
                  marginBottom: 12,
                  background: 'linear-gradient(135deg, #E8720C 0%, #F39C12 100%)',
                  borderRadius: 6,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <span style={{ fontSize: 13, color: '#fff', opacity: 0.9 }}>剩餘贈送曝光次數</span>
                  <span style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>{giftExposureBalance.toLocaleString()} {t('trafficImpressionsUnit')}</span>
                </div>
              )}
              {/* 價格明細 */}
              <div style={{ background: '#fafafa', padding: 16, borderRadius: 8, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: '#595959' }}>{t('orderOriginal')}：</span>
                  <span style={{ fontWeight: 600 }}>MOP {summary ? summary.original.toLocaleString() : '-'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: '#595959' }}>{t('trafficEnjoyDiscount')}：</span>
                  {summary?.tierName && selectedTier && tierHasDiscount(selectedTier) ? (
                    <span style={{ fontWeight: 600, color: '#52C41A' }}>{selectedTier.discount}{t('trafficDiscountBadge')}</span>
                  ) : (
                    <span style={{ color: '#BFBFBF' }}>{t('trafficNoDiscount')}</span>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: '#fa8c16' }}>
                  <span>{t('orderDiscount')}：</span>
                  <span style={{ fontWeight: 600 }}>-MOP {discountAmount.toLocaleString()}</span>
                </div>
                {/* 贈送曝光次數抵扣金額 */}
                {giftDeductAmount > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: '#fa8c16' }}>
                    <span>贈送曝光次數抵扣（MOP {giftUnitValue}/{t('trafficImpressionsUnit')}）：</span>
                    <span style={{ fontWeight: 600 }}>-MOP {giftDeductAmount.toLocaleString()}</span>
                  </div>
                )}
                {/* 混合支付：抵扣曝光次數手動輸入 */}
                {mixedPayment && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 16, color: '#ff4d4f', borderTop: '1px solid #d9d9d9', paddingTop: 8, marginTop: 8 }}>
                    <span style={{ fontWeight: 600 }}>抵扣曝光次數：</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {giftExposureBalance === 0 || !summary ? (
                        <span style={{ fontWeight: 700 }}>{effectiveGiftExposures.toLocaleString()}{t('trafficImpressionsUnit')}</span>
                      ) : (
                        <>
                          <InputNumber
                            size="small" min={0} max={maxGiftExposuresUsable} value={effectiveGiftExposures} precision={0}
                            onChange={v => setGiftExposureUsed(typeof v === 'number' ? v : 0)}
                            style={{ width: 90 }}
                          />
                          <span style={{ fontSize: 12, color: '#8c8c8c' }}>{t('trafficImpressionsUnit')}</span>
                          <Button size="small" type="link" style={{ padding: 0, fontSize: 12 }}
                            onClick={() => setGiftExposureUsed(maxGiftExposuresUsable)}>全部抵扣</Button>
                        </>
                      )}
                    </span>
                  </div>
                )}
                {/* 非混合支付 + 贈送曝光次數抵扣模式 */}
                {!mixedPayment && activeMode === 'gift' && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, color: '#ff4d4f', borderTop: '1px solid #d9d9d9', paddingTop: 8, marginTop: 8 }}>
                    <span style={{ fontWeight: 600 }}>抵扣曝光次數：</span>
                    <span style={{ fontWeight: 700 }}>{effectiveGiftExposures.toLocaleString()}{t('trafficImpressionsUnit')}</span>
                  </div>
                )}
                {/* 實付總額（推廣金 / 混合支付顯示） */}
                {(mixedPayment || activeMode === 'promo') && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, color: '#ff4d4f', borderTop: '1px solid #d9d9d9', paddingTop: 8, marginTop: 8 }}>
                    <span style={{ fontWeight: 600 }}>{t('totalPayable')}：</span>
                    <span style={{ fontWeight: 700 }}>MOP {payableAmount.toLocaleString()}</span>
                  </div>
                )}
              </div>
              <div className="ad-traffic-timing__pay-hint">{t('adSales:trafficTiming.payHint')}</div>
              {scheduleIssue && <div className="ad-traffic-timing__error" role="status">{scheduleIssue}</div>}
              <Button
                type="primary" block size="large" icon={<ShoppingCartOutlined />}
                disabled={!canSubmit}
                onClick={handlePayment}
                style={{ height: 44, fontSize: 16, fontWeight: 600 }}
              >
                {t('payButton')}
              </Button>
            </Card>
          </div>
        </div>
      )}

      {timingPickerOpen && <TrafficTimingPicker dates={startDates} initial={customStart} slot={deliverySlot}
        mainStart={mainWindow?.startMin} mainPeriodText={storeMainPeriodText} now={clockNow}
        onClose={() => setTimingPickerOpen(false)}
        onConfirm={choice => {
          setCustomStarts(current => ({ ...current, [deliverySlot]: choice }))
          setTimingPickerOpen(false)
          setClockNow(Date.now())
        }} />}

      {/* 確認訂單彈窗（同全局規範） */}
      <Modal
        title={t('confirmOrder')}
        open={confirmOpen}
        onOk={handleConfirm}
        onCancel={() => setConfirmOpen(false)}
        okText={t('confirmPay')}
        cancelText={t('common:cancel')}
        okButtonProps={{ loading: submitting, disabled: !canSubmit }}
      >
        {summary && (
          <div style={{ fontSize: 13, color: '#595959', lineHeight: '24px' }}>
            <h4 style={{ marginBottom: 8, fontSize: 14, color: '#595959' }}>{t('purchaseDetail')}</h4>
            {!storeMode && <div>{t('storeNameLabel')}：{searchStoreName ? (storeMap[searchStoreName]?.storeName ?? searchStoreName) : '-'}</div>}
            <div>{t('channelLabel')}：{searchChannel != null ? (BIZ_CHANNEL_I18N_MAP[String(searchChannel)] ?? String(searchChannel)) : '-'}</div>
            <div>{t('trafficPackageNameLabel')}：{summary.tierName ?? t('trafficCustomPackageName')}</div>
            <div>{t('trafficImpressions')}：{summary.impressions.toLocaleString()} {t('trafficImpressionsUnit')}</div>
            <div>{t('adSales:trafficTiming.slot')}：{deliverySlot === 'allday' ? t('adSales:trafficTiming.allDay') : storeMainPeriodText ?? t('trafficSlotBusiness')}</div>
            <div>{t('adSales:trafficTiming.title')}：{timingMode === 'immediate' ? t('adSales:trafficTiming.immediate') : t('adSales:trafficTiming.custom')}</div>
            <div>{t('adSales:trafficTiming.arrangement')}：{scheduleSummary}</div>
            {!scheduleReady && <div className="ad-traffic-timing__error" role="status">{t('adSales:trafficTiming.confirmExpired')}</div>}
            <div style={{ marginTop: 4, fontSize: 11, color: '#FA8C16' }}>🕐 {t('trafficClosedHint')}</div>
            {/* 結算區 */}
            <div style={{ background: '#fafafa', padding: 16, borderRadius: 8, marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: '#595959' }}>{t('orderOriginal')}：</span>
                <span style={{ fontWeight: 600 }}>MOP {summary.original.toLocaleString()}</span>
              </div>
              {discountAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: '#fa8c16' }}>
                  <span>{t('orderDiscount')}：</span>
                  <span style={{ fontWeight: 600 }}>-MOP {discountAmount.toLocaleString()}</span>
                </div>
              )}
              {giftDeductAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: '#fa8c16' }}>
                  <span>贈送曝光次數抵扣（{effectiveGiftExposures.toLocaleString()}{t('trafficImpressionsUnit')} × MOP {giftUnitValue}）：</span>
                  <span style={{ fontWeight: 600 }}>-MOP {giftDeductAmount.toLocaleString()}</span>
                </div>
              )}
              {!mixedPayment && activeMode === 'gift' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, color: '#ff4d4f', borderTop: '1px solid #d9d9d9', paddingTop: 8, marginTop: 8 }}>
                  <span style={{ fontWeight: 600 }}>抵扣曝光次數：</span>
                  <span style={{ fontWeight: 700 }}>{effectiveGiftExposures.toLocaleString()}{t('trafficImpressionsUnit')}</span>
                </div>
              )}
              {(mixedPayment || activeMode === 'promo') && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, color: '#ff4d4f', borderTop: '1px solid #d9d9d9', paddingTop: 8, marginTop: 8 }}>
                  <span style={{ fontWeight: 600 }}>{t('totalPayable')}：</span>
                  <span style={{ fontWeight: 700 }}>MOP {payableAmount.toLocaleString()}</span>
                </div>
              )}
            </div>
          </div>
        )}
        <AdRefundNotice mode="traffic" refundEnabled={current?.allowRefund} refundFeePercent={current?.refundFeePercent} />
      </Modal>
    </div>
  )
}
