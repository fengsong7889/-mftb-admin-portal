/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 門店分類（主管級設置）— 團購到店系統
 * <p>列与操作照搬源系統「團購門店管理/門店分類」：三级树、地圖模式双 Icon、子分類數、隱藏/顯示。
 * 「主管級設置」是运营备注，不迁为菜单名，改在页面说明条表达（UI 迁移原则第 5 条）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import { GB_DICT_STATUS, groupbuyCategoryApi } from '@/api/groupbuyStore'
import type { GroupbuyCategoryItem } from '@/api/groupbuyStore'

/** 序号 = 同级内的显示行号（跨级不累计，与源系统一致）；只加 seq 字段，不动后端排序值 */
type CategoryRow = GroupbuyCategoryItem & { seq: number, children?: CategoryRow[] }

function withSeq(nodes: GroupbuyCategoryItem[]): CategoryRow[] {
  return nodes.map((node, index) => ({
    ...node,
    seq: index + 1,
    children: node.children?.length ? withSeq(node.children) : undefined,
  }))
}

const LEVEL_KEYS: Record<number, string> = {
  1: 'levelFirst',
  2: 'levelSecond',
  3: 'levelThird',
}

export default function StoreCategoryList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [tree, setTree] = useState<CategoryRow[]>([])
  const [keyword, setKeyword] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await groupbuyCategoryApi.list({ keyword: keyword || undefined })
      setTree(withSeq(rows))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [keyword, t])

  useEffect(() => { void loadData() }, [loadData])

  /** 搜索态后端返回平铺列表，此时不做树形展开，避免父级缺失导致子级挂不上 */
  const isFlat = useMemo(() => keyword.trim().length > 0, [keyword])

  const handleSearch = () => setKeyword((form.getFieldValue('keyword') ?? '').trim())
  const handleReset = () => { form.resetFields(); setKeyword('') }
  const handleAdd = (parentId?: number) =>
    navigate(parentId ? `/groupbuy-store-category-form?parentId=${parentId}` : '/groupbuy-store-category-form')

  const handleToggle = async (record: GroupbuyCategoryItem) => {
    const next = record.status === GB_DICT_STATUS.ENABLED ? GB_DICT_STATUS.DISABLED : GB_DICT_STATUS.ENABLED
    try {
      await groupbuyCategoryApi.toggle(record.id, next)
      message.success(next === GB_DICT_STATUS.ENABLED ? t('categoryShown') : t('categoryHidden'))
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    }
  }

  const handleDelete = (record: GroupbuyCategoryItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteCategory', { name: record.nameZh }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await groupbuyCategoryApi.remove(record.id)
          message.success(t('deleted'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const flattenForExport = (nodes: CategoryRow[], acc: CategoryRow[] = []): CategoryRow[] => {
    nodes.forEach(node => {
      acc.push(node)
      if (node.children?.length) flattenForExport(node.children, acc)
    })
    return acc
  }

  const handleExport = () => {
    const rows = flattenForExport(tree)
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('categoryTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colCategoryId'), dataIndex: 'id' },
      { title: t('colNameZh'), dataIndex: 'nameZh' },
      { title: t('colNameEn'), dataIndex: 'nameEn' },
      { title: t('colLevel'), dataIndex: 'level' },
      { title: t('colMapIcon'), dataIndex: 'mapIcon' },
      { title: t('colMapRestIcon'), dataIndex: 'mapRestIcon' },
      { title: t('colChildCount'), dataIndex: 'childCount' },
      { title: t('colStatus'), dataIndex: 'status', render: (v: number) => (v === GB_DICT_STATUS.ENABLED ? t('statusShown') : t('statusHidden')) },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<CategoryRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colCategoryId'), dataIndex: 'id', key: 'id', width: 100 },
    { title: t('colNameZh'), dataIndex: 'nameZh', key: 'nameZh', width: 200 },
    { title: t('colNameEn'), dataIndex: 'nameEn', key: 'nameEn', width: 200, render: (v: string) => v || '-' },
    { title: t('colLevel'), dataIndex: 'level', key: 'level', width: 100, render: (v: number) => LEVEL_KEYS[v] ? t(LEVEL_KEYS[v]) : String(v) },
    { title: t('colMapIcon'), dataIndex: 'mapIcon', key: 'mapIcon', width: 150, render: (v: string) => v || '-' },
    { title: t('colMapRestIcon'), dataIndex: 'mapRestIcon', key: 'mapRestIcon', width: 160, render: (v: string) => v || '-' },
    { title: t('colChildCount'), dataIndex: 'childCount', key: 'childCount', width: 110, align: 'center', render: (v?: number) => v ?? 0 },
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (val: number) => (
        <Tag color={val === GB_DICT_STATUS.ENABLED ? 'green' : 'default'}>
          {val === GB_DICT_STATUS.ENABLED ? t('statusShown') : t('statusHidden')}
        </Tag>
      ),
    },
    {
      title: t('common:action'), key: 'action', width: 220, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/groupbuy-store-category-form?id=${record.id}`)}>{t('common:edit')}</Button>
          <Button type="link" size="small" onClick={() => void handleToggle(record)}>
            {record.status === GB_DICT_STATUS.ENABLED ? t('hide') : t('show')}
          </Button>
          {record.level < 3 && (
            <Button type="link" size="small" onClick={() => handleAdd(record.id)}>{t('addSubCategory')}</Button>
          )}
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-store-category', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<CategoryRow>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colNameZh')} name="keyword">
            <Input placeholder={t('categoryNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common:search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>{t('common:export')}</Button>
        </div>
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => handleAdd()}>{t('addRootCategory')}</Button>
          {configComponent}
        </div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={tree}
        rowKey="id"
        loading={loading}
        pagination={false}
        expandable={isFlat ? undefined : { defaultExpandAllRows: true }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('categoryNote')}</div>
    </div>
  )
}
