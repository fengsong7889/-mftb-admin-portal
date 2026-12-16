/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { getAdDisplay } from './adDisplay'

/**
 * 购买界面顶部的「活动示例图」（图5）。
 * 未配置时显示占位而不是留白：运营一眼能看出这张图还没在后台配。
 */
export default function AdExampleBanner({ channel, algoType }: { channel: number; algoType: number }) {
  const display = getAdDisplay(channel, algoType)
  if (display.exampleImg) {
    return <img className="ap-example-img" src={display.exampleImg} alt="活動示例圖" />
  }
  return (
    <div className="ap-img-placeholder is-example" role="img" aria-label="活動示例圖（未配置）">
      <span>活動示例圖</span>
      <em>購買界面頂部展示 · 在後台「銷售定價」卡片齒輪上傳</em>
    </div>
  )
}
