/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品分類（主管勿刪）— 團購到店系統
 * <p>列照搬采集档案：分類ID、分類名稱、分類圖片（中文）、分類圖片（英文）、子分類數、狀態、操作。
 * 行操作只有 編輯 / 隱藏顯示，没有刪除：菜单名「主管勿刪」与存量商品行按 categoryCode 关联，
 * 删掉类目会让已挂商品指向一个不存在的分类，接口层也没有 delete 端点。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Space, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { sumColumnWidths } from './components/sumColumnWidths'
import { GB_CATEGORY_STATUS, groupbuyProductCategoryApi } from '@/api/groupbuyProduct'
import type { GroupbuyProductCategoryNode } from '@/api/groupbuyProduct'

type CategoryRow = GroupbuyProductCategoryNode & { seq: number, children?: CategoryRow[] }

/** 同级内重排序号（跨级不累计，与源系统一致） */
function withSeq(nodes: GroupbuyProductCategoryNode[]): CategoryRow[] {
  return nodes.map((node, index) => ({
    ...node,
    seq: index + 1,
    children: node.children?.length ? withSeq(node.children) : undefined,
  }))
}

export default function ProductCategoryTreeList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [tree, setTree] = useState<CategoryRow[]>([])
  const [keyword, setKeyword] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await groupbuyProductCategoryApi.list({ includeDisabled: true, keyword: keyword || undefined })
      setTree(withSeq(rows))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [keyword, t])

  useEffect(() => { void loadData() }, [loadData])

  const handleSearch = () => setKeyword((form.getFieldValue('keyword') ?? '').trim())
  const handleReset = () => { form.resetFields(); setKeyword('') }

  const handleToggle = async (record: GroupbuyProductCategoryNode) => {
    const next = record.status === GB_CATEGORY_STATUS.ENABLED ? GB_CATEGORY_STATUS.DISABLED : GB_CATEGORY_STATUS.ENABLED
    try {
      await groupbuyProductCategoryApi.toggle(record.id, next)
      message.success(next === GB_CATEGORY_STATUS.ENABLED ? t('categoryShown') : t('categoryHidden'))
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    }
  }

  const renderImage = (url?: string | null) => (url
    ? <img src={url} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6 }} />
    : '-')

  const columns: TableColumnsType<CategoryRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colCategoryCode'), dataIndex: 'categoryCode', key: 'categoryCode', width: 140 },
    { title: t('colCategoryName'), dataIndex: 'categoryName', key: 'categoryName', width: 220 },
    { title: t('colImageZh'), dataIndex: 'imageZh', key: 'imageZh', width: 140, render: renderImage },
    { title: t('colImageEn'), dataIndex: 'imageEn', key: 'imageEn', width: 140, render: renderImage },
    { title: t('colChildCount'), dataIndex: 'childCount', key: 'childCount', width: 110, align: 'center', render: (v?: number) => v ?? 0 },
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (val: number) => (
        <Tag color={val === GB_CATEGORY_STATUS.ENABLED ? 'green' : 'default'}>
          {val === GB_CATEGORY_STATUS.ENABLED ? t('categoryEnabledLabel') : t('categoryDisabledLabel')}
        </Tag>
      ),
    },
    { title: t('colUpdatedAt'), dataIndex: 'updatedAt', key: 'updatedAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 190, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/groupbuy-product-category-form?id=${record.id}`)}>
            {t('common:edit')}
          </Button>
          <Button type="link" size="small" onClick={() => void handleToggle(record)}>
            {record.status === GB_CATEGORY_STATUS.ENABLED ? t('hide') : t('show')}
          </Button>
          {record.level < 3 && (
            <Button type="link" size="small" onClick={() => navigate(`/groupbuy-product-category-form?parentId=${record.id}`)}>
              {t('addSubCategory')}
            </Button>
          )}
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-product-category', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<CategoryRow>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colCategoryName')} name="keyword">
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
        <div className="action-section-left" />
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/groupbuy-product-category-form')}>
            {t('addRootCategory')}
          </Button>
          {configComponent}
        </div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={tree}
        rowKey="id"
        loading={loading}
        pagination={false}
        expandable={keyword ? undefined : { defaultExpandAllRows: true }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('productCategoryNote')}</div>
    </div>
  )
}
