/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家角色管理（商家权限配置 · 权限管理系统菜单）
 * <p>界面与平台侧「角色管理」保持同一套结构：搜索区 → 操作区 → 表格 → 弹窗式新增/编辑，
 * 避免同一功能出现两套风格（旧版新增/编辑跳独立表单页，与平台侧不一致）。
 * <p>只管角色本身：能进哪些系统、看哪些菜单由「商家授权中心」保存，
 * 能看哪些门店由「商家数据授权」保存，三者权限面分开。
 * <p>角色复用 sys_role（作用域 role_scope=2），接口 /api/merchant-roles。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, Modal, Select, Switch, Table, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { ExportOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/shared'
import type { MerchantRoleItem } from '@/api/merchantRole'
import {
  MERCHANT_AUTH_LABEL_KEY,
  MERCHANT_ROLE_STATUS,
  createMerchantRole,
  fetchMerchantRoles,
  setMerchantRoleStatus,
  updateMerchantRole,
} from '@/api/merchantRole'

interface RoleFormValues {
  roleName?: string
  description?: string
  status?: number
}

export default function GroupRoleList() {
  const { t } = useTranslation('merchantGroup')
  const [searchForm] = Form.useForm<{ roleName?: string; status?: number }>()
  const [form] = Form.useForm<RoleFormValues>()
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState<number | undefined>(undefined)
  const [dataSource, setDataSource] = useState<MerchantRoleItem[]>([])
  const [editVisible, setEditVisible] = useState(false)
  const [editing, setEditing] = useState<MerchantRoleItem | null>(null)

  /** 状态选项（依赖 t，定义在组件内以便响应语言切换） */
  const STATUS_OPTIONS = [
    { value: MERCHANT_ROLE_STATUS.ENABLED, label: t('statusEnabled') },
    { value: MERCHANT_ROLE_STATUS.DISABLED, label: t('statusDisabled') },
  ]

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

  /** 表格数据：角色名称走服务端关键字，状态在前端过滤（接口无状态参数） */
  const tableData = useMemo(
    () => (status === undefined ? dataSource : dataSource.filter(role => role.status === status)),
    [dataSource, status],
  )

  const handleSearch = () => {
    const values = searchForm.getFieldsValue()
    setKeyword((values.roleName ?? '').trim())
    setStatus(values.status)
  }

  const handleReset = () => {
    searchForm.resetFields()
    setKeyword('')
    setStatus(undefined)
  }

  /** 新增角色 */
  const handleCreate = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ status: MERCHANT_ROLE_STATUS.ENABLED })
    setEditVisible(true)
  }

  /** 编辑角色（只改基本信息，授权面不在本弹窗） */
  const handleEdit = (record: MerchantRoleItem) => {
    setEditing(record)
    form.setFieldsValue({
      roleName: record.name,
      description: record.description,
      status: record.status,
    })
    setEditVisible(true)
  }

  const handleSubmit = async () => {
    let values: RoleFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      name: (values.roleName ?? '').trim(),
      description: values.description?.trim(),
      status: values.status ?? MERCHANT_ROLE_STATUS.ENABLED,
    }
    setSubmitting(true)
    try {
      if (editing) {
        await updateMerchantRole(editing.id, payload)
        message.success(t('roleUpdated'))
      } else {
        await createMerchantRole(payload)
        message.success(t('roleCreated'))
      }
      setEditVisible(false)
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleStatus = (record: MerchantRoleItem) => {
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
    if (!tableData.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('roleManage')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colRoleName'), dataIndex: 'name' },
      { title: t('colDescription'), dataIndex: 'description' },
      { title: t('colDefaultAuth'), dataIndex: 'authMenus', render: (_: unknown, record: MerchantRoleItem) => authText(record) },
      { title: t('colStatus'), dataIndex: 'status', render: (v: number) => (v === MERCHANT_ROLE_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')) },
      { title: t('colUserCount'), dataIndex: 'userCount' },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
    ], tableData)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<MerchantRoleItem> = [
    { title: t('colRoleName'), dataIndex: 'name', key: 'name', width: 200 },
    {
      title: t('colDescription'),
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      render: (v: string) => v || '-',
    },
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
      width: 100,
      render: (_: unknown, record) => (
        <Switch
          checked={record.status === MERCHANT_ROLE_STATUS.ENABLED}
          checkedChildren={t('statusEnabled')}
          unCheckedChildren={t('statusDisabled')}
          onChange={() => handleToggleStatus(record)}
        />
      ),
    },
    {
      title: t('colUserCount'),
      dataIndex: 'userCount',
      key: 'userCount',
      width: 110,
      render: (v: number) => v ?? 0,
    },
    {
      title: t('colCreatedAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (v: string) => v || '-',
    },
    {
      title: t('common:action'),
      key: 'action',
      width: 110,
      render: (_: unknown, record) => (
        <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-role-manage', columnMeta, [
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<MerchantRoleItem>

  return (
    <div className="content-area">
      {/* 搜索区 */}
      <div className="search-section">
        <Form form={searchForm} layout="inline">
          <Form.Item label={t('colRoleName')} name="roleName">
            <Input placeholder={t('roleNamePlaceholder')} allowClear onPressEnter={handleSearch} />
          </Form.Item>
          <Form.Item label={t('colStatus')} name="status">
            <Select placeholder={t('common:all')} allowClear options={STATUS_OPTIONS} />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common:search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 操作区 */}
      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>{t('common:export')}</Button>
        </div>
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>{t('addRole')}</Button>
          {configComponent}
        </div>
      </div>

      {/* 表格 */}
      <Table
        columns={appliedColumns}
        dataSource={tableData}
        rowKey="id"
        loading={loading}
        pagination={{
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total) => t('common:total', { count: total }),
        }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />

      {/* 新增/编辑角色弹窗（只提交角色基本信息；授权面到「商家授权中心」配） */}
      <Modal
        title={editing ? t('editRoleTitle') : t('addRole')}
        open={editVisible}
        onOk={handleSubmit}
        onCancel={() => setEditVisible(false)}
        confirmLoading={submitting}
        okText={t('common:save')}
        cancelText={t('common:cancel')}
        width={500}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="roleName"
            label={t('colRoleName')}
            rules={[
              { required: true, message: t('roleNamePlaceholder') },
              { max: 64, message: t('roleNameMax') },
            ]}
          >
            <Input placeholder={t('roleNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item name="description" label={t('colDescription')} rules={[{ max: 200, message: t('descriptionMax') }]}>
            <Input.TextArea rows={3} placeholder={t('roleDescPlaceholder')} maxLength={200} showCount />
          </Form.Item>
          <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusPlaceholder') }]}>
            <Select options={STATUS_OPTIONS} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
