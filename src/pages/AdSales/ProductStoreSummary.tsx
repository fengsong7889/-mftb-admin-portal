/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Button, Popover, Tag } from 'antd'
import type { PopoverProps } from 'antd'
import { useTranslation } from 'react-i18next'
import { summarizeStoreGroups, type ProductStoreSummaryItem } from './productStoreGroups'

/** 全量适用门店面板：弹窗表格与已选商品卡片共用，标题与集团分组口径一致。
 * hiddenCount 的语义由调用方定：表格里是「未展开的家数」，卡片上一家都没展开，所以传全量家数。 */
export function ProductStorePanel({ stores, hiddenCount, placement = 'left' }: {
  stores: ProductStoreSummaryItem[]
  hiddenCount: number
  placement?: PopoverProps['placement']
}) {
  const { t } = useTranslation('adSales')
  if (hiddenCount <= 0) return null
  const { groups, crossGroup, groupLabels } = summarizeStoreGroups(stores)
  const title = crossGroup
    ? t('allApplicableStoresCrossTitle', { count: stores.length, groups: groupLabels.length })
    : t('allApplicableStoresTitle', { count: stores.length })
  return <Popover trigger="click" placement={placement} title={title} content={
    <div style={{ maxHeight: 300, overflow: 'auto', minWidth: 220 }}>
      {groups.map(group => <div key={group.key} style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', marginBottom: 2 }}>{group.label || t('unaffiliatedGroup')}（{group.stores.length}）</div>
        {group.stores.map(store => <div key={store.id} style={{ paddingInlineStart: 8, wordBreak: 'break-all' }}>{store.name}</div>)}
      </div>)}
    </div>
  }>
    {/* 卡片本身是 role=button（点击切画笔），面板按钮不能把点击冒泡上去 */}
    <Button type="link" size="small" style={{ paddingInline: 4 }} onClick={event => event.stopPropagation()}>+{hiddenCount}</Button>
  </Popover>
}

/** 适用门店摘要：列头已标明字段，单元格只展示门店名称。
 * 数据是该商品绑定的全量可核销门店（含其它集团，当前操作集团排在前面）；默认展开前 2 家，其余收进 +N 面板。
 * 门店分属 2 个以上集团时给出「跨集团」标签，避免用户误以为只能在本集团核销。 */
export default function ProductStoreSummary({ stores, previewCount = 2 }: { stores: ProductStoreSummaryItem[]; previewCount?: number }) {
  const { t } = useTranslation('adSales')
  if (stores.length === 0) return <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('noApplicableStore')}</span>
  const { crossGroup } = summarizeStoreGroups(stores)
  const preview = stores.slice(0, previewCount)
  return <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, color: 'var(--text-3)', lineHeight: 1.5, fontSize: 12 }}>
    {crossGroup && <Tag color="orange" style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>{t('crossGroupTag')}</Tag>}
    {preview.map(store => <span key={store.id} style={{ wordBreak: 'break-all' }}>{store.name}</span>)}
    <ProductStorePanel stores={stores} hiddenCount={stores.length - previewCount} />
  </div>
}
