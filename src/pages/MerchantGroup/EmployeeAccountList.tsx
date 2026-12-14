/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家中台 · 員工賬號管理（批次6 第二步 S3a）。
 * <p>从集团列表行操作拆成独立菜单：行操作只能按集团逐个进入，
 * 而运营真实的用法是「全量检索某个员工账号」，只有独立菜单能承载。
 * <p>筛选与列按采集档案：姓名/登錄帳號/門店名稱/角色名稱/狀態；
 * 列表列 集團名稱/姓名/手機號碼/登錄帳號/員工角色/關聯門店/狀態。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, Modal, Select, Space, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { PlusOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  MERCHANT_ACCOUNT_STATUS,
  deleteMerchantAccount,
  fetchMerchantAccounts,
  updateMerchantAccountStatus,
} from '@/api/merchantAccount'
import type { MerchantAccountItem, MerchantAccountQuery } from '@/api/merchantAccount'
import { useColumnConfig } from '@/hooks/useColumnConfig'

interface AccountFilters {
  name?: string
  loginAccount?: string
  storeName?: string
  roleName?: string
  status?: number
}

const PAGE_SIZE = 20

export default function EmployeeAccountList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm<AccountFilters>()
  const [filters, setFilters] = useState<AccountFilters>({})
  const [rows, setRows] = useState<MerchantAccountItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (current: number, query: AccountFilters) => {
    setLoading(true)
    try {
      const params: MerchantAccountQuery = { ...query, page: current, pageSize: PAGE_SIZE }
      const result = await fetchMerchantAccounts(params)
      setRows(result.records ?? [])
      setTotal(result.total ?? 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void load(page, filters)
  }, [load, page, filters])

  const handleSearch = () => {
    setPage(1)
    setFilters(form.getFieldsValue())
  }

  const handleReset = () => {
    form.resetFields()
    setPage(1)
    setFilters({})
  }

  const handleToggleStatus = useCallback((record: MerchantAccountItem) => {
    const frozen = record.status === MERCHANT_ACCOUNT_STATUS.FROZEN
    const next = frozen ? MERCHANT_ACCOUNT_STATUS.ENABLED : MERCHANT_ACCOUNT_STATUS.FROZEN
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: (
        <div className={`confirm-icon-wrapper ${frozen ? '' : 'confirm-icon-wrapper--danger'}`}>
          <span className="confirm-icon-text">!</span>
        </div>
      ),
      title: frozen ? t('unfreezeLoginTitle') : t('freezeLoginTitle'),
      content: frozen ? t('unfreezeLoginContent', { name: record.name }) : t('freezeLoginContent', { name: record.name }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: frozen ? {} : { danger: true },
      onOk: async () => {
        try {
          await updateMerchantAccountStatus(record.id, next)
          message.success(frozen ? t('accountUnfrozen') : t('accountFrozen'))
          void load(page, filters)
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }, [t, page, filters, load])

  const handleDelete = useCallback((record: MerchantAccountItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: (
        <div className="confirm-icon-wrapper confirm-icon-wrapper--danger">
          <span className="confirm-icon-text">!</span>
        </div>
      ),
      title: t('deleteAccountTitle'),
      content: t('deleteAccountContent', { name: record.name, account: record.loginAccount }),
      okText: t('common:delete'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteMerchantAccount(record.id)
          message.success(t('accountDeleted'))
          void load(page, filters)
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }, [t, page, filters, load])

  const columns: TableColumnsType<MerchantAccountItem> = useMemo(() => [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      render: (_: unknown, __: MerchantAccountItem, index: number) => (page - 1) * PAGE_SIZE + index + 1,
    },
    { title: t('colGroupName'), key: 'groupName', width: 160, render: (_: unknown, r: MerchantAccountItem) => r.groupName ?? '-' },
    { title: t('colName'), key: 'name', width: 120, render: (_: unknown, r: MerchantAccountItem) => r.name },
    { title: t('colPhone'), key: 'phone', width: 130, render: (_: unknown, r: MerchantAccountItem) => r.phone || '-' },
    { title: t('colLoginAccount'), key: 'loginAccount', width: 150, render: (_: unknown, r: MerchantAccountItem) => r.loginAccount },
    { title: t('colEmployeeRole'), key: 'roleName', width: 140, render: (_: unknown, r: MerchantAccountItem) => r.roleName ?? '-' },
    {
      title: t('colStores'),
      key: 'stores',
      width: 220,
      render: (_: unknown, r: MerchantAccountItem) => (r.storeNames?.length ? r.storeNames.join('、') : '-'),
    },
    {
      title: t('colStatus'),
      key: 'status',
      width: 110,
      render: (_: unknown, r: MerchantAccountItem) => (r.status === MERCHANT_ACCOUNT_STATUS.FROZEN
        ? <Tag color="red">{t('statusFrozen')}</Tag>
        : <Tag color="green">{t('statusActive')}</Tag>),
    },
    {
      title: t('common:action'),
      key: 'action',
      width: 220,
      fixed: 'right',
      render: (_: unknown, r: MerchantAccountItem) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/merchant-employee-account-form?id=${r.id}`)}>
            {t('common:edit')}
          </Button>
          <Button type="link" size="small" danger={r.status !== MERCHANT_ACCOUNT_STATUS.FROZEN} onClick={() => handleToggleStatus(r)}>
            {r.status === MERCHANT_ACCOUNT_STATUS.FROZEN ? t('unfreezeLogin') : t('freezeLogin')}
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(r)}>
            {t('common:delete')}
          </Button>
        </Space>
      ),
    },
  ], [t, page, navigate, handleToggleStatus, handleDelete])

  const columnMeta = useMemo(
    () => columns.map(col => ({ key: col.key as string, title: col.title as string })),
    [columns],
  )
  const { configComponent, applyConfig } = useColumnConfig('merchant-employee-account', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])

  return (
    <div className="content-area">
      <div className="search-section">
        {/* 搜索区按 §E.1：4 列栅格由 .search-section .ant-form-inline 提供，控件一律 100% 宽，
            操作按钮紧跟最后一个条件并用 .search-actions 与输入框对齐——不要给控件写固定宽度。 */}
        <Form form={form} layout="inline" onFinish={handleSearch}>
          <Form.Item name="name" label={t('colName')}>
            <Input allowClear placeholder={t('searchNamePlaceholder')} />
          </Form.Item>
          <Form.Item name="loginAccount" label={t('colLoginAccount')}>
            <Input allowClear placeholder={t('searchAccountPlaceholder')} />
          </Form.Item>
          <Form.Item name="storeName" label={t('colStores')}>
            <Input allowClear placeholder={t('searchStorePlaceholder')} />
          </Form.Item>
          <Form.Item name="roleName" label={t('colEmployeeRole')}>
            <Input allowClear placeholder={t('searchRolePlaceholder')} />
          </Form.Item>
          <Form.Item name="status" label={t('colStatus')}>
            <Select
              allowClear
              placeholder={t('common:all')}
              options={[
                { label: t('statusActive'), value: MERCHANT_ACCOUNT_STATUS.ENABLED },
                { label: t('statusFrozen'), value: MERCHANT_ACCOUNT_STATUS.FROZEN },
              ]}
            />
          </Form.Item>
          <div className="search-actions">
            <Button type="primary" icon={<SearchOutlined />} htmlType="submit">{t('common:search')}</Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
          </div>
        </Form>
      </div>

      <div className="action-section">
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/merchant-employee-account-form')}>
            {t('createAccount')}
          </Button>
          {configComponent}
        </Space>
      </div>

      <Table
        rowKey="id"
        loading={loading}
        columns={applyConfig(columns) as TableColumnsType<MerchantAccountItem>}
        dataSource={rows}
        scroll={{ x: 1500 }}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total,
          showSizeChanger: false,
          showTotal: count => t('common:total', { count }),
          onChange: setPage,
        }}
      />
    </div>
  )
}
