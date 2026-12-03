/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Empty, Input, Modal, Pagination, Spin, Table, Tag, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { DeleteOutlined, SearchOutlined } from '@ant-design/icons'
import { fetchStores } from '@/api/store'
import { searchWaterfallCatalog, type WaterfallCatalogItem, type WaterfallStoreRef } from '@/api/waterfallCatalog'
import ProductStoreSummary from './ProductStoreSummary'

interface Props {
  open: boolean
  brand?: string
  groupCode?: string
  selected: WaterfallCatalogItem[]
  /** 已经落到格子/购物车的商品不允许移除，避免静默丢失投放配置 */
  lockedIds?: string[]
  onCancel: () => void
  onConfirm: (items: WaterfallCatalogItem[]) => void
}

const PAGE_SIZE = 20
export const MAX_SELECTED_PRODUCTS = 50

/** 第一阶段 UI：左侧勾选即同步右侧、取消即移除；左右均为三列表格，选择框并入商品 ID 列。 */
export default function ProductPickerModal({ open, brand, groupCode, selected, lockedIds = [], onCancel, onConfirm }: Props) {
  const [keyword, setKeyword] = useState('')
  const [records, setRecords] = useState<WaterfallCatalogItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [draftSelected, setDraftSelected] = useState<Map<string, WaterfallCatalogItem>>(new Map())
  const [groupStores, setGroupStores] = useState<WaterfallStoreRef[]>([])
  const [rightKeyword, setRightKeyword] = useState('')
  const [rightChecked, setRightChecked] = useState<string[]>([])
  const requestId = useRef(0)

  useEffect(() => {
    if (!open) return
    setDraftSelected(new Map(selected.slice(0, MAX_SELECTED_PRODUCTS).map(item => [item.id, item])))
    setRightChecked([])
    setKeyword('')
    setRightKeyword('')
    setPage(1)
  }, [open, selected])

  useEffect(() => {
    if (!open || !brand || !groupCode) return
    const current = ++requestId.current
    setLoading(true)
    setLoadError('')
    searchWaterfallCatalog({
      contentType: 'product', brand, groupCode, channel: 'groupBuy',
      keyword: keyword.trim() || undefined, page, size: PAGE_SIZE,
    })
      .then(res => {
        if (current !== requestId.current) return
        setRecords((res.records ?? []).filter(item => item.enabled))
        setTotal(res.total)
      })
      .catch(() => {
        if (current !== requestId.current) return
        setRecords([])
        setTotal(0)
        setLoadError('商品加载失败，请重试')
      })
      .finally(() => { if (current === requestId.current) setLoading(false) })
    return () => { requestId.current += 1 }
  }, [open, brand, groupCode, keyword, page])

  // 回落数据：目录接口未下发商品级适用门店时（后端未升级）才用当前集团的真实门店。
  // 正常链路下商品级 stores 已由服务端按绑定表全量返回（含其它集团），不经过这里，不能拿本集团门店覆盖它。
  useEffect(() => {
    if (!open || !brand || !groupCode) { setGroupStores([]); return }
    let active = true
    fetchStores({ page: 1, size: 500 })
      .then(async res => {
        let all = [...(res.records ?? [])]
        const pages = Math.ceil(res.total / 500)
        for (let current = 2; current <= pages; current += 1) {
          const next = await fetchStores({ page: current, size: 500 })
          all = all.concat(next.records ?? [])
        }
        if (!active) return
        // 回落只覆盖本集团门店（拿不到商品级绑定），但仍带上集团归属：面板分组标题不致于退化成「未归属集团」
        setGroupStores(all.filter(store => store.groupCode === groupCode
          && (!store.brand || store.brand.split(',').some(value => value.trim() === brand)))
          .map(store => ({ id: store.storeCode, name: store.storeName, groupCode: store.groupCode, groupName: store.groupName })))
      })
      .catch(() => { if (active) setGroupStores([]) })
    return () => { active = false }
  }, [open, brand, groupCode])

  const selectedList = useMemo(() => Array.from(draftSelected.values()), [draftSelected])
  const visibleSelected = useMemo(() => {
    const key = rightKeyword.trim().toLowerCase()
    if (!key) return selectedList
    return selectedList.filter(item => item.name.toLowerCase().includes(key) || item.id.toLowerCase().includes(key))
  }, [selectedList, rightKeyword])
  const locked = useMemo(() => new Set(lockedIds), [lockedIds])

  const pageSelectedCount = records.filter(item => draftSelected.has(item.id)).length
  const leftAllChecked = records.length > 0 && pageSelectedCount === records.length
  const leftIndeterminate = pageSelectedCount > 0 && !leftAllChecked
  const rightSelectable = useMemo(() => visibleSelected.filter(item => !locked.has(item.id)), [visibleSelected, locked])
  const rightAllChecked = rightSelectable.length > 0 && rightSelectable.every(item => rightChecked.includes(item.id))
  const rightIndeterminate = rightChecked.some(id => rightSelectable.some(item => item.id === id)) && !rightAllChecked

  const addItems = (items: WaterfallCatalogItem[]) => {
    setDraftSelected(prev => {
      const next = new Map(prev)
      for (const item of items) {
        if (next.size >= MAX_SELECTED_PRODUCTS) {
          message.warning(`单批最多选择 ${MAX_SELECTED_PRODUCTS} 个商品`)
          break
        }
        next.set(item.id, item)
      }
      return next
    })
  }

  const removeItems = (ids: string[]) => {
    const removable = ids.filter(id => !locked.has(id))
    if (removable.length !== ids.length) message.warning('已投放商品需先清除对应格子才能移除')
    setDraftSelected(prev => {
      const next = new Map(prev)
      removable.forEach(id => next.delete(id))
      return next
    })
    setRightChecked([])
  }

  const toggleLeft = (item: WaterfallCatalogItem, checked: boolean) => {
    if (locked.has(item.id)) return
    if (checked) addItems([item])
    else removeItems([item.id])
  }

  const leftColumns: ColumnsType<WaterfallCatalogItem> = [
    {
      title: <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Checkbox aria-label="全选本页商品" checked={leftAllChecked} indeterminate={leftIndeterminate}
          onChange={event => event.target.checked ? addItems(records) : removeItems(records.map(item => item.id))} />
        <span>商品ID</span>
      </div>,
      dataIndex: 'id', width: 104,
      render: (id: string, item) => <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Checkbox checked={draftSelected.has(id)} disabled={locked.has(id)} onChange={event => toggleLeft(item, event.target.checked)} />
        <span style={{ wordBreak: 'break-all' }}>{id}</span>
      </div>,
    },
    {
      title: '商品名称', dataIndex: 'name',
      render: (name: string, item) => <div style={{ minWidth: 0, lineHeight: 1.5 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, wordBreak: 'break-word', whiteSpace: 'normal' }}>
          <span>{name}</span>
          {draftSelected.has(item.id) && <Tag color="blue" style={{ marginInlineEnd: 0, flexShrink: 0 }}>已选</Tag>}
        </div>
      </div>,
    },
    { title: '价格', dataIndex: 'price', width: 76, align: 'right', render: (price?: number) => `MOP ${price ?? '--'}` },
    {
      title: '适用门店', key: 'applicableStores', width: 108,
      render: (_: unknown, item) => <ProductStoreSummary stores={item.applicableStores ?? groupStores} />,
    },
  ]

  const rightColumns: ColumnsType<WaterfallCatalogItem> = [
    {
      title: <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Checkbox aria-label="全选已选商品" checked={rightAllChecked} indeterminate={rightIndeterminate}
          onChange={event => setRightChecked(event.target.checked ? rightSelectable.map(item => item.id) : [])} />
        <span>商品ID</span>
      </div>,
      dataIndex: 'id', width: 104,
      render: (id: string, item) => <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Checkbox checked={rightChecked.includes(id)} disabled={locked.has(id)}
          onChange={event => setRightChecked(prev => event.target.checked ? [...prev, id] : prev.filter(value => value !== id))} />
        <span style={{ wordBreak: 'break-all' }}>{id}</span>
      </div>,
    },
    {
      title: '商品名称', dataIndex: 'name',
      render: (name: string, item) => <div style={{ minWidth: 0, lineHeight: 1.5 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, wordBreak: 'break-word', whiteSpace: 'normal' }}>
          <span>{name}</span>
          {locked.has(item.id) && <Tag color="orange" style={{ marginInlineEnd: 0, flexShrink: 0 }}>已投放</Tag>}
        </div>
      </div>,
    },
    { title: '价格', dataIndex: 'price', width: 76, align: 'right', render: (price?: number) => `MOP ${price ?? '--'}` },
    {
      title: '适用门店', key: 'applicableStores', width: 108,
      render: (_: unknown, item) => <ProductStoreSummary stores={item.applicableStores ?? groupStores} />,
    },
  ]

  return <Modal
    open={open}
    title="选择推广商品"
    width="min(1240px, 96vw)"
    centered
    styles={{ body: { maxHeight: 'calc(100vh - 160px)', overflowY: 'auto' } }}
    onCancel={onCancel}
    onOk={() => onConfirm(selectedList.map(item => ({ ...item, applicableStores: item.applicableStores ?? groupStores })))}
    okText="确认选择"
    cancelText="取消"
    destroyOnClose
  >
    <Alert type="info" showIcon style={{ marginBottom: 12 }}
      message={`已选 ${selectedList.length} / ${MAX_SELECTED_PRODUCTS} 个商品；左侧勾选/取消会立即同步，确认后可在下方切换当前画笔商品。`} />
    {/* 高度跟视口收缩：固定 560 在 800px 高的屏上会把表格底部顶出屏幕，弹窗整体又不滚动，最后一行只能半截。 */}
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16, height: 'min(560px, calc(100vh - 300px))' }}>
      <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, padding: 12, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Input
          value={keyword}
          onChange={event => { setKeyword(event.target.value); setPage(1) }}
          placeholder="搜索商品名称 / 商品ID"
          prefix={<SearchOutlined />}
          allowClear
          style={{ marginBottom: 10 }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>全部可售商品 {total} 条</span>
          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>本页已选 {pageSelectedCount}</span>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          {loading ? <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
            : loadError ? <Alert type="error" showIcon message={loadError} />
              : <Table<WaterfallCatalogItem>
                rowKey="id"
                size="small"
                tableLayout="fixed"
                columns={leftColumns}
                dataSource={records}
                pagination={false}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的可售商品" /> }}
              />}
        </div>
        <div style={{ marginTop: 10, textAlign: 'right' }}>
          <Pagination size="small" current={page} pageSize={PAGE_SIZE} total={total} showSizeChanger={false}
            onChange={next => setPage(next)} />
        </div>
      </div>

      <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, padding: 12, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Input value={rightKeyword} onChange={event => setRightKeyword(event.target.value)} placeholder="搜索已选商品" allowClear style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>已选 {selectedList.length} 个</span>
          <Button size="small" danger icon={<DeleteOutlined />} disabled={!rightChecked.length}
            onClick={() => removeItems(rightChecked)}>批量移除</Button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <Table<WaterfallCatalogItem>
            rowKey="id"
            size="small"
            tableLayout="fixed"
            columns={rightColumns}
            dataSource={visibleSelected}
            pagination={false}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未选择商品" /> }}
          />
        </div>
      </div>
    </div>
  </Modal>
}
