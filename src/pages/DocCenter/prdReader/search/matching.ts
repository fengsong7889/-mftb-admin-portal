/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { pinyin } from 'pinyin-pro'
import type { GlobAtom, QueryTerm } from './query'
import { MAX_SEARCH_MATCHES, type SearchOptions, type SearchRange, type TextRange } from './types'

interface MappedText { value: string; starts?: number[]; ends?: number[] }
interface InitialRun { value: string; offsets: TextRange[] }
export interface PreparedText {
  raw: string
  normalized: Map<string, MappedText>
  initials?: InitialRun[]
}
export interface MatchBudget { check: () => void; limit: number }
export const prepareText = (raw: string): PreparedText => ({ raw, normalized: new Map() })
const NO_BUDGET: MatchBudget = { check: () => {}, limit: MAX_SEARCH_MATCHES + 1 }

/** 规范化不覆盖原文；展开或合并字符时仍能还原完整原文字素。 */
function normalize(text: PreparedText, caseSensitive: boolean, compatibility: boolean): MappedText {
  const key = `${caseSensitive}:${compatibility}`
  const cached = text.normalized.get(key)
  if (cached) return cached
  const compatible = compatibility ? text.raw.normalize('NFKC') : text.raw
  const folded = caseSensitive ? compatible : compatible.toLowerCase()
  if (compatible === text.raw && folded.length === text.raw.length) {
    const direct = { value: folded }
    text.normalized.set(key, direct)
    return direct
  }
  const starts: number[] = []
  const ends: number[] = []
  let value = ''
  const segments = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.raw)].map(item => ({ text: item.segment, index: item.index }))
    : [...text.raw.matchAll(/\P{M}\p{M}*|\p{M}+/gu)].map(item => ({ text: item[0], index: item.index! }))
  for (const segment of segments) {
    let part = compatibility ? segment.text.normalize('NFKC') : segment.text
    if (!caseSensitive) part = part.toLowerCase()
    value += part
    for (let i = 0; i < part.length; i++) { starts.push(segment.index); ends.push(segment.index + segment.text.length) }
  }
  const mapped = { value, starts, ends }
  text.normalized.set(key, mapped)
  return mapped
}
function rawRange(mapped: MappedText, start: number, end: number): TextRange {
  return { start: mapped.starts?.[start] ?? start, end: mapped.ends?.[end - 1] ?? end }
}
function literalMatches(text: PreparedText, value: string, options: SearchOptions, quoted: boolean, budget: MatchBudget): SearchRange[] {
  const mapped = normalize(text, options.caseSensitive, !quoted)
  let needle = quoted ? value : value.normalize('NFKC')
  if (!options.caseSensitive) needle = needle.toLowerCase()
  if (!needle) return []
  const ranges: SearchRange[] = []
  let position = 0
  while (ranges.length < budget.limit) {
    const index = mapped.value.indexOf(needle, position)
    if (index < 0) break
    ranges.push({ ...rawRange(mapped, index, index + needle.length), method: 'literal' })
    position = index + needle.length
    if (ranges.length % 64 === 0) budget.check()
  }
  return ranges
}

/** 非回溯自动机：每个字符最多推进 pattern.length 个状态，* 不跨软换行。 */
export function globMatches(raw: string, atoms: GlobAtom[], caseSensitive: boolean, budget: MatchBudget = NO_BUDGET): SearchRange[] {
  let states = new Int32Array(atoms.length + 1).fill(-1)
  const ranges: SearchRange[] = []
  const closure = (values: Int32Array) => {
    for (let i = 0; i < atoms.length; i++) if (atoms[i].kind === 'star' && values[i] >= 0) values[i + 1] = Math.max(values[i + 1], values[i])
  }
  let offset = 0
  let steps = 0
  for (const character of raw) {
    if (steps++ % 64 === 0) budget.check()
    states[0] = offset
    closure(states)
    const next = new Int32Array(atoms.length + 1).fill(-1)
    for (let i = 0; i < atoms.length; i++) {
      if (states[i] < 0) continue
      const atom = atoms[i]
      if (atom.kind === 'star') {
        if (character !== '\n' && character !== '\r') next[i] = Math.max(next[i], states[i])
      } else if (atom.kind === 'any' || (caseSensitive ? atom.value === character : atom.value.toLowerCase() === character.toLowerCase())) {
        if (atom.kind !== 'any' || (character !== '\n' && character !== '\r')) next[i + 1] = Math.max(next[i + 1], states[i])
      }
    }
    closure(next)
    offset += character.length
    if (next[atoms.length] >= 0 && offset > next[atoms.length]) {
      ranges.push({ start: next[atoms.length], end: offset, method: 'glob' })
      if (ranges.length >= budget.limit) break
      states.fill(-1)
    } else states = next
  }
  return ranges
}

function initialRuns(text: PreparedText): InitialRun[] {
  if (text.initials) return text.initials
  text.initials = []
  for (const matched of text.raw.matchAll(/\p{Script=Han}+/gu)) {
    const characters = [...matched[0]]
    const syllables = pinyin(matched[0], { pattern: 'first', toneType: 'none', type: 'array' })
    const offsets: TextRange[] = []
    let offset = matched.index!
    let value = ''
    characters.forEach((character, index) => {
      const first = syllables[index]?.[0]?.toLowerCase() ?? ''
      value += first
      if (first) offsets.push({ start: offset, end: offset + character.length })
      offset += character.length
    })
    text.initials.push({ value, offsets })
  }
  return text.initials
}

export function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  let j = 0
  let edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++edits > 1) return false
    if (a.length >= b.length) i++
    if (b.length >= a.length) j++
  }
  return edits + Number(i < a.length || j < b.length) <= 1
}
function pinyinMatches(text: PreparedText, term: string, budget: MatchBudget): SearchRange[] {
  const needle = term.toLowerCase()
  const found: SearchRange[] = []
  for (const run of initialRuns(text)) {
    const precise: TextRange[] = []
    let cursor = 0
    while (found.length < budget.limit) {
      budget.check()
      const at = run.value.indexOf(needle, cursor)
      if (at < 0) break
      precise.push({ start: at, end: at + needle.length })
      found.push({ start: run.offsets[at].start, end: run.offsets[at + needle.length - 1].end, method: 'pinyin' })
      cursor = at + needle.length
    }
    // 先保护全部精确窗口，再在空隙内容错，避免“新需求管理”先被当成五字近似而吞掉后四字。
    let start = 0
    let preciseIndex = 0
    while (needle.length >= 4 && start < run.value.length && found.length < budget.limit) {
      if (start % 64 === 0) budget.check()
      while (precise[preciseIndex] && precise[preciseIndex].end <= start) preciseIndex++
      const next = precise[preciseIndex]
      if (next && start >= next.start) { start = next.end; continue }
      const boundary = next?.start ?? run.value.length
      const length = [needle.length, needle.length - 1, needle.length + 1].find(size =>
        start + size <= boundary && withinOneEdit(needle, run.value.slice(start, start + size)))
      if (length) {
        found.push({ start: run.offsets[start].start, end: run.offsets[start + length - 1].end, method: 'fuzzyPinyin' })
        start += length
      } else start++
    }
    if (found.length >= budget.limit) break
  }
  return found
}
function segmentWords(value: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(value)].filter(item => item.isWordLike).map(item => item.segment)
  }
  return [...value].filter(character => /[\p{L}\p{N}]/u.test(character))
}

export const MATCH_WEIGHTS = { literal: 100, glob: 90, regex: 100, tokens: 70, pinyin: 55, fuzzyPinyin: 30 } as const
export function uniqueRanges(ranges: SearchRange[]): SearchRange[] {
  const byRange = new Map<string, SearchRange>()
  for (const range of ranges) {
    const key = `${range.start}:${range.end}`
    const previous = byRange.get(key)
    if (!previous || MATCH_WEIGHTS[range.method] > MATCH_WEIGHTS[previous.method]) byRange.set(key, range)
  }
  return [...byRange.values()].sort((a, b) => a.start - b.start || a.end - b.end)
}

export function matchTerm(text: PreparedText, term: QueryTerm, options: SearchOptions, budget: MatchBudget): SearchRange[] {
  if (term.glob) return globMatches(text.raw, term.glob, options.caseSensitive, budget)
  const exact = literalMatches(text, term.value, options, term.quoted, budget)
  if (term.quoted || !options.fuzzy) return exact
  if (/^[a-zA-Z]{2,}$/u.test(term.value)) return uniqueRanges([...exact, ...pinyinMatches(text, term.value, budget)]).slice(0, budget.limit)
  // 原词已命中时不把它再次拆为多个命中，避免“需求管理”同时计为三个位置。
  if (exact.length || !/\p{Script=Han}/u.test(term.value)) return exact
  const terms = segmentWords(term.value)
  if (terms.length < 2) return exact
  const pieces = terms.map(value => literalMatches(text, value, options, false, budget))
  return pieces.every(piece => piece.length) ? uniqueRanges(pieces.flat().map(range => ({ ...range, method: 'tokens' }))).slice(0, budget.limit) : []
}

/** 上下文按字素截取，返回原文 UTF-16 起点供高亮复用。 */
export function searchSnippet(text: string, range: TextRange, context = 30): { text: string; offset: number; prefix: boolean; suffix: boolean } {
  const parts = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(item => ({ start: item.index, end: item.index + item.segment.length }))
    : [...text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)].map(item => ({ start: item.index!, end: item.index! + item[0].length }))
  const first = Math.max(0, parts.findIndex(part => part.end > range.start))
  let last = parts.findIndex(part => part.start >= range.end)
  if (last < 0) last = parts.length
  const start = parts[Math.max(0, first - context)]?.start ?? 0
  const end = parts[Math.min(parts.length, last + context) - 1]?.end ?? text.length
  return { text: text.slice(start, end), offset: start, prefix: start > 0, suffix: end < text.length }
}
