/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP 首页（推廣中心）：品牌切换 → 推广金余额 → 可购买广告卡片。
 *
 * 与旧版 HomeScreen 的本质区别：旧版渲染 constants.ts 里硬编码的 MOBILE_PRODUCTS
 * （六项静态卡片、五项「敬請期待」），本版改为**真实算法驱动**——
 * 只展示「已启用(status=1) 且已配启用定价(hasPricing)」的算法，与后台广告销售同一取数口径。
 * 按 2026-12-13 用户拍板：卡片不再显示「銷售中」徽章（该状态后台本就不存在）。
 *
 * 数据降级原则（不伪造）：
 * - 余额依赖「集团 + 品牌」，集团上下文缺失或接口无权限时显示 `--`，不填演示数字；
 * - 「已購買」状态取自真实订单接口，接口失败（含商家侧无后台菜单权限导致的 403）时
 *   整列徽标隐藏，而不是猜一个状态贴上去；
 * - 投流广告无后端下单端点，整卡置灰并标注「待接入後端」，购买按钮不可用。
 *
 * 本批（第 1 批）只交付首页展示与导航骨架：推广金明细页、非星星类型的选购动线、
 * 订单页按类型预筛分别在第 2/3/4 批接入，占位入口均在点击处给出明确提示。
 *
 * 视觉口径（2026-12-13 精修）：外壳是「模拟 APP」，不随后台深浅主题翻面，
 * 因此沿用 appPreview.css 壳内既有固定色板（品牌橙 #E8720C 等），与周边 6500 行保持一致；
 * 广告卡的类型色一律取 HERO_CARD_STYLES 渐变（与算法库/广告销售/销售定价三菜单同源），
 * 本文件不出现任何按广告类型写死的颜色。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Spin, message } from 'antd'
import {
  fetchAdAlgorithms,
  type AdAlgorithm,
} from '@/api/adPromotion'
import { fetchFinAccountBalance } from '@/api/finance'
import { fetchStores } from '@/api/store'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import AdPromotionDescription from '../_shared/ad-promotion/AdPromotionDescription'
import { BRAND_OPTIONS } from './constants'
import { useMerchant } from './merchantContext'
import { type MerchantScreen, type MobileNavApi } from './nav'
import {
  CHANNEL_OPTIONS,
  TARGET_OPTIONS,
  adTypeGradient,
  adTypeIcon,
  adTypeName,
  adTypeOrder,
  isPendingBackend,
  isTypeInChannel,
  type GroupBuyTarget,
  type MerchantChannel,
} from './adCatalog'

/** 金额展示：千分位 + 两位小数，与财务报表口径一致；无数据时由调用方显示 `--` */
function formatMop(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function MerchantHome({ nav }: { nav: MobileNavApi<MerchantScreen> }) {
  const { brand, setBrand, setAlgo, store } = useMerchant()
  const activeBrand = brand ?? 'mfood'
  const backendBrand = UI_TO_BACKEND_BRAND[activeBrand]

  const [channel, setChannel] = useState<MerchantChannel>(1)
  /** 团购频道的推广对象：门店推广 / 商品推广（对应后台 groupBuyStarTarget） */
  const [target, setTarget] = useState<GroupBuyTarget>('store')
  const [algos, setAlgos] = useState<AdAlgorithm[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)

  /** 余额所需集团：优先沿用购买动线里已选门店的集团（含草稿恢复），否则取本账号可见门店的集团 */
  const [groupCode, setGroupCode] = useState<string | null>(store?.groupCode ?? null)
  const [balance, setBalance] = useState<number | null>(null)
  const [balanceLoading, setBalanceLoading] = useState(false)

  /* 品牌主 Tab 与购买动线共享同一份 brand，保证从首页进购买时品牌不跳变 */
  useEffect(() => {
    if (!brand) setBrand('mfood')
  }, [brand, setBrand])

  useEffect(() => {
    if (store?.groupCode) { setGroupCode(store.groupCode); return }
    let alive = true
    fetchStores({ page: 1, size: 1 })
      .then((res) => { if (alive) setGroupCode(res.records?.[0]?.groupCode ?? null) })
      .catch(() => { if (alive) setGroupCode(null) })
    return () => { alive = false }
  }, [store?.groupCode])

  useEffect(() => {
    if (!groupCode || !backendBrand) { setBalance(null); return }
    let alive = true
    setBalanceLoading(true)
    fetchFinAccountBalance(groupCode, backendBrand)
      .then((bal) => { if (alive) setBalance(bal ? Number(bal.virtualBalance) : null) })
      .catch(() => { if (alive) setBalance(null) })
      .finally(() => { if (alive) setBalanceLoading(false) })
    return () => { alive = false }
  }, [groupCode, backendBrand])

  const loadAlgos = useCallback(() => {
    if (!backendBrand) return
    setLoading(true)
    setLoadFailed(false)
    fetchAdAlgorithms({
      page: 1,
      size: 50,
      brand: backendBrand,
      status: 1,
      hasPricing: true,
      businessType: channel,
      // 仅团购需要区分门店/商品推广；外卖传了会误伤不携带 targetType 的历史算法
      targetType: channel === 2 ? (target === 'product' ? 2 : 1) : undefined,
      usage: 'sales',
    })
      .then((res) => setAlgos(res.records ?? []))
      .catch(() => { setAlgos([]); setLoadFailed(true) })
      .finally(() => setLoading(false))
  }, [backendBrand, channel, target])

  useEffect(() => { loadAlgos() }, [loadAlgos])

  /**
   * 按广告类型聚合：同一类型下的多个算法对商家是同一个商品。
   * 算法差异体现在瀑布流坑位等内部维度（一个算法可被配到几十个位置），
   * 所以卡片不展示方案名/几号位，否则商家会被内部概念淹没。
   */
  const groups = useMemo(() => {
    const map = new Map<number, AdAlgorithm[]>()
    algos
      .filter((a) => isTypeInChannel(a.algoType, channel))
      .forEach((a) => {
        const list = map.get(a.algoType)
        if (list) list.push(a)
        else map.set(a.algoType, [a])
      })
    return [...map.entries()]
      .map(([type, list]) => ({
        type,
        list: list.slice().sort((x, y) => x.algoName.localeCompare(y.algoName, 'zh-Hant')),
      }))
      .sort((a, b) => adTypeOrder(a.type) - adTypeOrder(b.type))
  }, [algos, channel])

  const handleBuy = (group: { type: number; list: AdAlgorithm[] }) => {
    if (isPendingBackend(group.type)) return
    if (group.type === AlgorithmType.INVINCIBLE_STAR) {
      // 只有一个可买方案时预选，省掉“选方案”这一步；多方案仍由方案步决定
      if (group.list.length === 1) setAlgo(group.list[0])
      nav.push({ key: 'store' })
      return
    }
    // 同类型多算法时取第一个（价格以该算法的定价为准，确认页会显示应付金额）
    const algo = group.list[0]
    if (!algo?.id) {
      message.error('該廣告暫無可購買方案')
      return
    }
    // 业务频道转后端展示频道：外卖到家=2，团购到店=4（与 RecommendChannel 一致）
    nav.push({
      key: 'buy',
      algoType: group.type,
      algoId: algo.id,
      algoName: algo.algoName,
      channel: channel === 2 ? 4 : 2,
    })
  }

  return (
    <div className="ap-body">
      {/* 品牌主 Tab：白卡内的胶囊组，选中项用品牌橙渐变，层级最高 */}
      <div className="ap-brandbar" role="tablist" aria-label="品牌">
        {BRAND_OPTIONS.map((b) => (
          <button
            key={b.value}
            type="button"
            role="tab"
            aria-selected={activeBrand === b.value}
            className={`ap-brandbar-item${activeBrand === b.value ? ' is-active' : ''}`}
            onClick={() => setBrand(b.value)}
          >
            <span className="ap-brandbar-dot" aria-hidden="true" />
            {b.label}
          </button>
        ))}
      </div>

      {/* 业务频道：图标 chip 组（次级） */}
      <div className="ap-chanbar" role="tablist" aria-label="業務頻道">
        {CHANNEL_OPTIONS.map((c) => (
          <button
            key={c.value}
            type="button"
            role="tab"
            aria-selected={channel === c.value}
            className={`ap-chanbar-item${channel === c.value ? ' is-active' : ''}`}
            onClick={() => setChannel(c.value)}
          >
            <span className="ap-chanbar-icon" aria-hidden="true">{c.icon}</span>
            {c.label}
          </button>
        ))}
      </div>

      {/* 推广金余额：单行、弱化（不是本页重点），金额只来自真实接口 */}
      <div className="ap-balance">
        <span className="ap-balance-label">推廣金餘額</span>
        <span className="ap-balance-amount">
          {balanceLoading ? (
            <Spin size="small" />
          ) : balance === null ? (
            <span className="ap-balance-empty">--</span>
          ) : (
            <>
              <em className="ap-balance-currency">MOP</em>
              {formatMop(balance)}
            </>
          )}
        </span>
        {/* 推广金明细页（第 2 批）：集团由本页解析后传入，避免详情页重复取数 */}
        <button
          type="button"
          className="ap-balance-link"
          onClick={() => nav.push({ key: 'balanceDetail', groupCode })}
        >
          查看明細<span className="ap-balance-caret" aria-hidden="true">›</span>
        </button>
      </div>

      <div className="ap-sec-head">
        <span className="ap-sec-bar" aria-hidden="true" />
        <span className="ap-sec-title">可購買廣告</span>
        {!loading && !loadFailed && groups.length > 0 && (
          <span className="ap-sec-sub">共 {groups.length} 類</span>
        )}
        {/* 第三级（仅团购）：放在区块标题右侧，避免三行 Tab 堆叠 */}
        {channel === 2 && (
          <div className="ap-targetseg" role="tablist" aria-label="推廣對象">
            {TARGET_OPTIONS.map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={target === t.value}
                className={`ap-targetseg-item${target === t.value ? ' is-active' : ''}`}
                onClick={() => setTarget(t.value)}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="ap-skel-list" aria-label="載入中">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ap-skel-card">
              <span className="ap-skel-icon" />
              <div className="ap-skel-main">
                <span className="ap-skel-line is-lg" />
                <span className="ap-skel-line is-sm" />
              </div>
              <div className="ap-skel-row">
                <span className="ap-skel-pill is-wide" />
                <span className="ap-skel-pill" />
              </div>
            </div>
          ))}
        </div>
      ) : loadFailed ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">廣告列表加載失敗</div>
          <div className="ap-empty-sub">可能是網絡或權限問題，請稍後重試</div>
          <button type="button" className="ap-retry" onClick={loadAlgos}>重新載入</button>
        </div>
      ) : groups.length === 0 ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">📢</div>
          <div className="ap-empty-title">該品牌當前頻道暫無可購買廣告</div>
          <div className="ap-empty-sub">可切換品牌或業務頻道後再查看</div>
          <button type="button" className="ap-retry" onClick={loadAlgos}>重新載入</button>
        </div>
      ) : (
        groups.map((g) => {
          const pending = isPendingBackend(g.type)
          const gradient = adTypeGradient(g.type)
          return (
            <div key={g.type} className={`ap-adcard${pending ? ' is-pending' : ''}`}>
              {/* 无色板兜底的类型走浅底深字，避免白字落在白底上 */}
              <div
                className={`ap-adcard-hero${gradient ? '' : ' is-plain'}`}
                style={gradient ? { background: gradient } : undefined}
              >
                <div className="ap-adcard-hero-main">
                  <div className="ap-adcard-name">
                    {adTypeName(g.type)}
                    {pending && <span className="ap-adcard-pending-tag">待接入後端</span>}
                  </div>
                  {/* 推荐词：复用后台三菜单共用的文案源（algorithm.desc*），不在 APP 侧另写一份 */}
                  <div className="ap-adcard-desc">
                    <AdPromotionDescription type={g.type as AlgorithmType} />
                  </div>
                </div>
                <span className="ap-adcard-icon" aria-hidden="true">{adTypeIcon(g.type)}</span>
              </div>
              <div className="ap-adcard-actions">
                {g.list.length > 1 ? (
                  <span className="ap-adcard-variant">{g.list.length} 個方案可選</span>
                ) : <span className="ap-adcard-owned-placeholder" />}
                <button
                  type="button"
                  className="ap-adcard-btn"
                  onClick={() => nav.reset({ key: 'orders', algoType: g.type })}
                >
                  查看訂單
                </button>
                <button
                  type="button"
                  className="ap-adcard-btn is-primary"
                  disabled={pending}
                  onClick={() => handleBuy(g)}
                >
                  購買廣告
                </button>
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
