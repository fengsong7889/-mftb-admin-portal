import { lazy, Suspense, useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Card, Empty, message, Spin, Tabs } from 'antd'
import { Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AlgorithmType, Region, RecommendChannel, AppType } from '@mftb/contracts/recommendConstants'
import { useCardOrder } from '@/hooks/useCardOrder'
import DateTimeGrid from '../AdSales/DateTimeGrid'
import DayPicker from '../AdSales/DayPicker'
import NewStoreDayPicker from '../AdSales/NewStoreDayPicker'
import PopularSkinPicker from '../AdSales/PopularSkinPicker'
import PopularSkinPickerGb from '../AdSales/PopularSkinPickerGb'
import GoldenSignboardLabelPicker from '../AdSales/GoldenSignboardLabelPicker'
import TrafficPackagePicker from '../AdSales/TrafficPackagePicker'
import TimeSlotAdPicker from '../AdSales/TimeSlotAdPicker'
import {
  type InventoryItem,
  type RecommendTypeConfig,
  RECOMMEND_TYPE_CONFIGS,
  generateMockInventory,
} from './types'
import { DELIVERY_CARD_TYPES, GROUP_BUY_CARD_TYPES } from '../_shared/ad-promotion/adPromotionConstants'
import { DELIVERY_TAB_CHANNELS, GROUP_BUY_TAB_CHANNELS, DELIVERY_STAR_CHANNELS, DELIVERY_TRAFFIC_BIZ_CHANNELS, GROUP_BUY_TRAFFIC_BIZ_CHANNELS, tabOrderChannels, type AdSalesTab } from '../_shared/ad-promotion/gridConstants'
import { buildMerchantOrderListUrl, MERCHANT_BUSINESS, merchantBusinessType, storeSupportsBusiness } from '../_shared/ad-promotion/merchantPromotionContext'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import MerchantContextBar from '@/pages/MerchantSession/MerchantContextBar'
import './index.css'
import { AdPromotionCardList } from '../_shared/ad-promotion/AdPromotionCardList'
import { fetchAdDisplayConfigList, setAdSalesListContext, type AdDisplayConfig } from '@/api/adPromotion'
import { AdPromotionPageHeader } from '../_shared/ad-promotion/AdPromotionPageHeader'
import { TIME_SLOT_AD_LABEL_KEY } from '../_shared/ad-promotion/types'

const PromotionPurchaseMetrics = lazy(() => import('./PurchaseMetrics'))
const PromotionCreditsDetail = lazy(() => import('./CreditsDetail'))
const PromotionGiftDetailPage = lazy(() => import('./GiftDetailPage'))
const PromotionScoreDetail = lazy(() => import('./ScoreDetail'))
const PromotionOrders = lazy(() => import('./Orders'))

/**
 * 店鋪隨心推（商家經營系統 · 購買入口）
 *
 * 購買流程與 UI 佈局與「廣告投放」完全同源：兩個菜單共用同一批選購頁組件，
 * 差別只在入口與門店口徑——
 *  - 廣告投放是平台運營視角；店鋪隨心推是商家/員工自助視角；
 *  - 門店下拉的資料來源仍是 /api/stores，由後端按當前登錄帳號收斂（商家帳號只見關聯門店），
 *    前端不做任何門店過濾，也不把前端過濾當安全邊界。
 *
 * ⚠️ 歷史教訓：早期版本給各選購頁傳 storeMode 隱藏「門店名稱/歸屬BD」並把柵格收成 2 列，
 * 但選購頁的查詢與下單仍強制要求門店，導致「購買廣告」點了沒反應、查詢被攔、下單靜默失敗。
 * 現已與廣告投放逐字段對齊：門店與歸屬BD 一律展示，柵格 4 列。
 */

// 僅覆蓋廣告投放菜單的展示名，name 繼續用於路由參數與訂單篩選。
const AD_SALES_TYPE_CONFIGS = RECOMMEND_TYPE_CONFIGS.map(config => (
  config.type === AlgorithmType.TIME_SLOT_AD
    ? { ...config, labelKey: TIME_SLOT_AD_LABEL_KEY }
    : config
))

// 根据URL参数计算初始状态
const getInitialState = (searchParams: URLSearchParams) => {
  // 直达链接（列表页「購買廣告」）要回到进入时的那个 Tab，否则团购单会被领到外卖库存上
  const tabParam = searchParams.get('biz') ?? searchParams.get('tab')
  const initialTab: AdSalesTab = tabParam === 'groupBuy' ? 'groupBuy' : 'delivery'
  const typeParam = searchParams.get('type')
  if (typeParam) {
    const config = RECOMMEND_TYPE_CONFIGS.find(c => c.name === typeParam)
    if (config && config.enabled) {
      // 生成库存数据
      const allData: InventoryItem[] = []
      Object.values(Region).forEach(region => {
        if (typeof region === 'number') {
          allData.push(...generateMockInventory(region, config.type, undefined))
        }
      })
      const tabChannels = initialTab === 'groupBuy' ? GROUP_BUY_TAB_CHANNELS : DELIVERY_TAB_CHANNELS
      const filtered = allData.filter(item => tabChannels.includes(item.channel))
      return {
        step: 1,
        algorithmType: config.type,
        inventory: filtered.length > 0 ? filtered[0] : null,
        tab: initialTab,
      }
    }
  }
  return { step: 0, algorithmType: null, inventory: null, tab: initialTab }
}

function PromotionPurchase() {
  const { t } = useTranslation('adSales')
  const { t: tc } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { storeCode, brand, store, stores, loading, error, retry } = useMerchantSession()
  const initial = getInitialState(searchParams)
  const [currentStep, setCurrentStep] = useState(initial.step)
  const [selectedAlgorithmType, setSelectedAlgorithmType] = useState<AlgorithmType | null>(initial.algorithmType)
  const [selectedInventory, setSelectedInventory] = useState<InventoryItem | null>(initial.inventory)
  const [selectedApp, _setSelectedApp] = useState<AppType | null | undefined>(null)
  // 業務頻道改由頁內 Tab 切換（與廣告投放同源），不再依賴頂部全局上下文條。
  const [tabChoice, setTabChoice] = useState<AdSalesTab>(initial.tab)
  // 資格判定與商家端同源：有當前門店按門店 bizChannel；未選門店時按門店組合兜底，
  // 多門店商家無需先選店即可看到卡片。無該業務的商家對應 Tab 禁用（外賣/團購互斥）。
  const supportsDelivery = store ? storeSupportsBusiness(store, MERCHANT_BUSINESS.DELIVERY) : stores.some(item => storeSupportsBusiness(item, MERCHANT_BUSINESS.DELIVERY))
  const supportsGroupBuy = store ? storeSupportsBusiness(store, MERCHANT_BUSINESS.GROUP_BUY) : stores.some(item => storeSupportsBusiness(item, MERCHANT_BUSINESS.GROUP_BUY))
  const selectedTab: AdSalesTab = (tabChoice === 'groupBuy' ? supportsGroupBuy : supportsDelivery)
    ? tabChoice
    : supportsDelivery ? 'delivery' : 'groupBuy'
  const tabBusiness = selectedTab === 'groupBuy' ? MERCHANT_BUSINESS.GROUP_BUY : MERCHANT_BUSINESS.DELIVERY
  // 团购星星选购的推广对象：门店与商品均复用外卖格子页（锁定团购频道），商品模式选集团+商品不选门店
  const [groupBuyStarTarget, setGroupBuyStarTarget] = useState<'store' | 'product'>('store')
  /**
   * 团购投流选购的推广对象（批次 3）：与星星同层同维度，子页签同样取 algorithm:targetStore/targetProduct；
   * 门店模式与旧行为一致，商品模式隐藏门店选择、选集团+商品（服务端 prepareOrder 会从 biz_groupbuy_product 回取归属）。
   */
  const [groupBuyTrafficTarget, setGroupBuyTrafficTarget] = useState<'store' | 'product'>('store')

  // 卡片排序：真源在「銷售定價」（menuKey=waterfall），本菜單只讀展示、不允許拖拽改全局顺序
  const deliveryCardOrder = useCardOrder('waterfall-card-order-delivery', DELIVERY_CARD_TYPES, 'waterfall')
  const groupBuyCardOrder = useCardOrder('waterfall-card-order-groupBuy', GROUP_BUY_CARD_TYPES, 'waterfall')

  /** 展示配置（銷售總開關/封面/宣傳語/介紹圖/示例圖）：與廣告投放同一份真源，按頻道取 */
  const [displayConfigs, setDisplayConfigs] = useState<AdDisplayConfig[]>([])
  useEffect(() => {
    const salesChannel = selectedTab === 'groupBuy' ? 2 : 1
    // 本菜單所有選購頁的定價列表都走「可售」口徑，由服務端裁決已停售的廣告；離開菜單時清掉以免影響銷售定價頁
    setAdSalesListContext({ salesChannel })
    fetchAdDisplayConfigList(salesChannel)
      .then(setDisplayConfigs)
      .catch(() => { /* 靜默請求：失敗則回落默認渐变与 i18n 文案 */ })
    return () => setAdSalesListContext(null)
  }, [selectedTab])
  /** 卡片級銷售總開關：銷售定價關掉該廣告即停售，本菜單同步置灰/角標/禁用購買（與廣告投放同口徑） */
  const isPurchasable = (config: RecommendTypeConfig) =>
    !displayConfigs.some(c => c.algoType === config.type && c.salesEnabled === false)

  // 購買廣告 - 直接进入日期时段选择界面
  const handleGoToPurchase = (config: RecommendTypeConfig) => {
    if (!config.enabled) {
      message.info(t('notAvailable'))
      return
    }
    if (!isPurchasable(config)) {
      message.info(t('recommend:adDisplay.offAlert'))
      return
    }
    // 新店广告、人气商家、金字招牌：进入各自选购界面；投流广告：进入流量包选购界面；时段推荐：进入时段选购界面（均无需库存数据）
    if (config.type === AlgorithmType.NEW_STORE_AD || config.type === AlgorithmType.POPULAR_MERCHANT_KA || config.type === AlgorithmType.GOLDEN_SIGNBOARD || config.type === AlgorithmType.TRAFFIC_AD || config.type === AlgorithmType.TIME_SLOT_AD) {
      setSelectedAlgorithmType(config.type)
      setSelectedInventory(null)
      setCurrentStep(1)
      return
    }
    setSelectedAlgorithmType(config.type)
    if (selectedTab === 'groupBuy' && config.type === AlgorithmType.INVINCIBLE_STAR) setGroupBuyStarTarget('store')
    // 自动生成第一条库存数据并直接进入日期选择
    const allData: InventoryItem[] = []
    Object.values(Region).forEach(region => {
      if (typeof region === 'number') {
        allData.push(...generateMockInventory(region, config.type, selectedApp || undefined))
      }
    })
    let filtered = allData
    if (selectedApp !== null && selectedApp !== undefined) {
      filtered = allData.filter(item => item.app === selectedApp)
    }
    if (selectedTab === 'groupBuy') {
      filtered = filtered.filter(item => GROUP_BUY_TAB_CHANNELS.includes(item.channel))
    } else {
      filtered = filtered.filter(item => DELIVERY_TAB_CHANNELS.includes(item.channel))
    }
    if (filtered.length > 0) {
      setSelectedInventory(filtered[0])
      setCurrentStep(1)
    } else {
      message.info(t('noInventory'))
    }
  }

  // 返回卡片页
  const handleGoBack = () => {
    setSelectedAlgorithmType(null)
    setSelectedInventory(null)
    setCurrentStep(0)
  }

  // URL 构建辅助函数：订单列表要带当前 Tab 的频道范围，否则两个入口互相串单
  const buildOrderUrl = (typeName: string) => buildMerchantOrderListUrl({ business: tabBusiness, storeCode, brand, type: typeName })
  const buildCardUrl = (name: string) => buildMerchantOrderListUrl({ business: tabBusiness, storeCode, brand, type: name })
  /** 当前选中类型的订单列表地址：选购子页的「查看訂單」统一用它，避免各处自己拼 URL 漏掉频道范围 */
  const viewOrdersUrl = buildOrderUrl(RECOMMEND_TYPE_CONFIGS.find(c => c.type === selectedAlgorithmType)?.name || '')

  if (loading) {
    return <div className="content-area"><div className="merchant-promotion-gate"><Spin size="small" /> {tc('merchantPromotion:loadingStores')}</div></div>
  }
  if (error) {
    return <div className="content-area"><Alert type="error" showIcon message={error} action={<Button size="small" onClick={retry}>{tc('merchantPromotion:retry')}</Button>} /></div>
  }
  if (!supportsDelivery && !supportsGroupBuy) {
    return <div className="content-area"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tc('merchantPromotion:noStores')} /></div>
  }

  return (
    <div className="content-area">
      {/* 卡片列表層不再渲染頂部橫幅（指標模塊即頁面主視覺）；進入選購子頁才顯示共享頁頭（返回＋類型徽章＋查看訂單） */}
      {currentStep >= 1 && (
        <AdPromotionPageHeader
          currentStep={currentStep}
          selectedAlgorithmType={selectedAlgorithmType}
          selectedLabelKey={AD_SALES_TYPE_CONFIGS.find(c => c.type === selectedAlgorithmType)?.labelKey}
          onGoBack={handleGoBack}
          onViewOrders={() => {
            const typeName = RECOMMEND_TYPE_CONFIGS.find(c => c.type === selectedAlgorithmType)?.name || ''
            navigate(buildOrderUrl(typeName))
          }}
          t={t}
        />
      )}

      {/* 頂部經營指標模塊：虛擬推廣金與可用贈送按品牌分卡（集團口徑，不依賴已選門店），
          權重分按門店查詢後才顯示；只在卡片列表層呈現，進入選購子頁後不干擾購買動線。 */}
      {currentStep === 0 && (
        <Suspense fallback={<div className="merchant-promotion-gate"><Spin size="small" /> {tc('merchantPromotion:loading')}</div>}>
          <PromotionPurchaseMetrics businessType={merchantBusinessType(tabBusiness)} />
        </Suspense>
      )}

      {/* Step 1: 选择广告类型；业务频道由页内 Tab 切换（与广告投放同源），无该业务的 Tab 禁用。 */}
      {currentStep === 0 && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '5px 24px' }}>
          <Tabs
            activeKey={selectedTab}
            onChange={key => setTabChoice(key as AdSalesTab)}
            items={[
              {
                key: 'delivery',
                label: t('deliveryTab'),
                disabled: !supportsDelivery,
                children: (
                  <AdPromotionCardList
                    configs={AD_SALES_TYPE_CONFIGS.filter(config => DELIVERY_CARD_TYPES.includes(config.type))}
                    cardOrder={deliveryCardOrder}
                    selectedAlgorithmType={selectedAlgorithmType}
                    onCardClick={handleGoToPurchase}
                    onViewOrders={(config) => navigate(buildCardUrl(config.name))}
                    onBuy={handleGoToPurchase}
                    isPurchasable={isPurchasable}
                    displayConfigs={displayConfigs}
                    orderReadonly
                    t={t}
                  />
                ),
              },
              {
                key: 'groupBuy',
                label: t('groupBuyTab'),
                disabled: !supportsGroupBuy,
                children: (
                  <AdPromotionCardList
                    configs={AD_SALES_TYPE_CONFIGS.filter(config => GROUP_BUY_CARD_TYPES.includes(config.type))}
                    cardOrder={groupBuyCardOrder}
                    selectedAlgorithmType={selectedAlgorithmType}
                    onCardClick={handleGoToPurchase}
                    onViewOrders={(config) => navigate(buildCardUrl(config.name))}
                    onBuy={handleGoToPurchase}
                    isPurchasable={isPurchasable}
                    displayConfigs={displayConfigs}
                    orderReadonly
                    t={t}
                  />
                ),
              },
            ]}
          />
        </Card>
      )}

      {/* Step 2: 選擇贈送推廣天數並提交訂單 - 新店廣告 */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.NEW_STORE_AD && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          <NewStoreDayPicker viewOrdersUrl={viewOrdersUrl} />
        </Card>
      )}

      {/* Step 2: 选择皮肤套件并购买 - 人氣商家 */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          {selectedTab === 'groupBuy' ? <PopularSkinPickerGb viewOrdersUrl={viewOrdersUrl} /> : <PopularSkinPicker viewOrdersUrl={viewOrdersUrl} />}
        </Card>
      )}

      {/* Step 2: 选择标签并购买 - 金字招牌 */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.GOLDEN_SIGNBOARD && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          <GoldenSignboardLabelPicker viewOrdersUrl={viewOrdersUrl} allowedChannels={tabOrderChannels(selectedTab)} />
        </Card>
      )}

      {/* Step 2: 流量包選購 - 投流廣告（团购 Tab 下先选推广对象，与星星同层同维度） */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.TRAFFIC_AD && selectedTab === 'groupBuy' && (
        <>
          <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '0 24px' }}>
            <Tabs
              activeKey={groupBuyTrafficTarget}
              onChange={key => setGroupBuyTrafficTarget(key as 'store' | 'product')}
              items={[
                { key: 'store', label: tc('algorithm:targetStore') },
                { key: 'product', label: tc('algorithm:targetProduct') },
              ]}
            />
          </Card>
          <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
            <TrafficPackagePicker
              key={groupBuyTrafficTarget}
              viewOrdersUrl={viewOrdersUrl}
              allowedChannels={GROUP_BUY_TRAFFIC_BIZ_CHANNELS}
              entryLine="groupBuy"
              targetType={groupBuyTrafficTarget === 'product' ? 2 : 1}
            />
          </Card>
        </>
      )}

      {/* Step 2: 流量包選購 - 投流廣告（外卖 Tab 保持旧行为） */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.TRAFFIC_AD && selectedTab !== 'groupBuy' && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          <TrafficPackagePicker
            viewOrdersUrl={viewOrdersUrl}
            /* 投流廣告的業務頻道必須跟隨入口 Tab：外賣到家 Tab 不得售賣團購到店（服務端還會按門店頻道再裁一次） */
            allowedChannels={DELIVERY_TRAFFIC_BIZ_CHANNELS}
            entryLine="delivery"
          />
        </Card>
      )}

      {/* Step 2: 选择时段并购买 - 時段推薦 */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.TIME_SLOT_AD && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          <TimeSlotAdPicker viewOrdersUrl={viewOrdersUrl} allowedChannels={[RecommendChannel.DELIVERY]} />
        </Card>
      )}

      {/* Step 2: 团购到店无敌星星 —— 推广对象切换（子页签样式与销售定价列表一致；门店/商品均复用格子选购，锁定团购频道） */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR && selectedTab === 'groupBuy' && (
        <>
          <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '0 24px' }}>
            <Tabs
              activeKey={groupBuyStarTarget}
              onChange={key => setGroupBuyStarTarget(key as 'store' | 'product')}
              items={[
                { key: 'store', label: tc('algorithm:targetStore') },
                { key: 'product', label: tc('algorithm:targetProduct') },
              ]}
            />
          </Card>
          {selectedInventory && (
            <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
              <DateTimeGrid
                key={groupBuyStarTarget}
                inventoryItem={selectedInventory}
                fixedChannel={RecommendChannel.GROUP_BUY}
                productMode={groupBuyStarTarget === 'product'}
                dayMode
                viewOrdersUrl={viewOrdersUrl}
              />
            </Card>
          )}
        </>
      )}

      {/* Step 2: 选择时段并加购 - 無敵星星（团购 Tab 的商品/门店分支已在上方单独渲染） */}
      {currentStep === 1 && selectedAlgorithmType !== AlgorithmType.NEW_STORE_AD && selectedAlgorithmType !== AlgorithmType.POPULAR_MERCHANT_KA && selectedAlgorithmType !== AlgorithmType.GOLDEN_SIGNBOARD && selectedAlgorithmType !== AlgorithmType.TRAFFIC_AD && selectedAlgorithmType !== AlgorithmType.TIME_SLOT_AD && !(selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR && selectedTab === 'groupBuy') && selectedInventory && selectedInventory.algorithmType !== AlgorithmType.HOT_REVIVE_AD && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          <DateTimeGrid
            inventoryItem={selectedInventory}
            allowedChannels={DELIVERY_STAR_CHANNELS}
            viewOrdersUrl={viewOrdersUrl}
          />
        </Card>
      )}

      {/* Step 2: 选择日期并加购 - 盤活復蘇 */}
      {currentStep === 1 && selectedInventory && selectedInventory.algorithmType === AlgorithmType.HOT_REVIVE_AD && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          <DayPicker
            inventoryItem={selectedInventory}
          />
        </Card>
      )}
    </div>
  )
}

export default function PromotionSalesConfig() {
  const { t } = useTranslation('merchantPromotion')
  const location = useLocation()
  const { ready, loading, error, needsStoreSelection } = useMerchantSession()
  const purchasePath = `/promotion-sales-config${location.search}`
  /**
   * 明細頁深鏈：只保留門店上下文（storeCode/brand/biz），丟掉購買流程的 type/tab 與舊頁內 ledger 參數，
   * 否則返回門店推廣時會被 getInitialState 領進某個廣告的選購子頁、或把團購 Tab 誤切成外賣。
   * 推廣金（集團+品牌維度）與贈送（門店維度）已拆成兩個二級菜單，不再共用頁內 Tab。
   */
  const detailPath = (base: string) => {
    const params = new URLSearchParams(location.search)
    params.delete('type')
    params.delete('tab')
    params.delete('ledger')
    const query = params.toString()
    return `${base}${query ? `?${query}` : ''}`
  }
  const creditsPath = () => detailPath('/promotion-sales-config/credits')
  const giftLedgerPath = () => detailPath('/promotion-sales-config/gift-ledger')

  if (location.pathname === '/promotion-sales-config/purchase') {
    return <Navigate to={purchasePath} replace />
  }
  // 舊「推廣經營」概覽與獨立推廣金路由一律收斂到推廣金明細菜單，保留既有深鏈與書籤
  if (location.pathname === '/promotion-sales-config/overview' || location.pathname === '/promotion-sales-config/insights' || location.pathname === '/promotion-sales-config/balance') {
    return <Navigate to={creditsPath()} replace />
  }
  // 舊贈送路由與舊明細頁的 ?ledger=gift 深鏈都落到獨立贈送明細菜單
  if (location.pathname === '/promotion-sales-config/gift') {
    return <Navigate to={giftLedgerPath()} replace />
  }
  if (location.pathname === '/promotion-sales-config/credits' && new URLSearchParams(location.search).get('ledger') === 'gift') {
    return <Navigate to={giftLedgerPath()} replace />
  }

  // 門店推廣（購買入口）：去掉頂部全局門店/品牌/頻道條，卡片直接呈現，頻道由頁內 Tab 切換；
  // 門店/品牌上下文在各選購頁內選擇。購買頁不依賴已選門店（門店組合兜底資格），故不走 ready 門禁。
  // PromotionPurchase 自帶 .content-area（含 loading/error/empty 分支），這裡不再套一層，否則雙層卡片雙倍內距。
  if (location.pathname === '/promotion-sales-config') {
    return <PromotionPurchase />
  }

  // 推廣金明細：集團+品牌錢包維度，不依賴已選門店（品牌在頁內查詢區切換），
  // 故不套全局上下文條與 ready 門禁；會話 loading/error/無門店由頁面自身兜底。
  if (location.pathname === '/promotion-sales-config/credits') {
    return (
      <div className="content-area">
        <Suspense fallback={<div className="merchant-promotion-gate">{t('loading')}</div>}>
          <PromotionCreditsDetail />
        </Suspense>
      </div>
    )
  }

  // 贈送明細：門店維度獨立菜單，集團/品牌/門店選擇已入頁內查詢區，不再套全局上下文條；
  // 會話門禁由頁面自帶（未選店時查詢區仍可選店，賬本區給選店提示）。
  if (location.pathname === '/promotion-sales-config/gift-ledger') {
    return (
      <div className="content-area">
        <Suspense fallback={<div className="merchant-promotion-gate">{t('loading')}</div>}>
          <PromotionGiftDetailPage />
        </Suspense>
      </div>
    )
  }

  // 權重分明細：門店維度獨立列表頁，Tab/查詢區/統計卡片均由頁面自帶，不再套全局上下文條。
  if (location.pathname === '/promotion-sales-config/score') {
    return (
      <div className="content-area">
        <Suspense fallback={<div className="merchant-promotion-gate">{t('loading')}</div>}>
          <PromotionScoreDetail />
        </Suspense>
      </div>
    )
  }

  // 訂單子頁：門店維度，仍需門店上下文，保留全局上下文條與 ready 門禁。
  return (
    <div className="content-area">
      <MerchantContextBar />
      {!ready && (
        <div className="merchant-promotion-gate">
          {loading ? t('loadingStores') : needsStoreSelection ? t('selectStoreHint') : error ? t('loadFailed') : t('noBrand')}
        </div>
      )}
      {ready && (
        <Suspense fallback={<div className="merchant-promotion-gate">{t('loading')}</div>}>
          <Routes>
            <Route path="orders" element={<PromotionOrders />} />
            <Route path="*" element={<Navigate to="/promotion-sales-config" replace />} />
          </Routes>
        </Suspense>
      )}
    </div>
  )
}
