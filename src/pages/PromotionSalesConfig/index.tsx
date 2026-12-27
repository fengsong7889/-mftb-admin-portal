import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, message, Tabs } from 'antd'
import { useNavigate, useSearchParams } from 'react-router-dom'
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
import { DELIVERY_TAB_CHANNELS, GROUP_BUY_TAB_CHANNELS, DELIVERY_STAR_CHANNELS, DELIVERY_TRAFFIC_BIZ_CHANNELS, GROUP_BUY_TRAFFIC_BIZ_CHANNELS, buildAdSalesOrderUrl, tabOrderChannels, type AdSalesTab } from '../_shared/ad-promotion/gridConstants'
import { AdPromotionCardList } from '../_shared/ad-promotion/AdPromotionCardList'
import { fetchAdDisplayConfigList, setAdSalesListContext, type AdDisplayConfig } from '@/api/adPromotion'
import { AdPromotionPageHeader } from '../_shared/ad-promotion/AdPromotionPageHeader'
import { TIME_SLOT_AD_LABEL_KEY } from '../_shared/ad-promotion/types'

/**
 * 店鋪隨心推（店鋪經營系統 · 購買入口）
 *
 * 購買流程與 UI 佈局與「廣告銷售」完全同源：兩個菜單共用同一批選購頁組件，
 * 差別只在入口與門店口徑——
 *  - 廣告銷售是平台運營視角；店鋪隨心推是商家/員工自助視角；
 *  - 門店下拉的資料來源仍是 /api/stores，由後端按當前登錄帳號收斂（商家帳號只見關聯門店），
 *    前端不做任何門店過濾，也不把前端過濾當安全邊界。
 *
 * ⚠️ 歷史教訓：早期版本給各選購頁傳 storeMode 隱藏「門店名稱/歸屬BD」並把柵格收成 2 列，
 * 但選購頁的查詢與下單仍強制要求門店，導致「購買廣告」點了沒反應、查詢被攔、下單靜默失敗。
 * 現已與廣告銷售逐字段對齊：門店與歸屬BD 一律展示，柵格 4 列。
 */

// 僅覆蓋廣告銷售菜單的展示名，name 繼續用於路由參數與訂單篩選。
const AD_SALES_TYPE_CONFIGS = RECOMMEND_TYPE_CONFIGS.map(config => (
  config.type === AlgorithmType.TIME_SLOT_AD
    ? { ...config, labelKey: TIME_SLOT_AD_LABEL_KEY }
    : config
))

// 根据URL参数计算初始状态
const getInitialState = (searchParams: URLSearchParams) => {
  // 直达链接（列表页「購買廣告」）要回到进入时的那个 Tab，否则团购单会被领到外卖库存上
  const tabParam = searchParams.get('tab')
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

export default function PromotionSalesConfig() {
  const { t } = useTranslation('adSales')
  const { t: tc } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const initial = getInitialState(searchParams)
  const [currentStep, setCurrentStep] = useState(initial.step)
  const [selectedAlgorithmType, setSelectedAlgorithmType] = useState<AlgorithmType | null>(initial.algorithmType)
  const [selectedInventory, setSelectedInventory] = useState<InventoryItem | null>(initial.inventory)
  const [selectedApp, _setSelectedApp] = useState<AppType | null | undefined>(null)
  const [selectedTab, setSelectedTab] = useState<AdSalesTab>(initial.tab)
  // 团购星星选购的推广对象：门店与商品均复用外卖格子页（锁定团购频道），商品模式选集团+商品不选门店
  const [groupBuyStarTarget, setGroupBuyStarTarget] = useState<'store' | 'product'>('store')

  // 卡片排序：真源在「銷售定價」（menuKey=waterfall），本菜單只讀展示、不允許拖拽改全局顺序
  const deliveryCardOrder = useCardOrder('waterfall-card-order-delivery', DELIVERY_CARD_TYPES, 'waterfall')
  const groupBuyCardOrder = useCardOrder('waterfall-card-order-groupBuy', GROUP_BUY_CARD_TYPES, 'waterfall')

  /** 展示配置（銷售總開關/封面/宣傳語/介紹圖/示例圖）：與廣告銷售同一份真源，按頻道取 */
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
  /** 卡片級銷售總開關：銷售定價關掉該廣告即停售，本菜單同步置灰/角標/禁用購買（與廣告銷售同口徑） */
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
  const buildOrderUrl = (typeName: string) => buildAdSalesOrderUrl(typeName, selectedTab)
  const buildCardUrl = (name: string) => buildAdSalesOrderUrl(name, selectedTab)
  /** 当前选中类型的订单列表地址：选购子页的「查看訂單」统一用它，避免各处自己拼 URL 漏掉频道范围 */
  const viewOrdersUrl = buildOrderUrl(RECOMMEND_TYPE_CONFIGS.find(c => c.type === selectedAlgorithmType)?.name || '')

  return (
    <div className="content-area">
      {/* 页面标题 */}
      <AdPromotionPageHeader
        currentStep={currentStep}
        selectedAlgorithmType={selectedAlgorithmType}
        selectedLabelKey={AD_SALES_TYPE_CONFIGS.find(c => c.type === selectedAlgorithmType)?.labelKey}
        description={currentStep === 0 ? t('adSalesDesc') : undefined}
        onGoBack={handleGoBack}
        onViewOrders={() => {
          const typeName = RECOMMEND_TYPE_CONFIGS.find(c => c.type === selectedAlgorithmType)?.name || ''
          navigate(buildOrderUrl(typeName))
        }}
        t={t}
      />

      {/* Step 1: 选择广告类型 */}
      {currentStep === 0 && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '5px 24px' }}>
          <Tabs
            activeKey={selectedTab}
            onChange={(key) => setSelectedTab(key as AdSalesTab)}
            items={[
              {
                key: 'delivery',
                label: t('deliveryTab'),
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

      {/* Step 2: 流量包選購 - 投流廣告 */}
      {currentStep === 1 && selectedAlgorithmType === AlgorithmType.TRAFFIC_AD && (
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '16px 24px' }}>
          <TrafficPackagePicker
            viewOrdersUrl={viewOrdersUrl}
            /* 投流廣告的業務頻道必須跟隨入口 Tab：外賣到家 Tab 不得售賣團購到店（服務端還會按門店頻道再裁一次） */
            allowedChannels={selectedTab === 'groupBuy' ? GROUP_BUY_TRAFFIC_BIZ_CHANNELS : DELIVERY_TRAFFIC_BIZ_CHANNELS}
            entryLine={selectedTab === 'groupBuy' ? 'groupBuy' : 'delivery'}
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
