/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { InsightConfig } from '@mftb/contracts/waterfallInsight'
import type { WaterfallBusinessType, WaterfallDraft } from '@mftb/contracts/waterfallTypes'
import { getAllExtensions, listLocalStrategies } from '../../waterfallConfig/waterfallExtStore'
import { getFormalBinding, getRule, ruleBindingIssue, validateExistingBinding } from '../../waterfallRules/ruleTemplates'
import { waterfallContentHash } from '@/api/waterfallInsights'

export function localDraftToInsight(draft: WaterfallDraft): InsightConfig {
  if (!draft.key || !draft.strategyName || draft.status !== 1 || !draft.businessConfirmed) throw new Error('INSIGHT_LOCAL_CONFIG_UNCONFIRMED')
  const config: InsightConfig = { key: draft.key.startsWith('local_') ? draft.key : `local-extension_${draft.key}`, serverId: null, source: 'local', name: draft.strategyName,
    code: draft.strategyCode ?? null, business: draft.businessType, brand: draft.brand ?? '', channel: draft.businessType === 'groupBuy' ? 'groupBuy' : draft.bizChannel,
    content: draft.contentType, displayMode: draft.displayCategoryMode ?? (draft.businessType === 'groupBuy' ? 'category' : 'algorithm'), layoutColumns: draft.layoutColumns, status: 1,
    filterDislike: draft.filterDislike === 1, naturalAlgorithmCode: draft.naturalAlgoId ?? null,
    slots: draft.algoSlots.map(slot => ({ position: slot.position, algorithmCode: slot.algorithmId, status: slot.status })),
    fixedSlots: draft.fixedSlots.map(slot => ({ position: slot.position, itemId: slot.itemId, itemName: slot.itemName, status: slot.status })),
    categoryIds: [...draft.fallbackCategoryIds], sortMode: draft.sortMode ?? null, binding: null, updatedAt: null, updatedBy: null, contentHash: '' }
  config.contentHash = waterfallContentHash(config)
  return config
}
/** 本机保存记录作为独立未发布来源，绝不覆盖服务端同 ID 策略。 */
export function listLocalInsightConfigs(business: WaterfallBusinessType): InsightConfig[] {
  const native = listLocalStrategies()
  const extensions = Object.entries(getAllExtensions()).flatMap(([id, extension]) => extension.localDraft && extension.confirmed
    ? [{ ...extension.localDraft, key: `server_${id}`, businessConfirmed: true }] : [])
  return [...native, ...extensions].filter(draft => draft.businessType === business && draft.status === 1 && draft.businessConfirmed).map(localDraftToInsight)
}
export function attachLocalRule(config: InsightConfig, algorithmTypes: Record<string, number>): InsightConfig {
  const key = config.key.replace(/^local-extension_/, '')
  const context = { channel: config.channel!, types: [...new Set(config.slots.filter(slot => slot.status === 1).flatMap(slot => algorithmTypes[slot.algorithmCode] ? [algorithmTypes[slot.algorithmCode]] : [])), ...(config.naturalAlgorithmCode ? [7] : [])] }
  const validation = validateExistingBinding(key, context)
  if (!validation.ok) throw new Error('INSIGHT_BINDING_UNAVAILABLE')
  const binding = getFormalBinding(key)
  if (!binding) return config
  const rule = getRule(binding.ruleId)
  if (!rule || ruleBindingIssue(rule, context.channel, context.types)) throw new Error('INSIGHT_BINDING_UNAVAILABLE')
  const result: InsightConfig = { ...config, binding: { id: rule.id, name: rule.name, business: rule.businessType, channel: rule.businessChannel,
    source: 'local', status: rule.status, updatedAt: rule.updatedAt, productOrder: [...rule.productOrder], positionPriority: rule.positionPriority, refillPolicy: rule.refillPolicy }, contentHash: '' }
  result.contentHash = waterfallContentHash(result)
  return result
}
