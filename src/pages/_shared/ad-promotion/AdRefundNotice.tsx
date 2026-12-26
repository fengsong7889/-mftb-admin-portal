/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useTranslation } from 'react-i18next'
import './AdRefundNotice.css'

export interface AdRefundNoticeProps {
  refundEnabled?: number | boolean | null
  cancelFeeTiers?: string | null
  rules?: Array<{ remainDays: number; ratio: number }>
  refundFeePercent?: number | null
  /** 订单详情已由服务端核验成交快照；显式空梯度表示没有梯度扣费。 */
  rulesAvailable?: boolean
  mode?: 'scheduled' | 'traffic' | 'newStore'
  variant?: 'desktop' | 'mobile'
}

/** 购买前与支付确认共用只读说明；仅展示已加载配置，不执行退款或计算退款金额。 */
export default function AdRefundNotice({
  refundEnabled, cancelFeeTiers, rules, refundFeePercent, rulesAvailable, mode = 'scheduled', variant = 'desktop',
}: AdRefundNoticeProps) {
  const { t } = useTranslation()
  const mobile = variant === 'mobile'
  const denied = refundEnabled === false || refundEnabled === 2
  const allowed = refundEnabled === true || refundEnabled === 1
  if (mode !== 'newStore' && !denied && !allowed) {
    return <div className={mobile ? 'ap-sheet-rule-line' : 'ad-refund-notice-pending'}>退款配置尚未載入，請確認方案後查看。</div>
  }
  if (denied) {
    return <div className={mobile ? 'ap-revive-no-refund' : 'ad-refund-notice-denied'} role="note">
      {t('orderDetail.refundNotAllowedNotice', { defaultValue: '本訂單不支持退款，敬請知悉' })}
    </div>
  }

  // 兼容定价 JSON 与已有页面解析结果；缺失/非法配置不补造扣费比例。
  let tiers = rules ?? []
  if (!rules && cancelFeeTiers) {
    try {
      const parsed: unknown = JSON.parse(cancelFeeTiers)
      if (Array.isArray(parsed)) tiers = parsed.flatMap(item => {
        if (!item || typeof item !== 'object') return []
        const row = item as Record<string, unknown>
        if (row.remainDays == null || row.ratio == null) return []
        const remainDays = Number(row.remainDays), ratio = Number(row.ratio)
        return Number.isFinite(remainDays) && remainDays >= 0 && Number.isFinite(ratio) && ratio >= 0 && ratio <= 100
          ? [{ remainDays, ratio }] : []
      })
    } catch { /* 配置不合法时仅提示未取得规则，不推断免费退款。 */ }
  }
  const title = t('orderDetail.refundRuleTitle', { defaultValue: '訂單退款扣費比例' })
  return <section className={mobile ? 'ap-sheet-section ap-refund-notice' : 'ad-refund-notice'} aria-label={title}>
    <div className={mobile ? 'ap-sheet-section-title ap-refund-notice-title' : 'ad-refund-notice-title'}>{title}</div>
    <div className={mobile ? 'ap-sheet-rule-line' : 'ad-refund-notice-body'}>
      {mode === 'newStore' ? '新店廣告使用贈送天數抵扣，退款僅終止推廣，無推廣金回補。'
        : mode === 'traffic' ? <>
          已消耗曝光不退款，按剩餘未消耗曝光折算可退金額。
          {refundFeePercent != null && Number.isFinite(refundFeePercent)
            ? `退款手續費 ${refundFeePercent}%，實退金額為可退金額扣除手續費。`
            : '退款手續費以服務端結算為準。'}
        </>
          : tiers.length > 0 ? [...tiers].sort((a, b) => a.remainDays - b.remainDays).map((rule, index) => <span key={`${rule.remainDays}-${index}`}>
            {index > 0 && ' | '}
            {t('orderDetail.refundRuleText', { days: rule.remainDays, percent: rule.ratio, defaultValue: `推廣前 ${rule.remainDays} 天內扣 ${rule.ratio}%` })}
          </span>) : rulesAvailable ? '成交時未設定退款扣費梯度，無梯度扣費。' : '未取得退款扣費梯度，具體退款金額以服務端結算為準。'}
    </div>
  </section>
}
