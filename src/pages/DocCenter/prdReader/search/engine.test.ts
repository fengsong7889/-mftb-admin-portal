/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import { PrdSearchIndex } from './engine'
import { parseQuery } from './query'
import { searchSnippet, withinOneEdit } from './matching'
import { DEFAULT_SEARCH_OPTIONS, MAX_SEARCH_MATCHES, type SearchEntry, type SearchOptions } from './types'

function entry(text: string, id = 'a', patch: Partial<SearchEntry> = {}): SearchEntry {
  return { id, groupId: id, kind: 'body', field: 'text', text, title: id, path: ['文档', '章节'], sectionIndex: 0, order: 0,
    anchor: { versionId: 'v1', revision: 'r1', sectionId: 's1', targetKind: 'block', blockId: id }, ...patch }
}
const options = (query: string, patch: Partial<SearchOptions> = {}): SearchOptions => ({ ...DEFAULT_SEARCH_OPTIONS, query, fuzzy: false, ...patch })
const find = (text: string, query: string, patch: Partial<SearchOptions> = {}) => new PrdSearchIndex([entry(text)]).search(options(query, patch))

describe('搜索语法与范围', () => {
  it('空查询不枚举全文', () => {
    expect(parseQuery('   ')).toBeNull()
    expect(find('需求', '').occurrenceTotal).toBe(0)
  })
  it('短语保留空格与特殊标点', () => {
    expect(find('Dev/Prod Dev_Prod Dev Prod', '"Dev/Prod"').occurrenceTotal).toBe(1)
    expect(find('需求 管理 需求管理', '"需求 管理"').occurrences[0].range).toMatchObject({ start: 0, end: 5 })
    expect(find('需求  管理', '"需求 管理"').occurrenceTotal).toBe(0)
  })
  it('AND在同一单元成立，不拼接两个不同段落', () => {
    const index = new PrdSearchIndex([entry('需求 权限', 'both'), entry('需求', 'first'), entry('权限', 'second')])
    expect(index.search(options('需求 权限')).results.map(result => result.id)).toEqual(['both:body'])
  })
  it('排除不高亮，AND高于OR，括号可覆盖优先级', () => {
    const index = new PrdSearchIndex([entry('需求 废弃', 'a'), entry('权限', 'b'), entry('权限 评审', 'c')])
    expect(index.search(options('需求 OR 权限 评审')).results.map(result => result.id)).toEqual(['a:body', 'c:body'])
    expect(index.search(options('(需求 OR 权限) -废弃')).results.map(result => result.id)).toEqual(['b:body', 'c:body'])
    expect(find('需求 权限', '需求 NOT 废弃').occurrenceTotal).toBe(1)
  })
  it.each(['"需求', '()', '需求 OR', '需求 AND', '(需求', '需求)', '需求 ""', '需求\\'])('拒绝不完整语法 %s', query => {
    expect(() => parseQuery(query)).toThrow('syntax')
  })
  it('拒绝纯排除、纯通配和过复杂表达式', () => {
    expect(() => parseQuery('-需求')).toThrow('positiveTermRequired')
    expect(() => parseQuery('需求 OR -权限')).toThrow('positiveTermRequired')
    expect(() => parseQuery('*?*')).toThrow('wildcardOnly')
    expect(() => parseQuery('a'.repeat(513))).toThrow('queryTooLong')
    expect(() => parseQuery('a '.repeat(129))).toThrow('tooComplex')
  })
  it('转义通配与减号保持字面，公式中的普通反斜杠不丢失', () => {
    expect(find('a*b axxb -foo', 'a\\*b').occurrenceTotal).toBe(1)
    expect(find('-foo foo', '\\-foo').occurrences[0].range).toMatchObject({ start: 0, end: 4 })
    expect(find('\\frac frac', '"\\frac"').occurrences[0].range).toMatchObject({ start: 0, end: 5 })
  })
  it('章节和类型筛选不污染全文计数', () => {
    const index = new PrdSearchIndex([entry('需求需求', 'p'), entry('需求', 'h', { kind: 'title', anchor: { versionId: 'v1', revision: 'r', sectionId: 's2', targetKind: 'section' } })])
    const result = index.search(options('需求', { kinds: ['title'], sectionIds: ['s2'] }))
    expect(result.occurrenceTotal).toBe(1)
    expect(result.fullTextTotal).toBe(3)
  })
  it('行级列表按原文偏移归类而不改变搜索单元', () => {
    const index = new PrdSearchIndex([entry('正文\n需求列表', 'p', { listRanges: [{ start: 3, end: 7 }] })])
    const result = index.search(options('需求', { kinds: ['list'] }))
    expect(result.results[0].kind).toBe('list')
    expect(result.occurrences[0].range).toMatchObject({ start: 3, end: 5 })
  })
})

describe('匹配与原文偏移', () => {
  it('大小写开关与UTF-16偏移', () => {
    expect(find('😀 API api', 'api').occurrences.map(item => [item.range.start, item.range.end])).toEqual([[3, 6], [7, 10]])
    expect(find('😀 API api', 'API', { caseSensitive: true }).occurrenceTotal).toBe(1)
  })
  it('规范化展开、组合字符与大小写展开均回映原文', () => {
    expect(find('😀ﬃ需求', 'ffi').occurrences[0].range).toMatchObject({ start: 2, end: 3 })
    expect(find('e\u0301需求', 'é').occurrences[0].range).toMatchObject({ start: 0, end: 2 })
    expect(find('İ需求', 'i').occurrences[0].range).toMatchObject({ start: 0, end: 1 })
    expect(find('ﬃ', '"ffi"').occurrenceTotal).toBe(0)
  })
  it('通配支持前导星号、多个模式字符与单个Unicode字符', () => {
    expect(find('需求管理 需求流程管理', '需求*管理').occurrenceTotal).toBe(2)
    expect(find('文档管理', '*管理').occurrences[0].range).toMatchObject({ start: 2, end: 4 })
    expect(find('版本😀 版本甲', '版本?').occurrences.map(item => item.range.end - item.range.start)).toEqual([4, 3])
    expect(find('需求\n管理', '需求*管理').occurrenceTotal).toBe(0)
  })
  it('中文分词匹配、精确优先且短语不分词', () => {
    expect(find('需求的创建以及管理', '需求管理', { fuzzy: true }).occurrences.map(item => item.range.method)).toEqual(['tokens', 'tokens'])
    expect(find('需求管理', '需求管理', { fuzzy: true }).occurrenceTotal).toBe(1)
    expect(find('需求的创建以及管理', '"需求管理"', { fuzzy: true }).occurrenceTotal).toBe(0)
  })
  it('拼音缩写及一次编辑距离映射到完整汉字', () => {
    expect(find('😀需求管理', 'xqgl', { fuzzy: true }).occurrences[0].range).toMatchObject({ start: 2, end: 6, method: 'pinyin' })
    expect(find('需求管理', 'xqgd', { fuzzy: true }).occurrences[0].range.method).toBe('fuzzyPinyin')
    expect(find('需求管理', 'xqd', { fuzzy: true }).occurrenceTotal).toBe(0)
    expect(find('需求管理', 'xqgl', { fuzzy: false }).occurrenceTotal).toBe(0)
  })
  it('精确拼音不能被前一个近似窗口吞掉', () => {
    const result = find('新需求管理', 'xqgl', { fuzzy: true })
    expect(result.occurrences.some(item => item.range.method === 'pinyin' && item.range.start === 1 && item.range.end === 5)).toBe(true)
  })
  it('相同位置多路召回合并，排除词不增加次数', () => {
    expect(find('需求需求', '需求 OR 需求').occurrenceTotal).toBe(2)
    expect(find('需求', '需求 -废弃').occurrenceTotal).toBe(1)
  })
  it('片段不截断emoji或组合字符', () => {
    const source = '😀'.repeat(35) + 'e\u0301需求' + '😀'.repeat(35)
    const snippet = searchSnippet(source, { start: 72, end: 74 }, 30)
    expect(snippet.offset % 2).toBe(0)
    expect(snippet.text).toContain('e\u0301需求')
    expect(snippet.prefix && snippet.suffix).toBe(true)
    expect([...snippet.text].filter(character => character === '😀')).toHaveLength(59)
  })
  it('单次编辑距离包含替换、插入、删除，拒绝两次变化', () => {
    expect(withinOneEdit('xqgl', 'xqgd')).toBe(true)
    expect(withinOneEdit('xqgl', 'xql')).toBe(true)
    expect(withinOneEdit('xqgl', 'xqgll')).toBe(true)
    expect(withinOneEdit('xqgl', 'abcd')).toBe(false)
  })
})

describe('正则、计数及安全预算', () => {
  it('主线程入口默认禁止执行正则', () => {
    expect(() => find('需求', '(需求)', { mode: 'regex' })).toThrow('regexUnavailable')
  })
  it('捕获组含嵌套时仍然只计完整命中，模式不按AND/OR解析', () => {
    const result = new PrdSearchIndex([entry('需求管理 OR需求评审')]).search(options('需求((管理)|(评审))', { mode: 'regex' }), { allowRegex: true })
    expect(result.occurrenceTotal).toBe(2)
    expect(result.occurrences[0].range.groups).toEqual([{ index: 1, start: 2, end: 4 }, { index: 2, start: 2, end: 4 }])
    expect(new PrdSearchIndex([entry('A OR B')]).search(options('A OR B', { mode: 'regex' }), { allowRegex: true }).occurrenceTotal).toBe(1)
  })
  it('非法正则返回语法错误，零宽匹配在emoji边界安全前进', () => {
    const index = new PrdSearchIndex([entry('😀需求')])
    expect(() => index.search(options('[', { mode: 'regex' }), { allowRegex: true })).toThrow('syntax')
    const result = index.search(options('(?=)', { mode: 'regex' }), { allowRegex: true })
    expect(result.occurrenceTotal).toBe(0)
    expect(result.zeroWidthSkipped).toBe(4)
  })
  it('到10000处显示截断，筛选内导航不被范围外的海量结果挤掉', () => {
    const index = new PrdSearchIndex([entry('a'.repeat(12000)), entry('a', 'title', { kind: 'title' })])
    const response = index.search(options('a'))
    expect(response.occurrenceTotal).toBe(MAX_SEARCH_MATCHES)
    expect(response.truncated).toBe(true)
    const filtered = index.search(options('a', { kinds: ['title'] }))
    expect(filtered.occurrenceTotal).toBe(1)
    expect(filtered.truncated).toBe(true)
  })
  it('排序不改变正文命中导航顺序', () => {
    const index = new PrdSearchIndex([entry('需求', 'a', { order: 0 }), entry('需求需求需求', 'b', { order: 1 })])
    const response = index.search(options('需求', { sort: 'count' }))
    expect(response.results[0].id).toBe('b:body')
    expect(response.occurrences[0].entryId).toBe('a')
  })
  it('公式两个检索表示归一结果组，保留分字段计数', () => {
    const index = new PrdSearchIndex([entry('x', 'latex', { kind: 'formula', field: 'latex', groupId: 'math' }), entry('x', 'display', { kind: 'formula', field: 'mathText', groupId: 'math' })])
    const response = index.search(options('x'))
    expect(response.groupTotal).toBe(1)
    expect(response.results[0].fields).toHaveLength(2)
  })
  it('批注命中偏移不覆盖正文附着偏移', () => {
    const response = new PrdSearchIndex([entry('需求', 'ann', { kind: 'annotation', field: 'comment', anchor: { versionId: 'v1', revision: 'r', sectionId: 's', targetKind: 'annotation', blockId: 'p', annotationId: '1', start: 30, end: 40 } })]).search(options('需求'))
    expect(response.occurrences[0].anchor).toMatchObject({ start: 30, end: 40 })
    expect(response.occurrences[0].range).toMatchObject({ start: 0, end: 2 })
  })
  it('普通匹配预算到期中断，不返回伪造的完整结果', () => {
    let clock = 0
    expect(() => new PrdSearchIndex([entry('需求')]).search(options('需求'), { now: () => clock++, timeBudgetMs: 0 })).toThrow('timeout')
  })
})
