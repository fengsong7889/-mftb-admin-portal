/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { useCallback, useEffect, useState } from 'react'
import { fetchAdOrderPromotionData, type AdOrderPromotionReport } from '../api/adPromotion'

/** 两端共用的读取生命周期：换订单即时隔离旧结果，请求失败不生成本地 Mock。enabled=false 时不触网（交付预览注入 previewReport）。 */
export function useAdPromotionReport(orderNo?: string | null, opts?: { enabled?: boolean; previewReport?: AdOrderPromotionReport | null }) {
  const enabled = opts?.enabled ?? true
  const previewReport = opts?.previewReport ?? null
  const [data, setData] = useState<AdOrderPromotionReport | null>(previewReport)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  const reload = useCallback(() => setRetry(value => value + 1), [])
  useEffect(() => {
    if (!enabled) { setData(previewReport); setLoading(false); setError(false); return }
    let active = true
    setData(null)
    setError(false)
    setLoading(!!orderNo)
    if (!orderNo) return () => { active = false }
    fetchAdOrderPromotionData(orderNo)
      .then(value => { if (active) setData(value) })
      .catch(() => { if (active) setError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [orderNo, retry, enabled, previewReport])
  return { data: !enabled ? previewReport : (data?.orderNo === orderNo ? data : null), loading, error, reload }
}
