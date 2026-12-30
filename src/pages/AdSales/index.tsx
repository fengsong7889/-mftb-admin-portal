import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, message, Tabs } from 'antd'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlgorithmType, Region, RecommendChannel, AppType } from '@mftb/contracts/recommendConstants'
import { useCardOrder } from '@/hooks/useCardOrder'
import DateTimeGrid from './DateTimeGrid'
import DayPicker from './DayPicker'
import NewStoreDayPicker from './NewStoreDayPicker'
import PopularSkinPicker from './PopularSkinPicker'
import PopularSkinPickerGb from './PopularSkinPickerGb'
import GoldenSignboardLabelPicker from './GoldenSignboardLabelPicker'
import TrafficPackagePicker from './TrafficPackagePicker'
import TimeSlotAdPicker from './TimeSlotAdPicker'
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

// 仅覆盖广告投放菜单的展示名，name 继续用于路由参数与订单筛选。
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
    // 直达链接不再做前端停售拦截：停售由服务端在取定价与下单接口裁决，这里只管类型是否已开放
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

export default function AdSales() {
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
  /**
   * 团购投流选购的推广对象（批次 3）：与星星同层同维度，子页签同样取 algorithm:targetStore/targetProduct；
   * 门店模式与旧行为一致，商品模式隐藏门店选择、选集团+商品（服务端 prepareOrder 会从 biz_groupbuy_product 回取归属）。
   */
  const [groupBuyTrafficTarget, setGroupBuyTrafficTarget] = useState<'store' | 'product'>('store')

  // 卡片排序：真源在「銷售定價」（menuKey=waterfall），本菜單只讀展示、不允許拖拽改全局顺序
  const deliveryCardOrder = useCardOrder('waterfall-card-order-delivery', DELIVERY_CARD_TYPES, 'waterfall')
  const groupBuyCardOrder = useCardOrder('waterfall-card-order-groupBuy', GROUP_BUY_CARD_TYPES, 'waterfall')

  /** 卡片級銷售總開關：真源在後端 biz_ad_display_config；停售由服務端在取定價與下單時裁決 */
  const [displayConfigs, setDisplayConfigs] = useState<AdDisplayConfig[]>([])
  useEffect(() => {
    const salesChannel = selectedTab === 'groupBuy' ? 2 : 1
    // 本菜單所有選購頁的定價列表都走「可售」口徑，離開菜單時清掉以免影響銷售定價頁
    setAdSalesListContext({ salesChannel })
    fetchAdDisplayConfigList(salesChannel)
      .then(setDisplayConfigs)
      .catch(() => { /* 靜默請求：失敗按全部可售處理，服務端仍會裁決 */ })
    return () => setAdSalesListContext(null)
  }, [selectedTab])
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
    // 新店广告、人气商家、金字招牌：进入各自选购界面；投流广告：进入流量包选购界面（均无需库存数据）
    if (config.type === AlgorithmType.NEW_STORE_AD || config.type === AlgorithmType.POPULAR_MERCHANT_KA || config.type === AlgorithmType.GOLDEN_SIGNBOARD || config.type === AlgorithmType.TRAFFIC_AD || config.type === AlgorithmType.TIME_SLOT_AD) {
      setSelectedAlgorithmType(config.type)
      setSelectedInventory(null)
      // 团购投流进入时重置为门店，与星星重置同机制（避免上个会话的商品选择残留）。
      if (selectedTab === 'groupBuy' && config.type === AlgorithmType.TRAFFIC_AD) setGroupBuyTrafficTarget('store')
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
            onChange={(key) => setSelectedTab(key as 'delivery' | 'groupBuy')}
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

      {/* Step 2: 流量包選購 - 投流廣告（外卖 Tab 保持旧行为，不写 target） */}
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
