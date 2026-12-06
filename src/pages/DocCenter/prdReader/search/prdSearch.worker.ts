/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { PrdSearchIndex } from './engine'
import { PrdSearchError, type SearchWorkerRequest, type SearchWorkerResponse } from './types'

// 不给整站增加 WebWorker lib，避免它与现有 DOM 全局声明冲突。
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<SearchWorkerRequest>) => void) | null
  postMessage: (response: SearchWorkerResponse) => void
}
let revision = ''
let index = new PrdSearchIndex([])
scope.onmessage = ({ data }) => {
  if (data.type === 'index') {
    revision = data.revision
    index = new PrdSearchIndex(data.entries)
    scope.postMessage({ type: 'ready', revision })
    return
  }
  if (data.revision !== revision) return
  try {
    const response = index.search(data.options, { allowRegex: true })
    scope.postMessage({ type: 'result', revision, sequence: data.sequence, response })
  } catch (error) {
    scope.postMessage({ type: 'error', revision, sequence: data.sequence,
      code: error instanceof PrdSearchError ? error.code : 'syntax',
      position: error instanceof PrdSearchError ? error.position : undefined })
  }
}
