/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { parseQuery, type QueryNode } from './query'
import { matchTerm, MATCH_WEIGHTS, prepareText, uniqueRanges, type MatchBudget, type PreparedText } from './matching'
import {
  emptySearchResponse, MAX_QUERY_LENGTH, MAX_SEARCH_MATCHES, PrdSearchError, SEARCH_KINDS,
  type SearchEntry, type SearchKind, type SearchOptions, type SearchRange, type SearchResponse, type SearchResult,
} from './types'

interface PreparedEntry { entry: SearchEntry; text: PreparedText }
interface Evaluation { passed: boolean; ranges: SearchRange[] }
function evaluate(node: QueryNode, text: PreparedText, options: SearchOptions, budget: MatchBudget): Evaluation {
  budget.check()
  if (node.kind === 'term') {
    const ranges = matchTerm(text, node.term, options, budget)
    return { passed: ranges.length > 0, ranges }
  }
  if (node.kind === 'not') return { passed: !evaluate(node.node, text, options, budget).passed, ranges: [] }
  const left = evaluate(node.left, text, options, budget)
  if (node.kind === 'and' && !left.passed) return { passed: false, ranges: [] }
  const right = evaluate(node.right, text, options, budget)
  const passed = node.kind === 'and' ? left.passed && right.passed : left.passed || right.passed
  return { passed, ranges: passed ? uniqueRanges([...(left.passed ? left.ranges : []), ...(right.passed ? right.ranges : [])]).slice(0, budget.limit) : [] }
}
function matchKind(entry: SearchEntry, range: SearchRange): SearchKind {
  return entry.listRanges?.some(list => range.start >= list.start && range.end <= list.end) ? 'list' : entry.kind
}

export class PrdSearchIndex {
  private entries: PreparedEntry[]
  constructor(entries: SearchEntry[]) {
    this.entries = entries.map(entry => ({ entry, text: prepareText(entry.text) })).sort((a, b) => a.entry.order - b.entry.order)
  }
  /** 原生正则只允许 Worker 调用；普通 UI 降级路径必须保持 allowRegex=false。 */
  search(options: SearchOptions, config: { allowRegex?: boolean; timeBudgetMs?: number; now?: () => number } = {}): SearchResponse {
    const response = emptySearchResponse()
    if (!options.query.trim()) return response
    if (options.query.length > MAX_QUERY_LENGTH) throw new PrdSearchError('queryTooLong')
    let expression: RegExp | null = null
    let ast: QueryNode | null = null
    if (options.mode === 'regex') {
      if (!config.allowRegex) throw new PrdSearchError('regexUnavailable')
      try { expression = new RegExp(options.query, `dgmu${options.caseSensitive ? '' : 'i'}`) }
      catch { throw new PrdSearchError('syntax') }
    } else ast = parseQuery(options.query)
    const now = config.now ?? (() => performance.now())
    const deadline = now() + (config.timeBudgetMs ?? 5000)
    const budget: MatchBudget = {
      limit: MAX_SEARCH_MATCHES + 1,
      check: () => { if (now() > deadline) throw new PrdSearchError('timeout') },
    }
    const results = new Map<string, SearchResult>()
    for (const { entry, text } of this.entries) {
      budget.check()
      let ranges: SearchRange[] = []
      if (expression) {
        expression.lastIndex = 0
        let match: RegExpExecArray | null
        while ((match = expression.exec(text.raw)) !== null) {
          budget.check()
          if (!match[0].length) {
            response.zeroWidthSkipped++
            if (expression.lastIndex >= text.raw.length) break
            expression.lastIndex += String.fromCodePoint(text.raw.codePointAt(expression.lastIndex)!).length
            continue
          }
          const groups = (match.indices ?? []).flatMap((range, index) => index && range && range[1] > range[0] ? [{ start: range[0], end: range[1], index }] : [])
          ranges.push({ start: match.index, end: match.index + match[0].length, method: 'regex', groups })
          if (ranges.length >= budget.limit) break
        }
      } else if (ast) ranges = evaluate(ast, text, options, budget).ranges
      if (!ranges.length) continue
      response.fullTextTotal += ranges.length
      if (response.fullTextTotal > MAX_SEARCH_MATCHES) { response.fullTextTotal = MAX_SEARCH_MATCHES; response.truncated = true }
      if (options.sectionIds.length && !options.sectionIds.includes(entry.anchor.sectionId)) continue
      for (const range of ranges) {
        const kind = matchKind(entry, range)
        if (options.kinds.length && !options.kinds.includes(kind)) continue
        if (response.occurrences.length >= MAX_SEARCH_MATCHES) { response.truncated = true; break }
        const id = `${entry.groupId}:${kind}`
        let group = results.get(id)
        if (!group) {
          group = { id, kind, title: entry.title, path: entry.path, anchor: entry.anchor, fields: [], count: 0, score: 0, order: entry.order }
          results.set(id, group)
        }
        let field = group.fields.find(item => item.entry.id === entry.id)
        if (!field) { field = { entry, ranges: [] }; group.fields.push(field) }
        field.ranges.push(range)
        group.count++
        group.score = Math.max(group.score, MATCH_WEIGHTS[range.method] + (kind === 'title' ? 15 : 0))
        // 公式显示文字和隐藏 alt 的偏移不属于 block.text，不能写成伪造的正文字符锚点。
        const anchor = ['text', 'cell', 'documentTitle', 'sectionTitle'].includes(entry.field)
          ? { ...entry.anchor, start: range.start, end: range.end } : entry.anchor
        response.occurrences.push({ id: `${entry.id}:${range.start}:${range.end}`, resultId: id, entryId: entry.id, field: entry.field, range, anchor })
      }
    }
    response.results = [...results.values()].sort((a, b) => {
      if (options.sort === 'count') return b.count - a.count || a.order - b.order
      if (options.sort === 'type') return SEARCH_KINDS.indexOf(a.kind) - SEARCH_KINDS.indexOf(b.kind) || a.order - b.order
      if (options.sort === 'relevance') return b.score - a.score || a.order - b.order
      return a.order - b.order
    })
    response.groupTotal = response.results.length
    response.occurrenceTotal = response.occurrences.length
    return response
  }
}
