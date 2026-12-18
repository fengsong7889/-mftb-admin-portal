/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useAdDisplayImageUrl } from '../_shared/ad-promotion/adDisplayAssets'
import { useAdDisplay } from './adDisplay'

/**
 * 购买界面顶部的「活动示例图」（图5）。
 * 仅在后台已配置时展示；未配置时不渲染占位。
 */
export default function AdExampleBanner({
  channel,
  algoType,
  brand,
  exampleImg,
}: {
  channel: number
  algoType: number
  brand?: string | null
  exampleImg?: string | null
}) {
  const display = useAdDisplay(channel, algoType, brand)
  const exampleUrl = useAdDisplayImageUrl(exampleImg || display?.exampleImg)
  return exampleUrl
    ? <img className="ap-example-img" src={exampleUrl} alt="活動示例圖" />
    : null
}
