/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { MAX_QUERY_LENGTH, PrdSearchError } from './types'

export type GlobAtom = { kind: 'char'; value: string } | { kind: 'star' } | { kind: 'any' }
export interface QueryTerm { value: string; quoted: boolean; glob: GlobAtom[] | null }
export type QueryNode =
  | { kind: 'term'; term: QueryTerm }
  | { kind: 'not'; node: QueryNode }
  | { kind: 'and' | 'or'; left: QueryNode; right: QueryNode }
type Token = { kind: 'term'; term: QueryTerm; at: number } | { kind: 'and' | 'or' | 'not' | 'open' | 'close'; at: number }

/** 只识别约定语法，不执行表达式；转义后的 * / ? / - 永远是文字。 */
function tokenize(query: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < query.length) {
    if (/\s/u.test(query[i])) { i++; continue }
    const at = i
    if (tokens.length >= 128) throw new PrdSearchError('tooComplex', at)
    const special: Record<string, 'open' | 'close' | 'not'> = { '(': 'open', ')': 'close', '-': 'not' }
    if (special[query[i]]) { tokens.push({ kind: special[query[i]], at }); i++; continue }
    const quoted = query[i] === '"'
    if (quoted) i++
    let value = ''
    let hasGlob = false
    let escaped = false
    let closed = !quoted
    const atoms: GlobAtom[] = []
    while (i < query.length) {
      const character = String.fromCodePoint(query.codePointAt(i)!)
      if (quoted && character === '"') { closed = true; i++; break }
      if (!quoted && /[\s()]/u.test(character)) break
      if (!quoted && character === '"') throw new PrdSearchError('syntax', i)
      if (character === '\\') {
        escaped = true
        i++
        if (i >= query.length) throw new PrdSearchError('syntax', i - 1)
        const literal = String.fromCodePoint(query.codePointAt(i)!)
        // 非语法字符前的反斜杠属于原文（例如 LaTeX 的 \frac），不能当通用转义吞掉。
        if (!/[\\"*?()\s-]/u.test(literal)) {
          value += '\\'
          atoms.push({ kind: 'char', value: '\\' })
        }
        value += literal
        atoms.push({ kind: 'char', value: literal })
        i += literal.length
        continue
      }
      value += character
      if (!quoted && (character === '*' || character === '?')) {
        hasGlob = true
        // 连续星号收敛，避免无意义地扩大自动机状态数。
        if (character !== '*' || atoms[atoms.length - 1]?.kind !== 'star') atoms.push({ kind: character === '*' ? 'star' : 'any' })
      } else atoms.push({ kind: 'char', value: character })
      i += character.length
    }
    if (!closed || !value) throw new PrdSearchError('syntax', at)
    if (quoted && i < query.length && !/[\s()]/u.test(query[i])) throw new PrdSearchError('syntax', i)
    if (!quoted && !escaped && ['AND', 'OR', 'NOT'].includes(value)) {
      tokens.push({ kind: value.toLowerCase() as 'and' | 'or' | 'not', at })
    } else {
      if (hasGlob && !atoms.some(atom => atom.kind === 'char')) throw new PrdSearchError('wildcardOnly', at)
      tokens.push({ kind: 'term', term: { value, quoted, glob: hasGlob ? atoms : null }, at })
    }
  }
  return tokens
}

export function parseQuery(query: string): QueryNode | null {
  if (query.length > MAX_QUERY_LENGTH) throw new PrdSearchError('queryTooLong')
  const tokens = tokenize(query)
  if (!tokens.length) return null
  let cursor = 0
  const unary = (depth: number): QueryNode => {
    if (depth > 24) throw new PrdSearchError('tooComplex')
    const token = tokens[cursor++]
    if (!token) throw new PrdSearchError('syntax', query.length)
    if (token.kind === 'term') return { kind: 'term', term: token.term }
    if (token.kind === 'not') return { kind: 'not', node: unary(depth + 1) }
    if (token.kind === 'open') {
      const node = disjunction(depth + 1)
      if (tokens[cursor++]?.kind !== 'close') throw new PrdSearchError('syntax', token.at)
      return node
    }
    throw new PrdSearchError('syntax', token.at)
  }
  const conjunction = (depth: number): QueryNode => {
    let node = unary(depth)
    while (cursor < tokens.length && !['or', 'close'].includes(tokens[cursor].kind)) {
      if (tokens[cursor].kind === 'and') cursor++
      node = { kind: 'and', left: node, right: unary(depth) }
    }
    return node
  }
  const disjunction = (depth: number): QueryNode => {
    let node = conjunction(depth)
    while (tokens[cursor]?.kind === 'or') {
      cursor++
      node = { kind: 'or', left: node, right: conjunction(depth) }
    }
    return node
  }
  const node = disjunction(0)
  if (cursor !== tokens.length) throw new PrdSearchError('syntax', tokens[cursor].at)
  // 纯排除没有可高亮位置；每个 OR 分支都须具有正向词，避免隐式枚举全文。
  const anchored = (part: QueryNode): boolean => {
    if (part.kind === 'term') return true
    if (part.kind === 'not') return false
    return part.kind === 'and' ? anchored(part.left) || anchored(part.right) : anchored(part.left) && anchored(part.right)
  }
  if (!anchored(node)) throw new PrdSearchError('positiveTermRequired')
  return node
}
