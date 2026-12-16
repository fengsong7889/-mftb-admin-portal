/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import request, { SILENT_HEADER } from './request'

/**
 * 商家入驻申请表单（免登提交）。
 *
 * 电话只传号码本体，`+853` 由服务端拼接后落库，避免同一家店因为前端拼法不同落成两条。
 * 业务频道传码值（1=美食外賣 2=超市百貨 3=團購到店），与门店主数据同一口径。
 */
export interface MerchantApplyPayload {
  /** 聯繫人 */
  contact: string
  /** 聯繫電話（不含国家码） */
  phone: string
  /** 門店名稱 */
  storeName: string
  /** 門店地址 */
  address: string
  /** 業務頻道码值 */
  bizChannel: string
  /** 滑块安全验证签发的一次性 Token */
  captchaToken: string
}

/**
 * 提交商家入驻申请。
 *
 * 免登端点：请求不带任何令牌，服务端按 IP 限流 + 一次性 captchaToken + 业务幂等三道防线裁决。
 * 静默请求：限流、验证失效、重复提交等错误由申请屏自己提示，避免全局拦截器重复弹。
 */
export async function submitMerchantApply(payload: MerchantApplyPayload) {
  return request.post<unknown, void>('/merchant-apply', payload, {
    headers: { [SILENT_HEADER]: '1' },
  })
}
