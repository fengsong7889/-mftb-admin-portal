/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

/**
 * APP 广告展示素材（活动封面图 / 活动示例图 / 活动介绍图 / 广告宣传语）。
 *
 * 真源在后台「销售定价」每个广告卡片的展示配置里（卡片右上角齿轮），
 * 粒度 = 广告类型 + 频道（与销售定价的外卖/团购两个卡片组一一对应）。
 *
 * ⚠️ 第一阶段：配置尚未接入后端，统一返回空值，界面按「未配置」显示占位，不伪造图片。
 *    第二阶段改为按 (channel, algoType) 读 biz_ad_display_config。
 */
export interface AdDisplayConfig {
  /** 图1：活动封面图（1000×600），APP 广告入口卡片图 */
  coverImg?: string
  /** 图5：活动示例图，购买界面顶部展示 */
  exampleImg?: string
  /** 图2：活动介绍图（1920×1080），点「立即報名」进入的介绍页（纯图） */
  introImg?: string
  /** 广告宣传语：卡片名称下方两行文案；未配置时沿用现有 i18n 文案 */
  slogan?: string
}

const EMPTY: AdDisplayConfig = {}

/**
 * 取某个广告在 APP 上的展示素材。
 * @param channel 业务频道（与销售定价卡片组一致：1=外卖 2=团购）
 * @param algoType 广告类型（AlgorithmType）
 */
export function getAdDisplay(_channel: number, _algoType: number): AdDisplayConfig {
  // TODO(第二阶段): 接入 /api/ad/display-config，按 (channel, algoType) 取数
  return EMPTY
}
