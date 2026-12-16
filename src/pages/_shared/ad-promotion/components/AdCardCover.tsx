/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { useAdDisplayImageUrl } from '../adDisplayAssets'

/**
 * 卡片封面底图层。
 *
 * 只做「背景」：absolute 铺满 inner，图片 object-fit: cover 裁切；
 * 渐变底仍留在 inner 上作为兜底，图片未配置或加载失败时整层不渲染，卡片回到现状。
 * hover 的高光/扫光/上浮都在 wrapper 上（z-index 更高），不受本层影响。
 */
export default function AdCardCover({ objectKey }: { objectKey?: string | null }) {
  const url = useAdDisplayImageUrl(objectKey)
  const [failed, setFailed] = useState(false)
  if (!url || failed) return null
  return (
    <span className="algo-card-cover">
      <img src={url} alt="" onError={() => setFailed(true)} />
    </span>
  )
}
