/**
 * 推廣訂單共享頁面頭部組件
 *
 * 提取 PromotionOrderManage 和 PromotionOrderManageStandalone 中相同的頁面頭部樣式。
 */
import { Button } from 'antd'
import { ArrowLeftOutlined, ShoppingCartOutlined } from '@ant-design/icons'
import { RECOMMEND_TYPE_ICON, RecommendType } from './constants'
import type { AlgorithmType } from '@mftb/contracts/recommendConstants'

export interface PromotionOrderPageHeaderProps {
  t: (key: string, opts?: Record<string, unknown>) => string
  orderType: string
  orderTypeKey: AlgorithmType | undefined
  recommendTypeLabel: (key: AlgorithmType) => string
  onBack: () => void
  onBuyAd: () => void
}

export function PromotionOrderPageHeader({
  t,
  orderType,
  orderTypeKey,
  recommendTypeLabel,
  onBack,
  onBuyAd,
}: PromotionOrderPageHeaderProps) {
  return (
    <div style={{
      position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
      borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
      overflow: 'hidden',
    }}>
      <div style={{
        height: 3, background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
        backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
      }} />
      <div style={{
        padding: '16px 24px', display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', animation: 'headerFadeSlideIn 0.5s ease',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Button type="primary" icon={<ArrowLeftOutlined />}
            onClick={onBack}
            style={{
              backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
              borderRadius: 8, height: 36, padding: '0 16px',
              display: 'flex', alignItems: 'center', gap: 6,
              boxShadow: '0 2px 6px rgba(232,114,12,0.25)',
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            }}>{t('common.back')}</Button>
          <div style={{ width: 1, height: 20, background: '#E8E8E8' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('promotionOrderManage.orderListTitle')}</h2>
            {orderType && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '3px 12px', background: 'var(--warning-soft)',
                border: '1px solid var(--warning-border)', borderRadius: 4,
                fontSize: 13, color: 'var(--brand)', fontWeight: 500,
              }}>
                {orderTypeKey !== undefined && <span style={{ fontSize: 14 }}>{RECOMMEND_TYPE_ICON[orderTypeKey as RecommendType]}</span>}
                {/* 时段推荐在标题标签上显示简称「時段推薦」；recommendTypeLabel 仍保留全称，
                    因为查询区靠它与 URL 参数 orderType 比对过滤，改全称会让该类型订单筛不出来 */}
                {orderTypeKey !== undefined
                  ? (orderTypeKey === RecommendType.TIME_SLOT_AD ? t('recommend:timeSlotAdName') : recommendTypeLabel(orderTypeKey))
                  : orderType}
              </div>
            )}
          </div>
        </div>
        <Button type="primary" icon={<ShoppingCartOutlined />}
          onClick={onBuyAd}
          style={{
            backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
            borderRadius: 8, height: 36, padding: '0 18px',
            boxShadow: '0 2px 6px rgba(232,114,12,0.25)',
            transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            display: 'flex', alignItems: 'center', gap: 6,
          }}>{t('promotionOrderManage.buyAd')}</Button>
      </div>
    </div>
  )
}
