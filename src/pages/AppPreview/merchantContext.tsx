/**
 * 商家端购买闭环 · 跨屏共享状态
 *
 * 选门店 → 选算法 → 选格子 → 购物车 → 结算 是连续的下单动线，
 * 这几步共享的数据（品牌 / 门店 / 算法 / 库存 / 购物车）用一个 Context 承载，
 * 避免逐屏透传 props；离开购买流程时调用 reset 清空，防止脏状态带入下一次下单。
 *
 * 下单动线草稿同步到 sessionStorage：真机浏览器把页面切到后台后随时可能被回收，
 * 刷新/恢复时若不落盘，用户选好的门店、方案与购物车会整体丢失（原生 APP 不会）。
 * 库存与价格刻意不落盘——必须每次重新取，避免拿旧库存下出已变化的单。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { StoreItem } from '@/api/store'
import type { AdAlgorithm, AdInventoryVO, AdPricingStar } from '@/api/adPromotion'
import type { MobileBrand } from './constants'
import { merchantAdCatalogScope, type GroupBuyTarget, type MerchantAdCatalogSnapshot, type MerchantChannel } from './adCatalog'

/** 购物车格子：字段命名与后端下单请求 cells 对齐（bizDate / region / mealSlot） */
export interface ChosenCell {
  bizDate: string
  region: number
  mealSlot: string
  /** 格子单价（库存接口返回，仅前端展示合计用；最终成交价以订单返回为准） */
  cellPrice: number
  /** 团购商品推广模式画笔归属（门店模式不写入） */
  productId?: string
  productName?: string
}

/** 购物车唯一键：商圈 × 日期 × 餐段（同一格不可重复加购） */
export function cellKey(c: { bizDate: string; region: number; mealSlot: string }): string {
  return `${c.bizDate}|${c.region}|${c.mealSlot}`
}

/** 下单动线草稿：只存跨屏恢复需要的选择结果，不存库存这类会变的取数结果 */
interface MerchantDraft {
  brand: MobileBrand | null
  store: StoreItem | null
  algo: AdAlgorithm | null
  cart: ChosenCell[]
}

const DRAFT_KEY = 'app-preview:merchant-draft'

/**
 * 读取草稿：结构不符（旧版本残留、手改存储）一律视为无草稿。
 * 原型页宁可丢掉上次选择，也不能让坏数据把整页撑白屏。
 * sessionStorage 不可用（隐私模式、测试环境未 mock）时同样静默返回空草稿。
 */
function readMerchantDraft(): MerchantDraft {
  const empty: MerchantDraft = { brand: null, store: null, algo: null, cart: [] }
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<MerchantDraft> | null
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.cart)) return empty
    return { brand: parsed.brand ?? null, store: parsed.store ?? null, algo: parsed.algo ?? null, cart: parsed.cart }
  } catch {
    return empty
  }
}

function writeMerchantDraft(draft: MerchantDraft) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // 配额满或存储不可用：草稿丢个把次不影响下单正确性，不打扰用户
  }
}

function clearMerchantDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    // 同上：清不掉也只是下次进来多一次空草稿，不做提示
  }
}

interface MerchantState {
  brand: MobileBrand | null
  store: StoreItem | null
  algo: AdAlgorithm | null
  /** 当前选中的无敌星星定价方案（按定价ID对齐后台购买页真源；不落盘草稿，实时以服务端启用定价为准） */
  starPricing: AdPricingStar | null
  inventory: AdInventoryVO | null
  cart: ChosenCell[]
  /**
   * 当前推广入口的业务频道：1=外賣到家 2=團購到店。
   * <p>由「外賣管理 · 到家商戶通」与「團購核銷 · 團購推廣(商戶通)」两个入口分别写入，
   * 推广屏内不再提供频道切换（入口已经区分了，再摆一层筛选只会让人以为能混着买）。
   * 放 Context 而不是路由参数：下单成功页会 reset 回推广首页，参数会丢而频道不能丢。
   */
  channel: MerchantChannel
  adTarget: GroupBuyTarget
  setAdTarget: (target: GroupBuyTarget) => void
  adCatalog: MerchantAdCatalogSnapshot | null
  setAdCatalog: (catalog: MerchantAdCatalogSnapshot | null) => void
  setBrand: (b: MobileBrand | null) => void
  setStore: (s: StoreItem | null) => void
  setAlgo: (a: AdAlgorithm | null) => void
  setStarPricing: (p: AdPricingStar | null) => void
  setInventory: (i: AdInventoryVO | null) => void
  setChannel: (c: MerchantChannel) => void
  toggleCell: (cell: ChosenCell) => void
  /** 写入或替换同一格子的商品归属（用于团购商品画笔模式改派与批量添加） */
  upsertCells: (cells: ChosenCell[]) => void
  removeCell: (cell: ChosenCell) => void
  removeProductCells: (productId: string) => void
  clearCart: () => void
  /** 离开购买流程时清空全部下单态 */
  reset: () => void
  cartTotal: number
  isInCart: (cell: ChosenCell) => boolean
}

const MerchantContext = createContext<MerchantState | null>(null)

/** 交付预览种子：画廊把购买动线各屏以固定门店 / 算法 / 库存 / 购物车直接注入，不触网、不依赖会话 */
export interface MerchantPreviewSeed {
  brand?: MobileBrand | null
  store?: StoreItem | null
  algo?: AdAlgorithm | null
  starPricing?: AdPricingStar | null
  inventory?: AdInventoryVO | null
  cart?: ChosenCell[]
  channel?: MerchantChannel
  adTarget?: GroupBuyTarget
  adCatalog?: MerchantAdCatalogSnapshot | null
}

export function MerchantProvider({ children, seed }: { children: ReactNode; seed?: MerchantPreviewSeed }) {
  // 懒初始化只读一次草稿；放在最前，后续各屏初值都从这份 draft 取；seed 存在时（交付预览）以种子为准
  const [draft] = useState(readMerchantDraft)
  const [brand, setBrand] = useState<MobileBrand | null>(seed?.brand ?? draft.brand)
  const [store, setStore] = useState<StoreItem | null>(seed?.store ?? draft.store)
  const [algo, setAlgo] = useState<AdAlgorithm | null>(seed?.algo ?? draft.algo)
  const [starPricing, setStarPricing] = useState<AdPricingStar | null>(seed?.starPricing ?? null)
  const [inventory, setInventory] = useState<AdInventoryVO | null>(seed?.inventory ?? null)
  const [cart, setCart] = useState<ChosenCell[]>(seed?.cart ?? draft.cart)
  const [channel, setChannel] = useState<MerchantChannel>(seed?.channel ?? 1)
  const [adTarget, setAdTarget] = useState<GroupBuyTarget>(seed?.adTarget ?? 'store')
  const [adCatalog, setAdCatalog] = useState<MerchantAdCatalogSnapshot | null>(seed?.adCatalog ?? null)

  // 目录只在本次会话有效；门店、品牌、业务线或团购对象切换后，不复活旧推荐快照。
  useEffect(() => {
    setAdCatalog(current => current && (current.brand !== brand || current.channel !== channel
      || current.storeCode !== store?.storeCode
      || (channel === 2 && current.target !== adTarget)) ? null : current)
  }, [brand, store?.storeCode, channel, adTarget])

  /** 动线草稿跟随选择结果落盘（库存是取数结果，不参与持久化）；交付预览 seed 下不写盘，避免污染真实会话草稿 */
  useEffect(() => {
    if (seed) return
    writeMerchantDraft({ brand, store, algo, cart })
  }, [brand, store, algo, cart, seed])

  const toggleCell = useCallback((cell: ChosenCell) => {
    setCart((prev) => {
      const key = cellKey(cell)
      return prev.some((c) => cellKey(c) === key)
        ? prev.filter((c) => cellKey(c) !== key)
        : [...prev, cell]
    })
  }, [])

  const upsertCells = useCallback((incoming: ChosenCell[]) => {
    if (incoming.length === 0) return
    setCart((prev) => {
      const map = new Map<string, ChosenCell>()
      prev.forEach((item) => map.set(cellKey(item), item))
      incoming.forEach((item) => map.set(cellKey(item), item))
      return [...map.values()]
    })
  }, [])

  const removeCell = useCallback((cell: ChosenCell) => {
    setCart((prev) => prev.filter((c) => cellKey(c) !== cellKey(cell)))
  }, [])

  const removeProductCells = useCallback((productId: string) => {
    setCart((prev) => prev.filter((c) => c.productId !== productId))
  }, [])

  const clearCart = useCallback(() => setCart([]), [])

  const reset = useCallback(() => {
    setBrand(null)
    setStore(null)
    setAlgo(null)
    setStarPricing(null)
    setInventory(null)
    setCart([])
    setAdCatalog(null)
    setAdTarget('store')
    // 显式清草稿：下一次进原型必须从「未选门店」开始，不能带着上一次的下单动线
    clearMerchantDraft()
  }, [])

  const cartTotal = useMemo(() => cart.reduce((sum, c) => sum + (c.cellPrice || 0), 0), [cart])

  const isInCart = useCallback(
    (cell: ChosenCell) => cart.some((c) => cellKey(c) === cellKey(cell)),
    [cart],
  )

  const value: MerchantState = {
    brand, store, algo, starPricing, inventory, cart, channel, adTarget, setAdTarget,
    adCatalog: adCatalog?.scope === merchantAdCatalogScope(store?.storeCode, brand, channel, adTarget) ? adCatalog : null,
    setAdCatalog,
    setBrand, setStore, setAlgo, setStarPricing, setInventory, setChannel,
    toggleCell, upsertCells, removeCell, removeProductCells, clearCart, reset, cartTotal, isInCart,
  }

  return <MerchantContext.Provider value={value}>{children}</MerchantContext.Provider>
}

/** 商家端购买状态 Hook：必须在 MerchantProvider 内使用 */
export function useMerchant(): MerchantState {
  const ctx = useContext(MerchantContext)
  if (!ctx) throw new Error('useMerchant 必须在 MerchantProvider 内使用')
  return ctx
}
