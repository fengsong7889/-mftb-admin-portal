/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家数据授权（商家权限配置 · 权限管理系统菜单）
 * <p>界面与平台侧「数据授权」保持同一套结构（授权对象 → 授权范围 → 表格 + 弹窗），
 * 差别只在范围：商家员工账号在「商家中台 > 员工账号管理」创建时已绑定集团，
 * 因此这里**只能授权该集团下的门店**，不给跨集团选门店的入口。
 * <p>授权链路：商家角色 → 集团 → 门店；账号继承角色，最终可见范围由后端强制取
 * 「账号关联门店 ∩ 角色被授门店」，前端传参不参与判定。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Modal, Select, Space, Spin, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import {
  fetchMerchantDataAuth,
  fetchMerchantDataAuthGroups,
  fetchMerchantDataAuthList,
  fetchMerchantDataAuthStoreOptions,
  saveMerchantDataAuth,
} from '@/api/merchantDataAuth'
import type {
  MerchantDataAuthGroupOption,
  MerchantDataAuthItem,
  MerchantDataAuthStoreOption,
} from '@/api/merchantDataAuth'
import { useAuth } from '@/contexts/AuthContext'
import { useColumnConfig } from '@/hooks/useColumnConfig'
// 与平台侧数据授权共用同一份弹窗样式类（data-auth-*），保证两处观感一致
import '../Permission/DataPermission/index.css'

export default function MerchantDataAuth() {
  const { t } = useTranslation('merchantGroup')
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('merchant-data-auth:edit')

  const [rows, setRows] = useState<MerchantDataAuthItem[]>([])
  const [groups, setGroups] = useState<MerchantDataAuthGroupOption[]>([])
  const [loading, setLoading] = useState(false)

  // 新增/配置弹窗
  const [modalVisible, setModalVisible] = useState(false)
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null)
  const [targetRoleId, setTargetRoleId] = useState<number | undefined>()
  const [groupCode, setGroupCode] = useState<string | undefined>()
  const [storeCodes, setStoreCodes] = useState<string[]>([])
  const [storeOptions, setStoreOptions] = useState<MerchantDataAuthStoreOption[]>([])
  const [loadingStores, setLoadingStores] = useState(false)
  const [loadingAuth, setLoadingAuth] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  /** 该角色当前被授权了多个集团（平台数据授权入口也可能写过），保存只保留所选一个 */
  const [multiGroupWarning, setMultiGroupWarning] = useState(false)

  // 详情弹窗
  const [detailRoleId, setDetailRoleId] = useState<number | null>(null)

  /** 列表一次取回（后端批量组装，避免按角色 N+1） */
  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [list, groupList] = await Promise.all([
        fetchMerchantDataAuthList(),
        fetchMerchantDataAuthGroups(),
      ])
      setRows(list ?? [])
      setGroups(groupList ?? [])
    } catch {
      // 错误提示由请求层统一处理
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  /** 载入某角色当前授权并回填弹窗（新增模式下选完角色也会走这里） */
  const loadRoleAuth = useCallback(async (roleId: number) => {
    setLoadingAuth(true)
    try {
      const auth = await fetchMerchantDataAuth(roleId)
      setGroupCode(auth.groupCodes[0])
      setStoreCodes(auth.storeCodes)
      setMultiGroupWarning(auth.groupCodes.length > 1)
    } catch {
      // 错误提示由请求层统一处理
    } finally {
      setLoadingAuth(false)
    }
  }, [])

  /** 门店选项只来自所选集团：换集团即重拉，并剔除已不属于该集团的门店 */
  useEffect(() => {
    if (!modalVisible || !groupCode) {
      setStoreOptions([])
      return
    }
    let cancelled = false
    setLoadingStores(true)
    fetchMerchantDataAuthStoreOptions(groupCode)
      .then(list => {
        if (cancelled) return
        const options = list ?? []
        setStoreOptions(options)
        const allowed = new Set(options.map(option => option.storeCode))
        setStoreCodes(prev => prev.filter(code => allowed.has(code)))
      })
      .catch(() => { if (!cancelled) setStoreOptions([]) })
      .finally(() => { if (!cancelled) setLoadingStores(false) })
    return () => { cancelled = true }
  }, [modalVisible, groupCode])

  const handleCreate = () => {
    setEditingRoleId(null)
    setTargetRoleId(undefined)
    setGroupCode(undefined)
    setStoreCodes([])
    setMultiGroupWarning(false)
    setModalVisible(true)
  }

  const handleConfigure = (record: MerchantDataAuthItem) => {
    setEditingRoleId(record.roleId)
    setTargetRoleId(record.roleId)
    setGroupCode(undefined)
    setStoreCodes([])
    setMultiGroupWarning(false)
    setModalVisible(true)
    void loadRoleAuth(record.roleId)
  }

  const handleSave = async () => {
    if (targetRoleId == null) {
      message.warning(t('merchantGroup:merchantDataAuth.selectRole'))
      return
    }
    if (!groupCode) {
      message.warning(t('merchantGroup:merchantDataAuth.selectGroup'))
      return
    }
    setSubmitting(true)
    try {
      await saveMerchantDataAuth(targetRoleId, { groupCode, storeCodes })
      message.success(t('merchantGroup:merchantDataAuth.saved'))
      setModalVisible(false)
      await loadAll()
    } catch {
      // 错误提示由请求层统一处理
    } finally {
      setSubmitting(false)
    }
  }

  const detailRow = detailRoleId != null ? rows.find(row => row.roleId === detailRoleId) : undefined

  const columns: TableColumnsType<MerchantDataAuthItem> = [
    {
      title: t('colRoleName'),
      dataIndex: 'roleName',
      key: 'roleName',
      width: 180,
      render: (v: string) => v || '-',
    },
    {
      title: t('colDescription'),
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      render: (v: string) => v || '-',
    },
    {
      title: t('merchantGroup:merchantDataAuth.colUserCount'),
      dataIndex: 'userCount',
      key: 'userCount',
      width: 110,
      render: (v: number) => v ?? 0,
    },
    {
      title: t('merchantGroup:merchantDataAuth.colGroup'),
      key: 'group',
      width: 220,
      render: (_: unknown, record) => {
        if (!record.groupCodes?.length) return <span style={{ color: 'var(--text-4)' }}>-</span>
        return (
          <Space wrap size={[4, 4]}>
            {record.groupCodes.map((code, index) => (
              <Tag key={code} color="blue">{record.groupNames[index] || code}（{code}）</Tag>
            ))}
          </Space>
        )
      },
    },
    {
      title: t('merchantGroup:merchantDataAuth.colStores'),
      key: 'stores',
      width: 300,
      render: (_: unknown, record) => {
        if (!record.groupCodes?.length) return <span style={{ color: 'var(--text-4)' }}>-</span>
        if (!record.storeCodes?.length) {
          return <Tag color="default">{t('merchantGroup:merchantDataAuth.allStoresInGroup')}</Tag>
        }
        return (
          <Space wrap size={[4, 4]}>
            <Tag color="geekblue">{record.storeCodes.length}</Tag>
            {record.storeNames.slice(0, 3).map(name => (
              <Tag key={name} color="geekblue">{name}</Tag>
            ))}
            {record.storeCodes.length > 3 ? <Tag color="default">+{record.storeCodes.length - 3}</Tag> : null}
          </Space>
        )
      },
    },
    {
      title: t('colUpdatedBy'),
      dataIndex: 'updatedBy',
      key: 'updatedBy',
      width: 120,
      render: (v: string) => v || '-',
    },
    {
      title: t('colUpdatedAt'),
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 180,
      render: (v: string) => (v ? <span style={{ whiteSpace: 'nowrap' }}>{v}</span> : '-'),
    },
    {
      title: t('common:action'),
      key: 'action',
      width: 150,
      render: (_: unknown, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => setDetailRoleId(record.roleId)}>
            {t('common:detail')}
          </Button>
          {canEdit && (
            <Button type="link" size="small" onClick={() => handleConfigure(record)}>
              {t('merchantGroup:merchantDataAuth.configure')}
            </Button>
          )}
        </Space>
      ),
    },
  ]

  const columnMeta = useMemo(
    () => columns.map(col => ({ key: col.key as string, title: col.title as string })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, canEdit],
  )
  const { configComponent, applyConfig } = useColumnConfig('merchant-data-auth', columnMeta, [
    { key: 'action', visible: true, locked: 'tail' as const },
  ])

  return (
    <div className="content-area">
      <div className="action-section">
        <div className="action-section-right">
          {canEdit && (
            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
              {t('common:add')}
            </Button>
          )}
          {configComponent}
        </div>
      </div>

      <Table
        columns={applyConfig(columns)}
        dataSource={rows}
        rowKey="roleId"
        loading={loading}
        pagination={{
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total) => t('common:total', { count: total }),
        }}
        locale={{ emptyText: t('merchantGroup:merchantDataAuth.emptyRoles') }}
      />

      {/* 新增/配置授权弹窗 — 角色 → 集团 → 门店 */}
      <Modal
        title={editingRoleId != null
          ? t('merchantGroup:merchantDataAuth.editTitle')
          : t('merchantGroup:merchantDataAuth.addTitle')}
        open={modalVisible}
        onOk={handleSave}
        onCancel={() => setModalVisible(false)}
        okText={t('common:save')}
        cancelText={t('common:cancel')}
        confirmLoading={submitting}
        width={680}
        destroyOnClose
      >
        <Spin spinning={loadingAuth}>
          {/* 授权对象（配置模式锁定） */}
          <div className="data-auth-target-bar">
            <span className="data-auth-label">{t('merchantGroup:merchantDataAuth.targetRole')}</span>
            <Select
              className="data-auth-target-select"
              placeholder={t('merchantGroup:merchantDataAuth.selectRole')}
              showSearch
              optionFilterProp="label"
              disabled={editingRoleId != null}
              value={targetRoleId}
              onChange={(value) => {
                setTargetRoleId(value)
                setGroupCode(undefined)
                setStoreCodes([])
                setMultiGroupWarning(false)
                void loadRoleAuth(value)
              }}
              options={rows.map(row => ({ value: row.roleId, label: row.roleName ?? String(row.roleId) }))}
            />
            <Tag color="blue">{t('merchantGroup:merchantDataAuth.roleTip')}</Tag>
          </div>

          {multiGroupWarning ? (
            <div className="data-auth-tip" style={{ color: 'var(--warning)' }}>
              {t('merchantGroup:merchantDataAuth.multiGroupDesc')}
            </div>
          ) : null}

          {/* 授权集团 — 单选：商家账号已绑定集团，角色只在该集团范围内授权门店 */}
          <div className="data-auth-field">
            <span className="data-auth-label">{t('merchantGroup:merchantDataAuth.groupLabel')}</span>
            <Select
              className="data-auth-group-select"
              placeholder={t('merchantGroup:merchantDataAuth.selectGroup')}
              showSearch
              optionFilterProp="label"
              value={groupCode}
              onChange={(value) => setGroupCode(value)}
              options={groups.map(group => ({
                value: group.groupCode,
                label: `${group.groupName}（${group.groupCode}）`,
              }))}
            />
          </div>

          {/* 授权门店 — 只能来自所选集团 */}
          <div className="data-auth-field">
            <span className="data-auth-label">{t('merchantGroup:merchantDataAuth.storeLabel')}</span>
            <Select
              mode="multiple"
              className="data-auth-group-select"
              placeholder={groupCode
                ? t('merchantGroup:merchantDataAuth.storePlaceholder')
                : t('merchantGroup:merchantDataAuth.pickGroupFirst')}
              disabled={!groupCode}
              loading={loadingStores}
              showSearch
              optionFilterProp="label"
              value={storeCodes}
              onChange={(values) => setStoreCodes(values)}
              options={storeOptions.map(option => ({ value: option.storeCode, label: option.storeName }))}
              maxTagCount="responsive"
            />
          </div>
          <div className="data-auth-tip">
            {t('merchantGroup:merchantDataAuth.scopeTip', { count: storeCodes.length })}
          </div>
        </Spin>
      </Modal>

      {/* 授权详情弹窗 */}
      <Modal
        title={t('merchantGroup:merchantDataAuth.detailTitle', { name: detailRow?.roleName ?? '' })}
        open={detailRoleId != null}
        onCancel={() => setDetailRoleId(null)}
        footer={null}
        width={640}
      >
        <div className="data-auth-field">
          <span className="data-auth-label">{t('merchantGroup:merchantDataAuth.colGroup')}</span>
          {detailRow?.groupCodes?.length
            ? detailRow.groupCodes.map((code, index) => (
              <Tag key={code} color="blue">{detailRow.groupNames[index] || code}（{code}）</Tag>
            ))
            : <span style={{ color: 'var(--text-4)' }}>-</span>}
        </div>
        <div className="data-auth-field">
          <span className="data-auth-label">{t('merchantGroup:merchantDataAuth.colStores')}</span>
          <Tag color="geekblue">{detailRow?.storeCodes?.length ?? 0}</Tag>
        </div>
        <div className="data-auth-group-list">
          {detailRow?.storeNames?.length
            ? detailRow.storeNames.map(name => (
              <Tag key={name} color="geekblue" className="data-auth-group-tag">{name}</Tag>
            ))
            : <span style={{ color: 'var(--text-4)' }}>
              {detailRow?.groupCodes?.length
                ? t('merchantGroup:merchantDataAuth.allStoresInGroup')
                : t('merchantGroup:merchantDataAuth.noAuth')}
            </span>}
        </div>
        <div className="data-auth-field" style={{ marginTop: 16 }}>
          <span className="data-auth-label">{t('colUpdatedBy')}</span>
          <span>{detailRow?.updatedBy || '-'}</span>
        </div>
        <div className="data-auth-field">
          <span className="data-auth-label">{t('colUpdatedAt')}</span>
          <span>{detailRow?.updatedAt || '-'}</span>
        </div>
      </Modal>
    </div>
  )
}
