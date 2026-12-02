/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Button, Popover } from 'antd'

export interface ProductStoreSummaryItem {
  id: string
  name: string
}

/** 适用门店摘要：默认展示前 3 家，更多通过 +N 小面板查看。 */
export default function ProductStoreSummary({ stores, previewCount = 3 }: { stores: ProductStoreSummaryItem[]; previewCount?: number }) {
  if (stores.length === 0) return <span style={{ color: 'var(--text-3)', fontSize: 12 }}>暂无适用门店</span>
  const preview = stores.slice(0, previewCount)
  return <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', color: 'var(--text-3)', lineHeight: 1.6, fontSize: 12 }}>
    <span>适用门店：</span>
    {preview.map(store => <span key={store.id}>{store.name}</span>)}
    {stores.length > previewCount && (
      <Popover trigger="click" placement="left" content={
        <div style={{ maxHeight: 260, overflow: 'auto', minWidth: 240 }}>
          {stores.map(store => <div key={store.id} style={{ padding: '4px 0', borderBottom: '1px solid var(--border-4)' }}>{store.name}</div>)}
        </div>
      }>
        <Button type="link" size="small" style={{ paddingInline: 4 }}>+{stores.length - previewCount}</Button>
      </Popover>
    )}
  </div>
}
