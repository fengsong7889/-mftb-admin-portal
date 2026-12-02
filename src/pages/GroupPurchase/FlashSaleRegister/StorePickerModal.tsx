/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 团购商品可售门店选择弹窗（商品管理操作列「適用門店」）
 * <p>
 * 筛选：所属品牌 + 集團ID/名稱 + 門店ID/名稱（均为下拉输入搜索，关键字同时命中 ID 与名称）；
 * 支持跨集团多选（2026-12-02 裁定），确认时整批替换，集团/品牌归属由服务端从门店主数据反推。
 */
import { useCallback, useEffect, useMemo, useState, type Key } from 'react'
import { Button, Form, Modal, Select, Space, Table, Tag, Typography } from 'antd'
import type { TableColumnsType, TableProps } from 'antd'
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import RemoteSearchSelect from '@/components/RemoteSearchSelect'
import type { OptionItem } from '@/api/types'
import { fetchStores, type StoreItem } from '@/api/store'
import type { ProductAdminVO } from '@/api/productAdmin'

interface StorePickerModalProps {
  open: boolean
  /** 当前编辑的商品；已绑门店由 product.stores 回显 */
  product: ProductAdminVO | null
  onCancel: () => void
  /** 确认选择：整批替换可售门店（服务端校验同集团并反推归属） */
  onConfirm: (storeIds: number[]) => void
}

interface StorePickerRow {
  storeId: number
  storeCode: string
  storeName: string
  groupCode: string
  groupName: string
  brands: string[]
}

interface PickerFilters {
  brand?: string
  /** 集团编码（由「集團ID/名稱」下拉搜索选中） */
  group?: string
  /** 门店编码（由「門店ID/名稱」下拉搜索选中） */
  store?: string
}

const BRAND_LABEL: Record<string, string> = { flashBee: '閃蜂', mFood: 'mFood' }
const BRAND_OPTIONS = Object.entries(BRAND_LABEL).map(([value, label]) => ({ value, label }))

/** 门店品牌列为逗号分隔多值（如 'flashBee,mFood'） */
const toRow = (s: StoreItem): StorePickerRow => ({
  storeId: s.id,
  storeCode: s.storeCode,
  storeName: s.storeName,
  groupCode: s.groupCode ?? '',
  groupName: s.groupName ?? '',
  brands: (s.brand ?? '').split(',').map(b => b.trim()).filter(Boolean),
})

const getSortValue = (row: StorePickerRow, key: string): string => {
  switch (key) {
    case 'brand': return row.brands.join(',')
    case 'groupId': return row.groupCode
    case 'groupName': return row.groupName
    case 'storeCode': return row.storeCode
    case 'storeName': return row.storeName
    default: return ''
  }
}

export default function StorePickerModal({ open, product, onCancel, onConfirm }: StorePickerModalProps) {
  const [rows, setRows] = useState<StorePickerRow[]>([])
  const [loading, setLoading] = useState(false)
  const [draftFilters, setDraftFilters] = useState<PickerFilters>({})
  const [appliedFilters, setAppliedFilters] = useState<PickerFilters>({})
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([])
  const [showSelectedOnly, setShowSelectedOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const [sortState, setSortState] = useState<{ columnKey?: string; order?: 'ascend' | 'descend' | null }>({})

  // 打开时拉全量门店（分页聚合，与商品推广门店候选同口径）
  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    fetchStores({ page: 1, size: 500 })
      .then(async res => {
        let all = [...(res.records ?? [])]
        const pages = Math.ceil((res.total ?? 0) / 500)
        for (let current = 2; current <= pages; current += 1) {
          const next = await fetchStores({ page: current, size: 500 })
          all = all.concat(next.records ?? [])
        }
        if (active) setRows(all.map(toRow))
      })
      .catch(() => { if (active) setRows([]) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [open])

  // 打开时回显当前商品已绑门店，并重置筛选/分页/排序
  useEffect(() => {
    if (!open) return
    setSelectedRowKeys((product?.stores ?? []).map(s => s.storeId))
    setDraftFilters({})
    setAppliedFilters({})
    setShowSelectedOnly(false)
    setPage(1)
    setSortState({})
  }, [open, product])

  const groupFilterOptions = useMemo<OptionItem[]>(() => {
    const map = new Map<string, OptionItem>()
    rows.forEach(r => {
      if (r.groupCode) map.set(r.groupCode, { value: r.groupCode, label: `${r.groupName}（${r.groupCode}）` })
    })
    return [...map.values()]
  }, [rows])

  const storeFilterOptions = useMemo<OptionItem[]>(() => {
    const map = new Map<string, OptionItem>()
    rows.forEach(r => {
      map.set(r.storeCode, { value: r.storeCode, label: `${r.storeName}（${r.storeCode}）` })
    })
    return [...map.values()]
  }, [rows])

  // 选项 label 同时含名称与编码，输入关键字即可按 ID 或名称匹配
  const fetchGroupOptions = useCallback(async (keyword: string) => {
    const key = keyword.trim().toLowerCase()
    return groupFilterOptions.filter(item => !key || item.label.toLowerCase().includes(key))
  }, [groupFilterOptions])

  const fetchStoreFilterOptions = useCallback(async (keyword: string) => {
    const key = keyword.trim().toLowerCase()
    return storeFilterOptions.filter(item => !key || item.label.toLowerCase().includes(key))
  }, [storeFilterOptions])

  const filteredRows = useMemo(() => {
    return rows.filter(r => {
      if (appliedFilters.brand && !r.brands.includes(appliedFilters.brand)) return false
      if (appliedFilters.group && r.groupCode !== appliedFilters.group) return false
      if (appliedFilters.store && r.storeCode !== appliedFilters.store) return false
      return true
    })
  }, [rows, appliedFilters])

  const sortedRows = useMemo(() => {
    const { columnKey, order } = sortState
    if (!columnKey || !order) return filteredRows
    const sorted = [...filteredRows].sort((a, b) =>
      getSortValue(a, columnKey).localeCompare(getSortValue(b, columnKey), 'zh-Hant', { numeric: true }))
    return order === 'descend' ? sorted.reverse() : sorted
  }, [filteredRows, sortState])

  const visibleRows = useMemo(() => {
    return showSelectedOnly ? sortedRows.filter(r => selectedRowKeys.includes(r.storeId)) : sortedRows
  }, [sortedRows, selectedRowKeys, showSelectedOnly])

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize
    return visibleRows.slice(start, start + pageSize)
  }, [visibleRows, page, pageSize])

  const handleSearch = () => {
    setAppliedFilters({ ...draftFilters })
    setPage(1)
  }

  const handleReset = () => {
    setDraftFilters({})
    setAppliedFilters({})
    setPage(1)
  }

  const handleTableChange: TableProps<StorePickerRow>['onChange'] = (pag, _filters, sorter) => {
    setPage(pag.current ?? 1)
    setPageSize(pag.pageSize ?? 50)
    const nextSorter = Array.isArray(sorter) ? sorter[0] : sorter
    setSortState({
      columnKey: nextSorter?.columnKey == null ? undefined : String(nextSorter.columnKey),
      order: nextSorter?.order,
    })
  }

  const handleClearSelection = () => {
    setSelectedRowKeys([])
    setShowSelectedOnly(false)
    setPage(1)
  }

  const handleConfirm = () => {
    onConfirm(selectedRowKeys.map(k => Number(k)))
  }

  const columns: TableColumnsType<StorePickerRow> = [
    {
      title: '序號', key: 'rank', width: 60, fixed: 'left',
      render: (_: unknown, __: StorePickerRow, index: number) => (page - 1) * pageSize + index + 1,
    },
    {
      title: '所屬品牌', key: 'brand', width: 130, sorter: true,
      render: (_: unknown, row: StorePickerRow) => (
        <Space size={4}>
          {row.brands.map(brand => (
            <Tag key={brand} color={brand === 'mFood' ? 'orange' : 'gold'}>{BRAND_LABEL[brand] ?? brand}</Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '集團ID', dataIndex: 'groupCode', key: 'groupId', width: 150, sorter: true,
      render: (value: string) => value
        ? <Typography.Text copyable={{ text: value, tooltips: ['複製', '已複製'] }} style={{ whiteSpace: 'nowrap' }}>{value}</Typography.Text>
        : '-',
    },
    { title: '集團名稱', dataIndex: 'groupName', key: 'groupName', width: 190, sorter: true },
    {
      title: '門店ID', dataIndex: 'storeCode', key: 'storeCode', width: 150, sorter: true,
      render: (value: string) => <Typography.Text copyable={{ text: value, tooltips: ['複製', '已複製'] }} style={{ whiteSpace: 'nowrap' }}>{value}</Typography.Text>,
    },
    { title: '門店名稱', dataIndex: 'storeName', key: 'storeName', width: 250, sorter: true },
  ]

  return (
    <Modal
      title="添加門店"
      open={open}
      onCancel={onCancel}
      width={1100}
      destroyOnClose
      footer={[
        <Button key="clear" onClick={handleClearSelection}>取消選擇</Button>,
        <Button key="confirm" type="primary" onClick={handleConfirm}>確認選擇</Button>,
      ]}
    >
      <Form layout="vertical"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '16px 12px', marginBottom: 16 }}>
        <Form.Item label="所屬品牌" style={{ gridColumn: 'span 2' }}>
          <Select placeholder="請選擇" allowClear value={draftFilters.brand}
            onChange={(value) => setDraftFilters(prev => ({ ...prev, brand: value }))}
            options={BRAND_OPTIONS} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label="集團ID/名稱" style={{ gridColumn: 'span 2' }}>
          <RemoteSearchSelect placeholder="請輸入集團ID或名稱" value={draftFilters.group}
            onChange={(value) => setDraftFilters(prev => ({ ...prev, group: value }))}
            fetchOptions={fetchGroupOptions} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label="門店ID/名稱" style={{ gridColumn: 'span 2' }}>
          <RemoteSearchSelect placeholder="請輸入門店ID或名稱" value={draftFilters.store}
            onChange={(value) => setDraftFilters(prev => ({ ...prev, store: value }))}
            fetchOptions={fetchStoreFilterOptions} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item style={{ gridColumn: '1 / -1', textAlign: 'right' }}>
          <Space>
            <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
          </Space>
        </Form.Item>
      </Form>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <span>已選 {selectedRowKeys.length} 項</span>
        <Button type="link" size="small" onClick={() => { setShowSelectedOnly(value => !value); setPage(1) }}>
          {showSelectedOnly ? '查看全部' : '查看已選'}
        </Button>
      </div>

      <Table
        columns={columns}
        dataSource={pagedRows}
        rowKey="storeId"
        loading={loading}
        rowSelection={{ selectedRowKeys, onChange: setSelectedRowKeys }}
        onChange={handleTableChange}
        pagination={{
          current: page,
          pageSize,
          total: visibleRows.length,
          showSizeChanger: true,
          showQuickJumper: true,
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: (count: number) => `共 ${count} 項`,
        }}
        scroll={{ x: 1000 }}
        size="middle"
      />
    </Modal>
  )
}
