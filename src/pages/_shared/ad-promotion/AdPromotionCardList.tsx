import { useState } from 'react'
import { Tag, Button } from 'antd'
import { ShoppingCartOutlined, ReconciliationOutlined, PictureOutlined } from '@ant-design/icons'
import { ALGO_CARD_COLOR_MAP, AlgorithmType } from '@mftb/contracts/recommendConstants'
import { HERO_CARD_STYLES, renderHeroMark } from './heroCardStyles'
import { putSoldOutLast } from './soldOutOrdering'
import AdPromotionDescription from './AdPromotionDescription'
import AdCardCover from './components/AdCardCover'
import AdMaterialModal from './components/AdMaterialModal'
import type { useCardOrder } from '@/hooks/useCardOrder'
import type { AdDisplayConfig } from '@/api/adPromotion'
import type { RecommendTypeConfig } from './types'

/**
 * 广告推广卡片列表 — 共享渲染组件
 *
 * 提取自 AdSales/index.tsx 与 PromotionSalesConfig/index.tsx 中
 * 几乎完全相同的卡片网格 JSX（delivery / groupBuy 两个 Tab 共用）
 *
 * 展示素材（封面图 / 宣传语 / 介绍图）来自销售定价「廣告設置」落库的配置：
 * - 封面图作底图替换渐变（未配置回落渐变）；
 * - 宣传语覆盖卡片两行文案（未配置回落 i18n）；
 * - 介紹圖通過卡片右下角「素材」按鈕在彈窗內查看；新店廣告額外展示廣告級示例圖。
 */
export function AdPromotionCardList({
  configs,
  cardOrder,
  selectedAlgorithmType,
  onCardClick,
  onViewOrders,
  onBuy,
  t,
  isPurchasable,
  displayConfigs,
  orderReadonly,
}: {
  configs: RecommendTypeConfig[]
  cardOrder: ReturnType<typeof useCardOrder>
  selectedAlgorithmType: number | null
  onCardClick: (config: RecommendTypeConfig) => void
  onViewOrders: (config: RecommendTypeConfig) => void
  onBuy: (config: RecommendTypeConfig) => void
  t: (key: string, opts?: Record<string, unknown>) => string
  /** 卡片級銷售總開關：返回 false 時該廣告停售（置灰 + 角標 + 購買入口禁用）；未傳視為全部可售 */
  isPurchasable?: (config: RecommendTypeConfig) => boolean
  /** 本頻道已登記的展示配置（封面/宣傳語/介紹圖/示例圖）；未傳則全部回落默認樣式 */
  displayConfigs?: AdDisplayConfig[]
  /** 只讀順序：true 時卡片不可拖拽（順序真源在銷售定價，避免在本菜單誤改全局排序） */
  orderReadonly?: boolean
}) {
  /** 正在查看素材的卡片配置；null 表示彈窗關閉 */
  const [materialConfig, setMaterialConfig] = useState<AdDisplayConfig | null>(null)

  /** 停售判定單一真源：渲染置灰/角標與列表沉底排序共用同一個口徑，避免兩處漂移 */
  const isSoldOut = (config: RecommendTypeConfig) => !!(config.enabled && isPurchasable && !isPurchasable(config))

  return (
    <div className="algo-card-stage" style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
      gap: 16,
    }}>
      {putSoldOutLast(cardOrder.sortCards(
        configs,
        config => config.type,
      ), isSoldOut).map(config => {
        /** hero 款：与算法库共用同一套渐变/徽记（heroCardStyles）；按钮保持本菜单自身的 查看訂單/購買廣告 */
        const hero = HERO_CARD_STYLES[config.type]
        /** 銷售定價關掉該廣告的總開關後，本菜單停售：整卡去色 + 角標 + 購買入口禁用（查看訂單仍可用），且沉到列表末尾 */
        const off = isSoldOut(config)
        const display = displayConfigs?.find(item => item.algoType === config.type)
        const hasMaterial = !!(display?.introImg || (config.type === AlgorithmType.NEW_STORE_AD && display?.exampleImg))
        return (
        <div
          key={config.type}
          className={`algo-card-wrapper${hero ? ` algo-card-hero algo-card-hero--${hero.variant}` : ` algo-card-wrapper--${ALGO_CARD_COLOR_MAP[config.type]}`}${!config.enabled ? ' disabled' : ''}${off ? ' ad-card-off' : ''}`}
          onClick={() => onCardClick(config)}
          style={selectedAlgorithmType === config.type ? { outline: '2px solid #1890ff', outlineOffset: -2 } : undefined}
          {...(orderReadonly ? {} : cardOrder.getDragProps(config.type))}
        >
          {/* 跨命名空間顯式寫法：消費方（廣告銷售/店鋪隨心推）傳的是 adSales 的 t，點號寫法不會回退到 translation */}
          {off && <span className="ad-card-off-badge">{t('recommend:adDisplay.offBadge')}</span>}
          <div className="algo-card-inner" style={hero ? { background: hero.gradient, ...(off ? { paddingTop: 40 } : {}) } : undefined}>
            {/* 封面底圖層：未配置或加載失敗不渲染，inner 的漸變底即兜底 */}
            <AdCardCover objectKey={display?.coverImg} />
            <div className="algo-card-icon">{hero ? renderHeroMark(config.type) : config.icon}</div>
            <h3 className="algo-card-title">{config.labelKey ? t(config.labelKey) : config.name}</h3>
            <AdPromotionDescription type={config.type} text={display?.slogan} />
            <div className="algo-card-tag">
              {!config.enabled && (
                <Tag color="default">{t('comingSoon')}</Tag>
              )}
              {config.enabled && (
                /* 按鈕行與「銷售定價」卡片同一套玻璃膠囊（.ad-card-actions / .ad-card-action-btn） */
                <div className="ad-card-actions">
                  <Button
                    className="ad-card-action-btn"
                    size="small"
                    icon={<ReconciliationOutlined />}
                    onClick={(e) => {
                      e.stopPropagation()
                      onViewOrders(config)
                    }}
                  >
                    {t('viewOrders')}
                  </Button>
                  <Button
                    className="ad-card-action-btn"
                    size="small"
                    icon={<ShoppingCartOutlined />}
                    disabled={off}
                    onClick={(e) => {
                      e.stopPropagation()
                      onBuy(config)
                    }}
                  >
                    {t('buyAd')}
                  </Button>
                </div>
              )}
            </div>
            {/* 素材入口：介紹圖/示例圖任一已配置才出現；銷售定價本身不掛（抽屜裏已能看） */}
            {hasMaterial && (
              <Button
                className="ad-card-action-btn"
                size="small"
                icon={<PictureOutlined />}
                title={t('recommend:adDisplay.materialBtn')}
                aria-label={t('recommend:adDisplay.materialBtn')}
                onClick={(e) => {
                  e.stopPropagation()
                  setMaterialConfig(display ?? null)
                }}
                style={{ position: 'absolute', right: 14, bottom: 14, zIndex: 3 }}
              />
            )}
          </div>
        </div>
        )
      })}
      <AdMaterialModal config={materialConfig} onClose={() => setMaterialConfig(null)} />
    </div>
  )
}
