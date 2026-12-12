/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 集團權限（運營主管）（商家中台系统 · 商戶集團管理）
 * 筛选项与列照搬源系统「集团權限(運營主管)」：角色名稱筛选，8 列 + 編輯/停用行操作，页操作新增角色。
 * 第一阶段使用 Mock 数据。
 */
import { useState, useMemo } from 'react'
import { Button, Space, Form, Input, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/shared'
import type { RoleMockItem } from './mockData'
import { MOCK_ROLES, ROLE_STATUS_TEXT } from './mockData'
import { useTranslation } from 'react-i18next'

type RoleRow = RoleMockItem & { seq: number }

export default function GroupRoleList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [keyword, setKeyword] = useState('')
  const [dataSource, setDataSource] = useState<RoleMockItem[]>(MOCK_ROLES)

  const rows = useMemo<RoleRow[]>(() => {
    return dataSource
      .filter((item) => !keyword || item.roleName.includes(keyword))
      .map((item, index) => ({ ...item, seq: index + 1 }))
  }, [dataSource, keyword])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setKeyword((values.roleName ?? '').trim())
  }

  const handleReset = () => {
    form.resetFields()
    setKeyword('')
  }

  const handleAdd = () => {
    navigate('/merchant-role-form')
  }

  const handleEdit = (record: RoleRow) => {
    navigate(`/merchant-role-form?id=${record.id}`, { state: { record } })
  }

  const handleDisable = (record: RoleRow) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDisable'),
      content: t('confirmDisableRole', { name: record.roleName, count: record.userCount }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: () => {
        setDataSource(prev => prev.map(item => item.id === record.id ? { ...item, status: 'disabled' } : item))
        message.success(t('disabledMock'))
      },
    })
  }

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`集團權限_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colRoleName'), dataIndex: 'roleName' },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
      { title: t('colUserCount'), dataIndex: 'userCount' },
      { title: t('colDefaultAuth'), dataIndex: 'defaultAuth' },
      { title: t('colStatus'), dataIndex: 'status', render: (v: RoleMockItem['status']) => ROLE_STATUS_TEXT[v] },
      { title: t('colDescription'), dataIndex: 'description' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<RoleRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colRoleName'), dataIndex: 'roleName', key: 'roleName', width: 160 },
    { title: t('colCreatedAt'), dataIndex: 'createdAt', key: 'createdAt', width: 170 },
    { title: t('colUserCount'), dataIndex: 'userCount', key: 'userCount', width: 100, align: 'center' },
    { title: t('colDefaultAuth'), dataIndex: 'defaultAuth', key: 'defaultAuth', width: 240, ellipsis: true },
    {
      title: t('colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (val: RoleMockItem['status']) => (
        <Tag color={val === 'enabled' ? 'green' : undefined}>{ROLE_STATUS_TEXT[val]}</Tag>
      ),
    },
    { title: t('colDescription'), dataIndex: 'description', key: 'description', width: 260, ellipsis: true },
    {
      title: t('common:action'),
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          {record.status === 'enabled' && (
            <Button type="link" size="small" danger onClick={() => handleDisable(record)}>{t('statusDisabled')}</Button>
          )}
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-role-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<RoleRow>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colRoleName')} name="roleName">
            <Input placeholder={t('roleNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common:search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 操作區 */}
      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>{t('common:export')}</Button>
        </div>
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('addRole')}</Button>
          {configComponent}
        </div>
      </div>

      {/* 表格 */}
      <Table
        columns={appliedColumns}
        dataSource={rows}
        rowKey="id"
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => t('common:total', { count: total }) }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('demoNoteRole')}</div>
    </div>
  )
}
