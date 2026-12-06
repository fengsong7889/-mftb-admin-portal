/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import type { PrdDocVersion } from './data'
import type { ReaderPage } from './prdPaginate'
import type { ReaderAnchor } from './search/types'
import { anchorForPage, anchorFromQuery, readerAnchorPath, readerAnchorUrl, resolveReaderAnchor } from './readerAnchor'

const version: PrdDocVersion = { id: 'v1', version: 'V1.0.0', productKey: 'doc', title: '文档', summary: '', changeKind: 'feature', author: '作者', status: 'published', createdAt: '2026-12-06', sections: [
  { id: 's1', title: '章节一', caption: '图注', figureImage: 'asset:1', blocks: [{ id: 'p1', type: 'p', text: '需求管理' }, { id: 't1', type: 'table', text: '', rows: [['表头'], ['第一行'], ['第二行'], ['第三行']] }] },
  { id: 's2', title: '章节二', caption: '', blocks: [{ id: 'p2', type: 'p', text: '另一章' }] },
] }
const pages: ReaderPage[] = [
  { sectionIdx: 0, kind: 'figure', first: true, from: 0, to: 0, items: [] },
  { sectionIdx: 0, kind: 'text', first: true, from: 0, to: 2, items: [{ bi: 0 }, { bi: 1, rowFrom: 1, rowTo: 2 }] },
  { sectionIdx: 0, kind: 'text', first: false, from: 1, to: 2, items: [{ bi: 1, rowFrom: 2, rowTo: 4 }] },
  { sectionIdx: 1, kind: 'text', first: true, from: 0, to: 1, items: [{ bi: 0 }] },
]
const anchor: ReaderAnchor = { versionId: 'v1', revision: 'r1', sectionId: 's1', targetKind: 'block', blockId: 'p1', start: 2, end: 4 }

describe('稳定阅读锚点', () => {
  it('章节标题跳正文首页，配图单独定位图页', () => {
    expect(resolveReaderAnchor({ ...anchor, blockId: undefined, targetKind: 'section' }, version, pages, 'r1')?.pageIndex).toBe(1)
    expect(resolveReaderAnchor({ ...anchor, blockId: undefined, targetKind: 'figure' }, version, pages, 'r1')?.pageIndex).toBe(0)
  })
  it('表格按源行定位续排页，重复表头只落第一页', () => {
    const cell: ReaderAnchor = { ...anchor, targetKind: 'cell', blockId: 't1', row: 2, col: 0, start: 0, end: 2 }
    expect(resolveReaderAnchor(cell, version, pages, 'r1')?.pageIndex).toBe(2)
    expect(resolveReaderAnchor({ ...cell, row: 0 }, version, pages, 'r1')?.pageIndex).toBe(1)
  })
  it('重排后从同一内容身份推导新页码，不保留旧页码', () => {
    const repaginated = [pages[0], { ...pages[1], to: 1, items: [{ bi: 0 }] }, { ...pages[2], items: [{ bi: 1, rowFrom: 1, rowTo: 3 }] }, { ...pages[2], items: [{ bi: 1, rowFrom: 3, rowTo: 4 }] }, pages[3]]
    const target: ReaderAnchor = { ...anchor, targetKind: 'cell', blockId: 't1', row: 3, col: 0 }
    expect(resolveReaderAnchor(target, version, pages, 'r1')?.pageIndex).toBe(2)
    expect(resolveReaderAnchor(target, version, repaginated, 'r1')?.pageIndex).toBe(3)
  })
  it('批注正文附着点、跨章节移动与失效块有确定回退', () => {
    expect(resolveReaderAnchor({ ...anchor, targetKind: 'annotation', annotationId: 'ann' }, version, pages, 'r1')?.anchor.annotationId).toBe('ann')
    expect(resolveReaderAnchor({ ...anchor, blockId: 'p2' }, version, pages, 'r1')).toMatchObject({ sectionIndex: 1, pageIndex: 3 })
    expect(resolveReaderAnchor({ ...anchor, blockId: 'deleted' }, version, pages, 'r1')).toMatchObject({ pageIndex: 1, fallback: 'blockMissing', anchor: { targetKind: 'section' } })
    expect(resolveReaderAnchor({ ...anchor, sectionId: 'gone', blockId: undefined }, version, pages, 'r1')?.fallback).toBe('sectionMissing')
  })
  it('修订改变或偏移越界时不把旧字符位置强贴到新文字', () => {
    const changed = resolveReaderAnchor(anchor, version, pages, 'r2')!
    expect(changed.fallback).toBe('locationChanged')
    expect(changed.anchor.start).toBeUndefined()
    expect(resolveReaderAnchor({ ...anchor, end: 200 }, version, pages, 'r1')?.anchor.start).toBeUndefined()
  })
  it('表格行列非法回退到块，版本不符或页表未就绪不猜位置', () => {
    expect(resolveReaderAnchor({ ...anchor, targetKind: 'cell', blockId: 't1', row: 9, col: 0 }, version, pages, 'r1')?.anchor.targetKind).toBe('block')
    expect(resolveReaderAnchor({ ...anchor, versionId: 'v2' }, version, pages, 'r1')).toBeNull()
    expect(resolveReaderAnchor(anchor, version, [], 'r1')).toBeNull()
  })
  it('续排页进度记录源行，不把同表的不同页恢复成第一页', () => {
    expect(anchorForPage(version, pages[2], 'r1')).toMatchObject({ targetKind: 'cell', blockId: 't1', row: 2, col: 0 })
  })
  it('HashRouter深链往返且不会带入外层参数或第二个井号', () => {
    const url = readerAnchorUrl({ ...anchor, annotationId: '10', replyId: '20' }, 'https://example.org/SRAS/?unrelated=private#/old?q=正文')
    expect(url).toContain('/SRAS/#/doc-prd-library/read?')
    expect(url.split('#')).toHaveLength(2)
    expect(url).not.toContain('private')
    expect(url).not.toContain('正文')
    const parsed = anchorFromQuery(readerAnchorPath(anchor).split('?')[1], version.id, 'r1')
    expect(parsed).toMatchObject(anchor)
  })
  it('不信任链接中的越界坐标、外版本或控制字符', () => {
    expect(anchorFromQuery('?id=v2&section=s1', 'v1', 'r1')).toBeNull()
    expect(anchorFromQuery('?id=v1', 'v1', 'r1')).toBeNull()
    const parsed = anchorFromQuery('?id=v1&section=s1&block=p1&row=-1&offset=Infinity&end=1.5', 'v1', 'r1')!
    expect(parsed.row).toBeUndefined()
    expect(parsed.start).toBeUndefined()
    expect(parsed.end).toBeUndefined()
    expect(anchorFromQuery('?id=v1&section=s1&block=%00invalid', 'v1', 'r1')?.blockId).toBeUndefined()
  })
})
