/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import type { AdOrderPromotionReport, AdPromotionRecord, AdPromotionPathData, AdPromotionPathRow } from '../api/adPromotion'
import { AlgorithmType, REGION_LABEL_KEY } from '@mftb/contracts/recommendConstants'

/** 只翻译维度名称，不重算服务端保存的曝光、点击、CTR 或路径。 */
export function promotionRecordsForDisplay(report: AdOrderPromotionReport | null, translate: (key: string) => string): (AdPromotionRecord & { region: string })[] {
  return (report?.records ?? []).map(record => ({
    ...record,
    region: record.regionCode != null && REGION_LABEL_KEY[record.regionCode]
      ? translate(REGION_LABEL_KEY[record.regionCode]) : record.region ?? '-',
  }))
}

/** 指标和值的唯一展示映射；汇总只读服务端快照，不能拿金融消耗覆盖模拟效果。 */
export function promotionMetrics(report: AdOrderPromotionReport | null, algoType: number) {
  const s = report?.summary
  const visible = report != null && report.source !== 'EMPTY'
  return algoType === AlgorithmType.TRAFFIC_AD ? [
    { key: 'purchased', labelKey: 'orderDetail.statPurchasedImpressions', value: s?.purchasedImpressions },
    { key: 'consumed', labelKey: 'orderDetail.statConsumedImpressions', value: visible ? s?.consumedImpressions : undefined },
    { key: 'remaining', labelKey: 'orderDetail.statRemainingImpressions', value: visible ? s?.remainingImpressions : undefined },
    { key: 'ctr', labelKey: 'orderDetail.statAvgCtr', value: visible ? s?.averageClickRate : undefined, suffix: '%' },
  ] : [
    { key: 'exposure', labelKey: 'orderDetail.statTotalImpressions', value: visible ? s?.totalImpressions : undefined },
    { key: 'click', labelKey: 'orderDetail.statTotalClicks', value: visible ? s?.totalClicks : undefined },
    { key: 'period', labelKey: algoType === AlgorithmType.INVINCIBLE_STAR ? 'orderDetail.statPromoSlots' : 'orderDetail.statPromoDays',
      value: visible ? (algoType === AlgorithmType.INVINCIBLE_STAR ? s?.promotionSlots : s?.promotionDays) : undefined },
    { key: 'ctr', labelKey: 'orderDetail.statAvgCtr', value: visible ? s?.averageClickRate : undefined, suffix: '%' },
  ]
}

/** 整单/行范围仅聚合已保存路径，不从范围标签派生新路径。 */
export function aggregatePromotionPaths(records: { paths?: AdPromotionPathData }[]): AdPromotionPathData {
  const rows = new Map<string, AdPromotionPathRow>()
  const data: AdPromotionPathData = { rows: [], totalImpressions: 0, totalClicks: 0, unattributedImpressions: 0, unattributedClicks: 0 }
  for (const record of records) {
    const paths = record.paths
    if (!paths) continue
    data.totalImpressions += paths.totalImpressions
    data.totalClicks += paths.totalClicks
    data.unattributedImpressions += paths.unattributedImpressions
    data.unattributedClicks += paths.unattributedClicks
    for (const path of paths.rows) {
      const current = rows.get(path.waterfallId)
      if (current) { current.impressions += path.impressions; current.clicks += path.clicks }
      else rows.set(path.waterfallId, { ...path })
    }
  }
  data.rows = [...rows.values()]
  return data
}
