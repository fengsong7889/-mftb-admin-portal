/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 積分抵扣模板 — 團購到店系統
 * <p>列照搬采集档案：模板ID、模板名稱、每份積分抵扣比例、每份補貼上限(MOP)、創建時間 + 查看/編輯/刪除。
 * 「查看」在源系统是弹窗预览，这里按表单页只读态处理会与规范冲突，故并入编辑页展示（同一份字段不再开两个入口）。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import { GB_DICT_STATUS, groupbuyPointsTemplateApi } from '@/api/groupbuyProduct'
import type { GroupbuyPointsTemplate } from '@/api/groupbuyProduct'

export default function PointsTemplateList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<GroupbuyPointsTemplate[]>([])
  const [keyword, setKeyword] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await groupbuyPointsTemplateApi.list({ keyword: keyword || undefined }))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [keyword, t])

  useEffect(() => { void loadData() }, [loadData])

  const rows = dataSource.map((item, index) => ({ ...item, seq: index + 1 }))

  const handleSearch = () => setKeyword((form.getFieldValue('keyword') ?? '').trim())
  const handleReset = () => { form.resetFields(); setKeyword('') }

  const handleDelete = (record: GroupbuyPointsTemplate) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteTemplate', { name: record.templateName, count: record.productCount ?? 0 }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await groupbuyPointsTemplateApi.remove(record.id)
          message.success(t('deleted'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('pointsTemplateTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colTemplateId'), dataIndex: 'id' },
      { title: t('colTemplateName'), dataIndex: 'templateName' },
      { title: t('colDeductRatio'), dataIndex: 'deductRatio' },
      { title: t('colSubsidyCap'), dataIndex: 'subsidyCap' },
      { title: t('colProductCount'), dataIndex: 'productCount' },
      { title: t('colStatus'), dataIndex: 'status', render: (v: number) => (v === GB_DICT_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')) },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<GroupbuyPointsTemplate & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colTemplateId'), dataIndex: 'id', key: 'id', width: 110 },
    { title: t('colTemplateName'), dataIndex: 'templateName', key: 'templateName', width: 300 },
    {
      title: t('colDeductRatio'), dataIndex: 'deductRatio', key: 'deductRatio', width: 170, align: 'right',
      render: (val: number) => `${val}%`,
    },
    {
      title: t('colSubsidyCap'), dataIndex: 'subsidyCap', key: 'subsidyCap', width: 190, align: 'right',
      render: (val: number) => `MOP ${Number(val).toFixed(2)}`,
    },
    { title: t('colProductCount'), dataIndex: 'productCount', key: 'productCount', width: 120, align: 'center', render: (v?: number) => v ?? 0 },
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (val: number) => (
        <Tag color={val === GB_DICT_STATUS.ENABLED ? 'green' : 'default'}>
          {val === GB_DICT_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')}
        </Tag>
      ),
    },
    { title: t('colCreatedAt'), dataIndex: 'createdAt', key: 'createdAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 150, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/groupbuy-points-template-form?id=${record.id}`)}>
            {t('common:edit')}
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-points-template', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyPointsTemplate & { seq: number }>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colTemplateName')} name="keyword">
            <Input placeholder={t('templateNamePlaceholder')} allowClear />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/groupbuy-points-template-form')}>{t('addTemplate')}</Button>
          {configComponent}
        </div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={rows}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => t('common:total', { count: total }) }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('pointsTemplateNote')}</div>
    </div>
  )
}
