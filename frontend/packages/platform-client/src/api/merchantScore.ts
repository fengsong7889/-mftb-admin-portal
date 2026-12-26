/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { MerchantScoreBusinessType, MerchantStoreScoreSource } from '@mftb/contracts/merchantScore'
import request, { SILENT_HEADER } from './request'

export interface MerchantStoreScoreQuery {
  businessType: MerchantScoreBusinessType
  brand: string
  storeCode: string
}

/** 按业务类型读取商家端权重分所需的自然流量参数与授权门店范围。 */
export async function fetchMerchantStoreScoreSource(params: MerchantStoreScoreQuery, signal?: AbortSignal) {
  return request.get<unknown, MerchantStoreScoreSource>('/ad/merchant-score/store-source', {
    params,
    signal,
    headers: { [SILENT_HEADER]: '1' },
  })
}
