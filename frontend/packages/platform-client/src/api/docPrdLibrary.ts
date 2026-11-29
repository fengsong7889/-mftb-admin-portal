/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库（广告 PRD）API。
 *
 * <p>契约与后端 /doc/v3/prd-library 对齐（第二阶段落地）；后端不可用或接口尚未上线（404）时
 * 降级到本地种子 + localStorage 覆盖层，界面全链路可操作。业务错误（4xx 带响应体）不降级，
 * 由 request.ts 统一弹错。
 */
import request, { isBackendUnavailable } from './request'
import * as local from './mock/docPrd/store'
import type { AdPrdDoc, AdPrdPage, AdPrdQuery, PrdRuleChange } from './mock/docPrd/types'

export type { AdPrdDoc, AdPrdPage, AdPrdQuery, PrdChangeType, PrdRuleChange, PrdVersion } from './mock/docPrd/types'
export { CHANGE_TYPE_LABEL, nextVersion } from './mock/docPrd/types'

/** 列表查询（后端不可用时降级本地） */
export async function fetchAdPrdDocs(query: AdPrdQuery = {}): Promise<AdPrdPage> {
  try {
    return await request.get<unknown, AdPrdPage>('/doc/v3/prd-library', {
      params: {
        title: query.title?.trim() || undefined,
        adType: query.adType,
        syncStatus: query.syncStatus,
        status: query.status,
        updatedFrom: query.updatedFrom || undefined,
        updatedTo: query.updatedTo || undefined,
        page: query.page ?? 1,
        size: query.size ?? 20,
      },
    })
  } catch (err) {
    if (isBackendUnavailable(err)) return local.listDocs(query)
    throw err
  }
}

export async function fetchAdPrdDoc(id: number): Promise<AdPrdDoc> {
  try {
    return await request.get<unknown, AdPrdDoc>(`/doc/v3/prd-library/${id}`)
  } catch (err) {
    if (isBackendUnavailable(err)) {
      const doc = local.getDoc(id)
      if (!doc) throw new Error('文檔不存在或已刪除', { cause: err })
      return doc
    }
    throw err
  }
}

/** 保存文档（手动编辑）：生成新版本 + 变更记录；rowVersion 原样回传做并发防覆盖；
 *  changedBy 仅本地降级使用，真实后端从 JWT 取操作人 */
export async function saveAdPrdDoc(id: number, payload: { content: string; summary: string; rowVersion?: number; changedBy?: string }): Promise<AdPrdDoc> {
  try {
    return await request.post<unknown, AdPrdDoc>(`/doc/v3/prd-library/${id}/save`, {
      content: payload.content, summary: payload.summary, changeType: 'manual', rowVersion: payload.rowVersion,
    })
  } catch (err) {
    if (isBackendUnavailable(err)) return local.saveDoc(id, payload.content, payload.summary, payload.changedBy ?? 'admin')
    throw err
  }
}

/** 历史版本正文：真实后端详情不下发快照大字段，查看历史版本时按需拉取 */
export async function fetchAdPrdVersion(id: number, version: string): Promise<string> {
  try {
    const result = await request.get<unknown, { version: string; content: string }>(`/doc/v3/prd-library/${id}/versions/${encodeURIComponent(version)}`)
    return result.content
  } catch (err) {
    if (isBackendUnavailable(err)) return local.getVersionContent(id, version)
    throw err
  }
}

/** 归档/启用 */
export async function updateAdPrdStatus(id: number, status: 0 | 1, changedBy?: string): Promise<AdPrdDoc> {
  try {
    return await request.post<unknown, AdPrdDoc>(`/doc/v3/prd-library/${id}/status`, { status })
  } catch (err) {
    if (isBackendUnavailable(err)) return local.setDocStatus(id, status, changedBy ?? 'admin')
    throw err
  }
}

/** 检测规则变更（批量）：返回命中差异的广告与变化项 */
export async function detectPrdRuleChanges(): Promise<PrdRuleChange[]> {
  try {
    return await request.post<unknown, PrdRuleChange[]>('/doc/v3/prd-library/detect')
  } catch (err) {
    if (isBackendUnavailable(err)) return local.detectRuleChanges()
    throw err
  }
}

/** 同步更新：规则基线对齐最新配置，手动编辑内容保留 */
export async function syncAdPrdDoc(id: number, changedBy?: string): Promise<AdPrdDoc> {
  try {
    return await request.post<unknown, AdPrdDoc>(`/doc/v3/prd-library/${id}/sync`)
  } catch (err) {
    if (isBackendUnavailable(err)) return local.syncDoc(id, changedBy ?? 'admin')
    throw err
  }
}

/** 回滚到历史版本（生成新版本，不抹历史） */
export async function rollbackAdPrdDoc(id: number, version: string, changedBy?: string): Promise<AdPrdDoc> {
  try {
    return await request.post<unknown, AdPrdDoc>(`/doc/v3/prd-library/${id}/rollback`, { version })
  } catch (err) {
    if (isBackendUnavailable(err)) return local.rollbackDoc(id, version, changedBy ?? 'admin')
    throw err
  }
}

/** 一键生成：把前端种子（13 份广告 PRD 模板正文）上送后端建档；已存在的广告幂等跳过 */
export async function generateAdPrdDocs(): Promise<{ expected: number; existing: number; inserted: number }> {
  try {
    return await request.post<unknown, { expected: number; existing: number; inserted: number }>(
      '/doc/v3/prd-library/generate', local.seedPayload())
  } catch (err) {
    if (isBackendUnavailable(err)) return local.generateMissing()
    throw err
  }
}