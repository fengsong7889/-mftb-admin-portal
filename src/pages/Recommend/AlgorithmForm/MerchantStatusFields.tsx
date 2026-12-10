import { Form, InputNumber, Switch } from 'antd'
import type { Rule } from 'antd/es/form'
import { LockOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import './index.css'

/** 可配置状态的字段名即既有参数键；投流用它调 getTrafficFieldError，故必须与 TrafficFieldName 兼容。 */
type StatusFieldName = 'statusOpen' | 'statusRest' | 'statusOverwhelmed' | 'statusClosedReservation'
interface ConfigurableStatus { name: StatusFieldName; label: string; fallback: string; locked?: boolean }
interface LockedStatus { key: string; label: string; fallback: string }

/** 通用广告（外卖 / 投流 / 联盟等）：营业中锁定开启；休息打烊按是否接收预定拆分。 */
const GENERAL_CONFIGURABLE: readonly ConfigurableStatus[] = [
  { name: 'statusOpen', label: 'recommend.statusOpen', fallback: '营业中', locked: true },
  { name: 'statusRest', label: 'recommend.statusRest', fallback: '休息一会，马上回来' },
  { name: 'statusOverwhelmed', label: 'recommend.statusOverwhelmed', fallback: '爆单了，暂停接单一会' },
  { name: 'statusClosedReservation', label: 'recommend.statusClosedReservation', fallback: '休息打烊 · 接收预定' },
]
/** 团购到店 · 门店推广：只有营业中（锁定开启）与休息中（默认关闭、可手动开启）可配置。 */
const STORE_CONFIGURABLE: readonly ConfigurableStatus[] = [
  { name: 'statusOpen', label: 'recommend.starStore.statusOpenLabel', fallback: '营业中', locked: true },
  { name: 'statusRest', label: 'recommend.starStore.statusRestingLabel', fallback: '休息中' },
]
/** 强制不展示：平台统一裁决，页面只读呈现，不落可配置参数。 */
const GENERAL_LOCKED: readonly LockedStatus[] = [
  { key: 'closedNoReservation', label: 'recommend.statusClosedNoReservation', fallback: '休息打烊 · 不接收预定' },
  { key: 'pendingSign', label: 'recommend.statusPendingSign', fallback: '待签约' },
  { key: 'delisted', label: 'recommend.statusDelisted', fallback: '已下架' },
  { key: 'terminated', label: 'recommend.statusTerminated', fallback: '已终止' },
  { key: 'notOnboarded', label: 'recommend.statusNotOnboarded', fallback: '未入驻' },
]
const STORE_LOCKED: readonly LockedStatus[] = GENERAL_LOCKED.filter(item => item.key === 'pendingSign' || item.key === 'delisted')
export type MerchantStatusField = StatusFieldName

/** 统一技术周期的标签与尺寸，默认值仍由各算法决定。 */
export function ConsistencyCheckField({ readOnly = false, initialValue }: { readOnly?: boolean; initialValue?: number }) {
  const { t } = useTranslation()
  return <div className="algorithm-fields algorithm-fields--compact">
    <Form.Item name="consistencyCheckInterval" label={t('recommend.verifyDataConsistency')}
      initialValue={initialValue} rules={[{ required: true, message: t('recommend.inputRequired') }]}>
      <InputNumber min={1} max={1440} placeholder={t('recommend.minutePlaceholder')}
        suffix={t('recommend.unitMinute')} disabled={readOnly || undefined} />
    </Form.Item>
  </div>
}

interface Props {
  readOnly?: boolean
  initializeOpen?: boolean
  rulesForField?: (name: MerchantStatusField) => Rule[]
  /** general=通用广告（外卖/投流/联盟等）；store=团购到店门店推广（仅营业中与休息中可配）。 */
  variant?: 'general' | 'store'
}

/** 商家资格与展示状态：可配置开关采用紧凑双列，强制不展示收敛为锁定标签；保存口径仍由各算法决定。 */
export default function MerchantStatusFields({ readOnly = false, initializeOpen = false, rulesForField, variant = 'general' }: Props) {
  const { t } = useTranslation()
  const configurable = variant === 'store' ? STORE_CONFIGURABLE : GENERAL_CONFIGURABLE
  const locked = variant === 'store' ? STORE_LOCKED : GENERAL_LOCKED
  return (
    <div className="merchant-status" data-testid="algorithm-merchant-status">
      <div className="merchant-status__group">
        <div className="merchant-status__head">
          <span className="merchant-status__title">{t('recommend.merchantStatus.configurableTitle', { defaultValue: '可配置状态' })}</span>
          <span className="merchant-status__meta">{t('recommend.merchantStatus.execNotice', { defaultValue: '仅记录配置意图 · 执行端待接入' })}</span>
        </div>
        <div className="merchant-status__config-grid">
          {configurable.map(field => {
            const label = t(field.label, { defaultValue: field.fallback })
            return (
              <Form.Item key={field.name} name={field.name} valuePropName="checked" colon={false}
                className="merchant-status__config-item"
                label={<span className="merchant-status__label">{field.locked && <LockOutlined aria-hidden />}{label}</span>}
                initialValue={initializeOpen && field.name === 'statusOpen' ? true : undefined}
                rules={rulesForField?.(field.name)}>
                <Switch aria-label={label} checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')}
                  disabled={readOnly || field.locked || undefined} />
              </Form.Item>
            )
          })}
        </div>
      </div>

      <div className="merchant-status__group merchant-status__group--locked">
        <div className="merchant-status__head">
          <span className="merchant-status__title">{t('recommend.merchantStatus.lockedTitle', { defaultValue: '强制不展示' })}</span>
          <span className="merchant-status__meta">{t('recommend.merchantStatus.lockedMeta', { defaultValue: '平台统一裁决 · 不可开启' })}</span>
        </div>
        <div className="merchant-status__locked-list">
          {locked.map(item => (
            <span key={item.key} className="merchant-status__locked-item">
              <LockOutlined aria-hidden />
              <span>{t(item.label, { defaultValue: item.fallback })}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
