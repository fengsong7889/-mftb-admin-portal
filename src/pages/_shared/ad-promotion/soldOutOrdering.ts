/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

/**
 * 停售广告整体沉底（稳定分区）。
 *
 * 卡片顺序的真源是「銷售定價」的服务端排序（useCardOrder menuKey=waterfall），本函数只在
 * 渲染层把已停售的卡片挪到末尾：两组各自的相对顺序完全沿用入参顺序，也不写回持久化顺序——
 * 停售是临时状态，运营把销售总开关重新打开后卡片要原样回到原位。
 *
 * 不做成 sort 比较器的原因：比较器会参与排序稳定性判定，且日后有人给 sortCards 加次级条件
 * 就会把「沉底」语义冲掉；分区语义与排序语义解耦，两边互不影响。
 *
 * @param items 已按真源顺序排好的列表
 * @param isSoldOut 判定该项是否已停售（卡片级销售总开关被关掉）
 */
export function putSoldOutLast<T>(items: readonly T[], isSoldOut: (item: T) => boolean): T[] {
  const onSale: T[] = []
  const soldOut: T[] = []
  items.forEach(item => (isSoldOut(item) ? soldOut : onSale).push(item))
  return [...onSale, ...soldOut]
}
