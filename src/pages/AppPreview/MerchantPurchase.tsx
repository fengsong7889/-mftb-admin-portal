/**
 * 商家端 · 无敌星星真实购买闭环
 *
 * 五个连续屏幕（选门店 → 选算法 → 选格子 → 购物车结算 → 下单成功），
 * 全部直接调用后台已在用的真实接口（src/api/adPromotion.ts / store.ts / finance.ts）：
 *   fetchStores → fetchAdAlgorithms → fetchAdInventory → placeAdStarOrder
 * 下单成功后订单真实落库，可在后台「推廣訂單管理 / 訂單詳情」查到同一笔订单。
 *
 * 说明：Phase 0 未接「加購鎖 lock/unlock」，结算直接下单（原型演示够用，
 * 并发防超卖仍由后端下单事务兜底）。桌面端完整折扣/贈送抵扣逻辑不在原型复刻范围。
 *
 * ⚠️ 例外登记（对 .qoder/rules/frontend-ui-design-spec.md §B.3「提交类必须 Modal.confirm」）：
 *   原因：本页在真机上按 APP 惯例用「底部确认 sheet」呈现二次确认，居中 Modal 在手机
 *         上遮罩高、按钮偏小、单手够不到；确认内容与执行顺序（校验 → 确认 → 调 API）不变，
 *         信息面板仍复用全局 .confirm-info-card，不新增色值。
 *   风险：仅 /app-preview 原型页的确认交互形态与桌面端不同，后台业务页不受影响。
 *   补偿：范围限定 .ap-confirm-sheet；正式立项时随设计稿统一为移动端确认组件。
 *   负责人：产品/前端（本原型发起人）。到期：随 APP 正式立项、原型下线即移除。
 */
import { useEffect, useMemo, useState } from 'react'
import { Spin, message } from 'antd'
import { useTranslation } from 'react-i18next'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import dayjs from 'dayjs'
import {
  fetchAdAlgorithms,
  fetchAdInventory,
  fetchAdPricingList,
  placeAdStarOrder,
  type AdAlgorithm,
  type AdPricingStar,
  type AdInventoryCell,
} from '@/api/adPromotion'
import { fetchStores, type StoreItem } from '@/api/store'
import { fetchFinAccountBalance } from '@/api/finance'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import AdPromotionBalanceLabel from '../_shared/ad-promotion/AdPromotionBalanceLabel'
import { formatAdAmount, formatAdNumber } from '../_shared/ad-promotion/adCurrency'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import {
  BRAND_OPTIONS,
  MEAL_SLOT_ORDER,
  mealSlotLabel,
  regionName,
  type MobileBrand,
} from './constants'
import { useMerchant, type ChosenCell } from './merchantContext'
import { MerchantAdChoice, MerchantAdPreview, MerchantAdResult } from './AdExampleBanner'
import MerchantAdRecommendations from './MerchantAdRecommendations'
import MerchantBottomSheet from './MerchantBottomSheet'
import { adBusinessChannel, adIdSuffix } from './adCatalog'
import { showMerchantPurchaseSuccess, merchantPurchaseResultType, type MerchantPurchaseResult, type MobileNavApi } from './nav'
import type { MerchantScreen } from './nav'

type Nav = MobileNavApi<MerchantScreen>
const WEEK = ['日', '一', '二', '三', '四', '五', '六']

/* ───────────────────────── 选门店 ───────────────────────── */
export function StoreStep({ nav }: { nav: Nav; channel?: number }) {
  const { brand, setBrand, setStore } = useMerchant()
  const [stores, setStores] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')

  const activeBrand: MobileBrand = brand || BRAND_OPTIONS[0].value

  useEffect(() => {
    let alive = true
    setLoading(true)
    const backendBrand = UI_TO_BACKEND_BRAND[activeBrand]
    fetchStores({ page: 1, size: 500 })
      .then((res) => {
        if (!alive) return
        const list = (res.records ?? []).filter((s) => !s.brand || s.brand.split(',').some((b) => b.trim() === backendBrand))
        setStores(list)
      })
      .catch(() => alive && setStores([]))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [activeBrand])

  const shown = keyword ? stores.filter((s) => `${s.storeName}${s.groupName}`.includes(keyword)) : stores

  const handlePick = (store: StoreItem) => {
    setBrand(activeBrand)
    setStore(store)
    nav.push({ key: 'algo' })
  }

  return (
    <div className="ap-body">
      <div className="ap-section-title">選擇品牌</div>
      <div className="ap-chips">
        {BRAND_OPTIONS.map((b) => (
          <button
            key={b.value}
            type="button"
            className={`ap-chip${activeBrand === b.value ? ' is-active' : ''}`}
            onClick={() => { setBrand(b.value); setStore(null) }}
          >
            {b.label}
          </button>
        ))}
      </div>
      <div className="ap-section-title">選擇門店（真實數據）</div>
      <input
        className="ap-card"
        style={{ width: '100%', boxSizing: 'border-box', marginBottom: 12, fontSize: 14 }}
        placeholder="搜索門店名稱 / 集團名稱"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
      />
      {loading ? (
        <div className="ap-empty-tip"><Spin /></div>
      ) : shown.length === 0 ? (
        <div className="ap-empty-tip">該品牌下暫無門店，請換個品牌</div>
      ) : (
        shown.map((s) => (
          <div key={s.storeCode} className="ap-list-item" onClick={() => handlePick(s)}>
            <div className="ap-list-item-main">
              <div className="ap-list-item-title">{s.storeName}</div>
              <div className="ap-list-item-sub">{s.groupName}</div>
              {s.address ? <div className="ap-list-item-sub">{s.address}</div> : null}
            </div>
            <span style={{ color: '#d9d9d9', fontSize: 18 }}>›</span>
          </div>
        ))
      )}
    </div>
  )
}

/* ───────────────────────── 选算法 ───────────────────────── */
export function AlgoStep({ nav }: { nav: Nav }) {
  const { brand, store, algo, setAlgo, clearCart, setInventory } = useMerchant()
  const [algos, setAlgos] = useState<AdAlgorithm[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!store || !brand) return
    let alive = true
    setLoading(true)
    fetchAdAlgorithms({
      page: 1, size: 200,
      algoType: AlgorithmType.INVINCIBLE_STAR,
      brand: UI_TO_BACKEND_BRAND[brand],
      // 不带 status：算法停用/已删除不影响已启用定价的售卖（2026-12-03 定版）
      hasPricing: true, storeCode: store.storeCode,
    })
      .then((res) => alive && setAlgos(res?.records ?? []))
      .catch(() => alive && setAlgos([]))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [store, brand])

  // 与投流广告一致：默认展示当前可售方案，方案列表收进购买页的切换面板。
  useEffect(() => {
    if (loading || algos.length === 0) return
    const next = algos.find(item => item.id === algo?.id) ?? algos[0]
    if (next.id === algo?.id) return
    clearCart()
    setInventory(null)
    setAlgo(next)
  }, [algos, algo?.id, loading, clearCart, setInventory, setAlgo])

  if (loading || (algos.length > 0 && !algos.some(item => item.id === algo?.id))) {
    return <div className="ap-body"><div className="ap-empty-tip"><Spin /></div></div>
  }
  if (algos.length === 0) {
    return <div className="ap-body"><div className="ap-empty-tip">該門店可用方案為空（可能已被屏蔽或未配價）</div></div>
  }
  return <CellsStep nav={nav} algorithms={algos} />
}

/* ───────────────────────── 选格子 ───────────────────────── */
export function CellsStep({ nav, algorithms = [] }: { nav: Nav; algorithms?: AdAlgorithm[] }) {
  const purchaseText = useMerchantPurchaseText()
  const { algo, setAlgo, store, inventory, setInventory, cart, clearCart, toggleCell, isInCart, cartTotal, brand, channel } = useMerchant()
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [pricingKeyword, setPricingKeyword] = useState('')
  const [pendingAlgorithm, setPendingAlgorithm] = useState<AdAlgorithm | null>(null)

  const applyAlgorithm = (next: AdAlgorithm) => {
    clearCart()
    setInventory(null)
    setPricingExampleImg(undefined)
    setPricingDisplay(null)
    setActiveDate('')
    setAlgo(next)
    setSelectorOpen(false)
    setPendingAlgorithm(null)
  }
  const handleSelectAlgorithm = (next: AdAlgorithm) => {
    if (next.id === algo?.id) { setSelectorOpen(false); return }
    if (cart.length > 0) { setSelectorOpen(false); setPendingAlgorithm(next); return }
    applyAlgorithm(next)
  }
  const [loading, setLoading] = useState(false)
  const [activeDate, setActiveDate] = useState<string>('')
  const [pricingExampleImg, setPricingExampleImg] = useState<string | null | undefined>(undefined)
  const [pricingDisplay, setPricingDisplay] = useState<Pick<AdPricingStar, 'pricingNo' | 'channel' | 'adName'> | null>(null)
  const visibleAlgorithms = algorithms.filter(item => !pricingKeyword.trim()
    || (item.id === algo?.id ? pricingDisplay?.adName || item.algoName : item.algoName)
      .toLowerCase().includes(pricingKeyword.trim().toLowerCase()))

  const algoId = algo?.id
  useEffect(() => {
    setPricingDisplay(null)
    if (!algoId || !brand) {
      setPricingExampleImg(undefined)
      return
    }
    let alive = true
    fetchAdPricingList({
      algoId,
      brand: UI_TO_BACKEND_BRAND[brand],
      channel: channel === 2 ? 4 : 2,
      status: 1,
      page: 1,
      size: 1,
    })
      .then(res => {
        if (!alive) return
        setPricingExampleImg(res.records?.[0]?.exampleImg)
        setPricingDisplay(res.records?.[0] ?? null)
      })
      .catch(() => { if (alive) { setPricingExampleImg(undefined); setPricingDisplay(null) } })
    return () => { alive = false }
  }, [algoId, brand, channel])
  useEffect(() => {
    if (!algoId || !store) return
    let alive = true
    setLoading(true)
    fetchAdInventory(algoId, store.storeCode, store.groupCode)
      .then((inv) => {
        if (!alive) return
        setInventory(inv)
        const first = inv?.cells?.[0]?.bizDate || ''
        setActiveDate(first)
      })
      .catch(() => alive && setInventory(null))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [algoId, store, setInventory])

  const dates = useMemo(() => {
    const set = new Set((inventory?.cells ?? []).map((c) => c.bizDate))
    return Array.from(set).sort()
  }, [inventory])

  // 当前日期下、按商圈分组的格子
  const regionBlocks = useMemo(() => {
    if (!inventory || !activeDate) return []
    const byRegion = new Map<number, AdInventoryCell[]>()
    inventory.cells
      .filter((c) => c.bizDate === activeDate)
      .forEach((c) => {
        const arr = byRegion.get(c.region) || []
        arr.push(c)
        byRegion.set(c.region, arr)
      })
    return Array.from(byRegion.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([region, cells]) => ({
        region,
        cells: MEAL_SLOT_ORDER.map((slot) => cells.find((c) => c.mealSlot === slot)).filter(Boolean) as AdInventoryCell[],
      }))
  }, [inventory, activeDate])

  const handleToggle = (cell: AdInventoryCell) => {
    if (cell.status !== 'available') return
    const chosen: ChosenCell = { bizDate: cell.bizDate, region: cell.region, mealSlot: cell.mealSlot, cellPrice: cell.cellPrice }
    toggleCell(chosen)
  }

  const goCart = () => {
    if (cart.length === 0) { message.warning('請先選擇至少一個時段'); return }
    nav.push({ key: 'cart', businessChannel: adBusinessChannel(pricingDisplay ?? algo ?? {}) })
  }

  return (
    <>
      <div className="ap-body ap-ad-purchase">
        <MerchantAdPreview
          key={algoId}
          channel={channel}
          algoType={AlgorithmType.INVINCIBLE_STAR}
          brand={brand ? UI_TO_BACKEND_BRAND[brand] : undefined}
          exampleImg={pricingExampleImg}
          name={pricingDisplay?.adName || algo?.algoName || '無敵星星'}
          pricingNo={pricingDisplay?.pricingNo}
          businessChannel={adBusinessChannel(pricingDisplay ?? algo ?? {})}
          onOpenPlans={algorithms.length > 1 ? () => setSelectorOpen(true) : undefined}
        />
        <section className="ap-traffic-section ap-ad-purchase-section" aria-label="投放安排">
          <div className="ap-ad-purchase-section-head">
            <div>
              <div className="ap-traffic-section-title">投放安排</div>
              <div className="ap-traffic-section-desc">選擇投放日期、商圈與時段</div>
            </div>
            <span className="ap-sec-sub">預售 {inventory?.presaleDays ?? '-'} 天</span>
          </div>
          {loading ? <div className="ap-empty-tip"><Spin /></div> : dates.length === 0 ? (
            <div className="ap-empty-tip">暫無可購時段</div>
          ) : (
            <>
              <div className="ap-date-strip ap-traffic-date-strip" role="group" aria-label="選擇投放日期">
                {dates.map((d) => {
                  const dj = dayjs(d)
                  const isToday = dj.isSame(dayjs(), 'day')
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`ap-date ap-traffic-date-chip${activeDate === d ? ' is-active' : ''}`}
                      aria-pressed={activeDate === d}
                      onClick={() => setActiveDate(d)}
                    >
                      <span className="ap-date-week">{isToday ? '今天' : `周${WEEK[dj.day()]}`}</span>
                      <span className="ap-date-day">{dj.format('D')}</span>
                      <span className="ap-traffic-date-month">{dj.format('M月')}</span>
                    </button>
                  )
                })}
              </div>
              {regionBlocks.map((rb) => (
                <div key={rb.region} className="ap-region-block">
                  <div className="ap-region-title">{regionName(rb.region)}</div>
                  <div className="ap-cell-grid">
                    {rb.cells.map((cell) => {
                      const selected = isInCart(cell)
                      const cls = cell.status === 'available' ? (selected ? 'is-selected' : '')
                        : cell.status === 'soldOut' ? 'is-sold' : 'is-unavailable'
                      return (
                        <button
                          key={`${cell.region}|${cell.mealSlot}`}
                          type="button"
                          className={`ap-cell ap-ad-purchase-cell ${cls}`}
                          aria-pressed={selected}
                          disabled={cell.status !== 'available'}
                          onClick={() => handleToggle(cell)}
                        >
                          <span className="ap-cell-slot">{mealSlotLabel(cell.mealSlot)}</span>
                          <span className="ap-cell-price">{formatAdNumber(cell.cellPrice, 0)}</span>
                          <span className="ap-cell-stock">
                            {cell.status === 'available' ? `剩 ${cell.remaining ?? 1}`
                              : cell.status === 'soldOut' ? '已售罄'
                              : cell.status === 'upcoming' ? '待開售' : '不可售'}
                          </span>
                          {selected && <strong className="ap-traffic-tier-check" aria-hidden="true">✓</strong>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
        <div className="ap-revive-bottom-bar">
          <div className="ap-revive-bottom-info">
            <div className="ap-revive-bottom-total">{cart.length > 0 ? formatAdAmount(cartTotal) : '--'}</div>
            <div className="ap-revive-bottom-sub">{cart.length > 0 ? `已選 ${cart.length} 個時段` : '請選擇投放日期與時段'}</div>
          </div>
          <button type="button" className="ap-adcard-btn is-primary" onClick={goCart} disabled={loading || cart.length === 0}>{purchaseText.confirmOrder}</button>
        </div>
      </div>
      <MerchantBottomSheet open={selectorOpen} title="選擇推廣" onClose={() => setSelectorOpen(false)}>
        <input className="ap-revive-search" value={pricingKeyword}
          onChange={event => setPricingKeyword(event.target.value)} placeholder="搜索推廣" />
        <div className="ap-revive-options">
          {visibleAlgorithms.map(item => (
            <button key={item.id} type="button"
              className={`ap-revive-option${item.id === algoId ? ' is-active' : ''}`}
              aria-pressed={item.id === algoId}
              onClick={() => handleSelectAlgorithm(item)}>
              <MerchantAdChoice name={item.id === algoId ? pricingDisplay?.adName || item.algoName : item.algoName}
                              idSuffix={adIdSuffix(item.id === algoId && pricingDisplay ? pricingDisplay : item)}
                              businessChannel={adBusinessChannel(item.id === algoId && pricingDisplay ? pricingDisplay : item)}
                              selected={item.id === algoId} />
            </button>
          ))}
          {visibleAlgorithms.length === 0 && <div className="ap-empty-tip">沒有匹配的廣告方案</div>}
        </div>
      </MerchantBottomSheet>
      <MerchantBottomSheet open={pendingAlgorithm != null} title="更換推廣？" onClose={() => setPendingAlgorithm(null)}
        footer={<div className="ap-sheet-actions">
          <button type="button" className="ap-adcard-btn" onClick={() => setPendingAlgorithm(null)}>取消</button>
          <button type="button" className="ap-adcard-btn is-primary" onClick={() => pendingAlgorithm && applyAlgorithm(pendingAlgorithm)}>確認更換</button>
        </div>}>
        <div className="ap-revive-confirm-text">更換推廣後，已選時段與結算信息將被清空。</div>
      </MerchantBottomSheet>
    </>
  )
}

/* ───────────────────────── 购物车 / 结算 ───────────────────────── */
export function CartStep({ nav, businessChannel }: { nav: Nav; businessChannel?: string }) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const { brand, store, algo, cart, cartTotal, removeCell, clearCart, adCatalog } = useMerchant()
  const [balance, setBalance] = useState<number | null>(null)
  const [paying, setPaying] = useState(false)
  /** 下单确认底部 sheet 开关（例外登记见文件头：真机按 APP 惯例用底部弹层替代居中 Modal.confirm） */
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    if (!store || !brand) return
    fetchFinAccountBalance(store.groupCode, UI_TO_BACKEND_BRAND[brand])
      .then((bal) => setBalance(bal ? Number(bal.virtualBalance) : null))
      .catch(() => setBalance(null))
  }, [store, brand])

  /** 校验先行：信息不全或购物车为空都进不到确认层（保持 §B.3「校验 → 确认 → API」顺序） */
  const handleSubmit = () => {
    if (!store || !algo?.id) { message.error('下單信息不完整'); return }
    if (cart.length === 0) { message.warning('請先選擇至少一個時段'); return }
    setConfirmOpen(true)
  }

  const doPlaceOrder = async () => {
    if (!store || !algo?.id) return
    setPaying(true)
    try {
      const order = await placeAdStarOrder({
        algoId: algo.id as number,
        groupCode: store.groupCode,
        storeCode: store.storeCode,
        bdEmpId: store.bdList?.[0]?.bdEmpId || undefined,
        cells: cart.map((c) => ({ bizDate: c.bizDate, region: c.region, mealSlot: c.mealSlot })),
      })
      clearCart()
      setConfirmOpen(false)
      showMerchantPurchaseSuccess(nav, { order, returnTo: { key: 'cells' },
        storeName: store.storeName, planName: order.adName || algo.algoName,
        identifier: adIdSuffix(order), catalogScope: adCatalog?.scope })
    } catch (err) {
      message.error(err instanceof Error ? err.message : '下單失敗')
    } finally {
      setPaying(false)
    }
  }

  return (
    <>
      <div className="ap-body ap-ad-purchase">
        <div className="ap-traffic-section ap-ad-purchase-section">
          <div className="ap-kv"><span>門店</span><b>{store?.storeName}</b></div>
          <div className="ap-kv"><span>所屬集團</span><b>{store?.groupName}</b></div>
          <div className="ap-kv"><span>{t('merchantApp.purchasePlan')}</span><b>{algo?.algoName}</b></div>
          <div className="ap-kv"><span><AdPromotionBalanceLabel /></span><b>{formatAdAmount(balance)}</b></div>
        </div>
        <div className="ap-traffic-section ap-ad-purchase-section">
          <div className="ap-traffic-section-title">已選時段（{cart.length}）</div>
          {cart.map((c) => (
            <div key={`${c.bizDate}|${c.region}|${c.mealSlot}`} className="ap-cart-row">
              <div className="ap-cart-meta">
                <div className="ap-cart-line1">{regionName(c.region)} · {mealSlotLabel(c.mealSlot)}</div>
                <div className="ap-cart-line2">{c.bizDate}</div>
              </div>
              <span className="ap-cart-price">{formatAdAmount(c.cellPrice)}</span>
              <button type="button" className="ap-cart-remove" onClick={() => removeCell(c)} aria-label="移除">×</button>
            </div>
          ))}
        </div>
      </div>
      <div className="ap-stickybar ap-revive-bottom-bar ap-ad-checkout-bar">
        <div className="ap-revive-bottom-info">
          <div className="ap-revive-bottom-total">{formatAdAmount(cartTotal)}</div>
          <div className="ap-revive-bottom-sub">成交價以下單返回為準</div>
        </div>
        <button type="button" className="ap-adcard-btn is-primary" onClick={handleSubmit} disabled={paying || cart.length === 0}>
          {paying ? purchaseText.preparing : purchaseText.confirmOrder}
        </button>
      </div>
      {/* 下单二次确认：真机底部 sheet（例外登记见文件头），提交中禁止遮罩关闭避免重复扣款 */}
      <MerchantBottomSheet
        open={confirmOpen}
        title={purchaseText.confirmOrder}
        closeDisabled={paying}
        onClose={() => { if (!paying) setConfirmOpen(false) }}
      >
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>門店：</span><b>{store?.storeName}</b></div>
          <div className="confirm-info-row"><span>方案：</span><b>{algo?.algoName}</b></div>
          <div className="confirm-info-row"><span>{t('merchantApp.purchaseBizChannel')}：</span><b>{businessChannel ?? adBusinessChannel(algo ?? {})}</b></div>
          <div className="confirm-info-row"><span>時段數：</span><b>{cart.length}</b></div>
          <div className="confirm-info-row"><span>{t('merchantApp.purchaseEstimatedAmount')}：</span><b>{formatAdAmount(cartTotal)}</b></div>
        </div>
        <div className="ap-sheet-actions">
          <button type="button" className="ap-btn is-plain" disabled={paying} onClick={() => setConfirmOpen(false)}>
            返回修改
          </button>
          <button type="button" className="ap-btn" disabled={paying} onClick={doPlaceOrder}>
            {paying ? purchaseText.submitting : purchaseText.confirmPurchase}
          </button>
        </div>
      </MerchantBottomSheet>
    </>
  )
}

/* ───────────────────────── 下单成功 ───────────────────────── */
export function SuccessStep({ nav, orderNo, amount, result }: { nav: Nav; orderNo: string; amount?: number | null; result?: MerchantPurchaseResult }) {
  const { algo, clearCart, setInventory } = useMerchant()
  const completedOrderNo = result?.order.orderNo || orderNo
  const completedType = merchantPurchaseResultType(result)
  const continuePurchase = () => {
    if (completedType === AlgorithmType.INVINCIBLE_STAR) { clearCart(); setInventory(null) }
    const next: MerchantScreen = result?.returnTo.key === 'cells' && !algo?.id
      ? { key: 'algo' } : result?.returnTo ?? { key: 'algo' }
    if (nav.replaceAll) nav.replaceAll([{ key: 'home' }, next])
    else nav.replace(next)
  }
  return <div className="ap-body ap-purchase-success-body">
    <MerchantAdResult result={result} orderNo={completedOrderNo} amount={amount}
      onView={() => nav.push({ key: 'orderDetail', orderNo: completedOrderNo })} onContinue={continuePurchase} />
    <MerchantAdRecommendations currentType={completedType} catalogScope={result?.catalogScope} nav={nav} />
  </div>
}
