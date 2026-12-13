/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { MAX_QUERY_LENGTH } from './types'

export type HistoryMode = 'device' | 'session' | 'off'
export interface SearchHistory { terms: string[]; mode: HistoryMode }
const key = (scope: string) => `mftb:prd:search-history:v1:${encodeURIComponent(scope)}`
export function readSearchHistory(scope: string): SearchHistory {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(scope)) ?? '{}')
    if (!value || typeof value !== 'object') return { terms: [], mode: 'device' }
    const stored = value as { terms?: unknown; mode?: unknown }
    const mode: HistoryMode = stored.mode === 'session' || stored.mode === 'off' ? stored.mode : 'device'
    const terms = mode === 'device' && Array.isArray(stored.terms)
      ? [...new Set(stored.terms.filter((term): term is string => typeof term === 'string' && !!term.trim() && term.length <= MAX_QUERY_LENGTH))].slice(0, 20) : []
    return { terms, mode }
  } catch { return { terms: [], mode: 'session' } }
}
export function writeSearchHistory(scope: string, value: SearchHistory): void {
  try { localStorage.setItem(key(scope), JSON.stringify({ mode: value.mode, terms: value.mode === 'device' ? value.terms.slice(0, 20) : [] })) }
  catch { /* 隐私模式和配额异常只影响本机记忆，不阻断搜索。 */ }
}
export function confirmSearchHistory(previous: SearchHistory, query: string): SearchHistory {
  const term = query.trim()
  if (!term || term.length > MAX_QUERY_LENGTH || previous.mode === 'off') return previous
  return { ...previous, terms: [term, ...previous.terms.filter(item => item !== term)].slice(0, 20) }
}
