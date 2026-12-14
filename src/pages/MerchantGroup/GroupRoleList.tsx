/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 集團權限（運營主管）（商家中台系统 · 已归入权限管理系统菜单）
 * 筛选项与列照搬源系统「集團權限(運營主管)」：角色名稱筛选，8 列 + 編輯/停用行操作，页操作新增角色。
 * 角色复用 sys_role（作用域 role_scope=2），接口 /api/merchant-roles；跨系统细项授权仍走授權中心。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Space, Form, Input, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/shared'
import type { MerchantRoleItem } from '@/api/merchantRole'
import {
  MERCHANT_AUTH_LABEL_KEY,
  MERCHANT_ROLE_STATUS,
  fetchMerchantRoles,
  setMerchantRoleStatus,
} from '@/api/merchantRole'

type RoleRow = MerchantRoleItem & { seq: number }

export default function GroupRoleList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [dataSource, setDataSource] = useState<MerchantRoleItem[]>([])

  /** 授权列按当前语言渲染菜单名，缺映射时回退后端存储名 */
  const authText = useCallback((record: MerchantRoleItem) => {
    if (!record.authMenus?.length) return '-'
    return record.authMenus
      .map(menu => (MERCHANT_AUTH_LABEL_KEY[menu.menuKey] ? t(MERCHANT_AUTH_LABEL_KEY[menu.menuKey]) : menu.menuName || menu.menuKey))
      .join(' / ')
  }, [t])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await fetchMerchantRoles(keyword || undefined))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [keyword, t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const rows: RoleRow[] = dataSource.map((item, index) => ({ ...item, seq: index + 1 }))

  const handleSearch = () => {
    setKeyword((form.getFieldValue('roleName') ?? '').trim())
  }

  const handleReset = () => {
    form.resetFields()
    setKeyword('')
  }

  const handleAdd = () => {
    navigate('/merchant-role-form')
  }

  const handleEdit = (record: RoleRow) => {
    navigate(`/merchant-role-form?id=${record.id}`)
  }

  const handleToggleStatus = (record: RoleRow) => {
    const disabling = record.status === MERCHANT_ROLE_STATUS.ENABLED
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className={`confirm-icon-wrapper${disabling ? ' confirm-icon-wrapper--danger' : ''}`}><span className="confirm-icon-text">!</span></div>,
      title: disabling ? t('confirmDisable') : t('confirmEnable'),
      content: disabling
        ? t('confirmDisableRole', { name: record.name, count: record.userCount })
        : t('confirmEnableRole', { name: record.name }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: disabling ? { danger: true } : undefined,
      onOk: async () => {
        try {
          await setMerchantRoleStatus(record.id, disabling ? MERCHANT_ROLE_STATUS.DISABLED : MERCHANT_ROLE_STATUS.ENABLED)
          message.success(disabling ? t('roleDisabled') : t('roleEnabled'))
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
    exportToCSV(`${t('roleTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colRoleName'), dataIndex: 'name' },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
      { title: t('colUserCount'), dataIndex: 'userCount' },
      { title: t('colDefaultAuth'), dataIndex: 'authMenus', render: (_: unknown, record: MerchantRoleItem) => authText(record) },
      { title: t('colStatus'), dataIndex: 'status', render: (v: number) => (v === MERCHANT_ROLE_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')) },
      { title: t('colDescription'), dataIndex: 'description' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<RoleRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colRoleName'), dataIndex: 'name', key: 'name', width: 160 },
    { title: t('colCreatedAt'), dataIndex: 'createdAt', key: 'createdAt', width: 170, render: (v: string) => v || '-' },
    { title: t('colUserCount'), dataIndex: 'userCount', key: 'userCount', width: 100, align: 'center' },
    {
      title: t('colDefaultAuth'),
      dataIndex: 'authMenus',
      key: 'authMenus',
      width: 280,
      ellipsis: true,
      render: (_: unknown, record) => authText(record),
    },
    {
      title: t('colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (val: number) => (
        <Tag color={val === MERCHANT_ROLE_STATUS.ENABLED ? 'green' : undefined}>
          {val === MERCHANT_ROLE_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')}
        </Tag>
      ),
    },
    { title: t('colDescription'), dataIndex: 'description', key: 'description', width: 260, ellipsis: true, render: (v: string) => v || '-' },
    {
      title: t('common:action'),
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          <Button
            type="link"
            size="small"
            danger={record.status === MERCHANT_ROLE_STATUS.ENABLED}
            onClick={() => handleToggleStatus(record)}
          >
            {record.status === MERCHANT_ROLE_STATUS.ENABLED ? t('statusDisabled') : t('statusEnabled')}
          </Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-role-manage', columnMeta, [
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
        loading={loading}
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => t('common:total', { count: total }) }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('roleSourceNote')}</div>
    </div>
  )
}
