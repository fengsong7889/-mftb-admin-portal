/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP 购买动线的前置校验与错误文案（纯逻辑，供各购买页复用）
 *
 * 单独成文件：组件文件混导出函数会触发 react-refresh/only-export-components。
 */
import { BIZ_CHANNEL_LABEL_MAP } from '@/constants/bizChannel'

/**
 * 门店未开通指定业务频道时返回该频道名称，否则返回 null。
 *
 * 只做体验层前置拦截（打开结算面板前就给出提示），不是安全边界：投流下单服务端仍按门店真实频道裁决。
 * 门店频道字段缺失（旧会话缓存）或频道码未知时不拦，交给服务端判定，避免误挡可购广告。
 *
 * @param store 当前门店；bizChannel 为逗号分隔的业务频道码（1=美食外賣 2=超市百貨 3=團購到店）
 * @param bizChannelCode 广告所属业务频道码
 */
export function closedStoreChannelLabel(
  store: { bizChannel?: string | null } | null | undefined,
  bizChannelCode: string | null | undefined,
): string | null {
  if (!store || store.bizChannel == null || !bizChannelCode) return null
  const opened = store.bizChannel.split(',').map((value) => value.trim()).filter(Boolean)
  if (opened.includes(bizChannelCode)) return null
  return BIZ_CHANNEL_LABEL_MAP[bizChannelCode] ?? null
}

/** 门店未开通频道时的壳内提示文案 */
export function channelClosedMessage(channelLabel: string, adTypeLabel: string): string {
  return `當前門店未開通${channelLabel}頻道，無法購買此頻道的${adTypeLabel}`
}

/**
 * 静默请求失败时的可读文案。
 *
 * 静默后全局拦截器不再弹窗：业务错误的 Error.message 就是后端提示，直接展示；
 * HTTP 层错误按状态码给人话，不把「Request failed with status code 500」这类英文原文抛给商家。
 * 断线/超时的 message 已由 request.ts 就地改写成人话，原样使用。
 */
export function readableRequestError(error: unknown, fallback: string): string {
  const response = (error as { response?: { status?: number; data?: { message?: unknown } } } | null)?.response
  if (response?.status != null) {
    const backendMessage = typeof response.data?.message === 'string' ? response.data.message : ''
    if (response.status === 403) return backendMessage || '您沒有權限執行此操作'
    if (response.status >= 500) return '服務器異常，請稍後重試'
    return backendMessage || fallback
  }
  return error instanceof Error && error.message ? error.message : fallback
}
