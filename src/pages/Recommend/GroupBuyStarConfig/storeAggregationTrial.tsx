/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Tag } from 'antd'
import { useTranslation } from 'react-i18next'

/** 适用门店状态：与门店推广页的四态一致（待签约 / 营业中 / 休息中 / 已下架）。 */
type StoreState = 'open' | 'resting' | 'pendingSign' | 'delisted'
/** 可服务门店：营业中与休息中（休息中可先买券、恢复营业后核销）。 */
const SERVICEABLE: readonly StoreState[] = ['open', 'resting']

/** 聚合判定：至少一家适用门店可服务才展示；全部门店不可服务（已下架 / 待签约）则不展示。 */
export function isDisplayableByStores(states: readonly StoreState[]): boolean {
  return states.some(state => SERVICEABLE.includes(state))
}

const SCENARIOS: { key: string; states: StoreState[]; fallback: string; reasonFallback: string }[] = [
  { key: 'allDelisted', states: ['delisted', 'delisted'], fallback: '全部已下架', reasonFallback: '门店不存在，商品无处核销' },
  { key: 'allPendingSign', states: ['pendingSign', 'pendingSign'], fallback: '全部待签约', reasonFallback: '门店未生效' },
  { key: 'allResting', states: ['resting', 'resting'], fallback: '全部休息中', reasonFallback: '可先买券，恢复营业后核销' },
  { key: 'partial', states: ['delisted', 'open'], fallback: '部分下架、部分正常', reasonFallback: '至少一家有效门店即可' },
]

/** 适用门店聚合状态：静态裁决说明。不落参数、不改执行口径，展示资格仍由团购业务系统裁决。 */
export default function StoreAggregationSummary() {
  const { t } = useTranslation()
  return (
    <div className="store-aggregation">
      <p className="store-aggregation__summary">
        {t('recommend.starProduct.aggNote', { defaultValue: '至少一家适用门店可服务（营业中或休息中）即可展示；全部门店不可服务时不展示。' })}
      </p>
      <div className="store-aggregation__table-wrap">
        <table className="store-aggregation__table" aria-label={t('recommend.starProduct.aggTitle', { defaultValue: '门店聚合裁决说明' })}>
          <thead>
            <tr>
              <th>{t('recommend.starProduct.aggColScene', { defaultValue: '适用门店状态' })}</th>
              <th>{t('recommend.starProduct.aggColResult', { defaultValue: '裁决' })}</th>
              <th>{t('recommend.starProduct.aggColReason', { defaultValue: '依据' })}</th>
            </tr>
          </thead>
          <tbody>
            {SCENARIOS.map(scenario => {
              const displayable = isDisplayableByStores(scenario.states)
              return (
                <tr key={scenario.key}>
                  <td>{t(`recommend.starProduct.aggPreset.${scenario.key}`, { defaultValue: scenario.fallback })}</td>
                  <td>
                    <Tag color={displayable ? 'success' : 'error'} className="store-aggregation__tag">
                      {displayable
                        ? t('recommend.starProduct.aggResultShow', { defaultValue: '可展示' })
                        : t('recommend.starProduct.aggResultHide', { defaultValue: '不展示' })}
                    </Tag>
                  </td>
                  <td>{t(`recommend.starProduct.aggReason.${scenario.key}`, { defaultValue: scenario.reasonFallback })}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
