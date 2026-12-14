/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家中台 · 員工賬號 新增/编辑独立表单页（批次6 第二步 S3a）。
 * <p>依 form-page-style：页面头部 + 模块卡片 + .form-footer，禁 Modal 编辑。
 * <p>门店下拉按所选集团重拉：跨集团选门店会在服务端被 422 拒（关联门店必须属于所选集团），
 * 这里先把可选范围收窄到该集团，避免用户选到注定失败的组合。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Radio, Select, Spin, message } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, UserOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  MERCHANT_ACCOUNT_STATUS,
  createMerchantAccount,
  fetchMerchantAccount,
  updateMerchantAccount,
} from '@/api/merchantAccount'
import type { MerchantAccountPayload } from '@/api/merchantAccount'
import { fetchAllMerchantGroups } from '@/api/merchantGroup'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { fetchStoresByGroup } from '@/api/store'
import type { StoreItem } from '@/api/store'
import { fetchMerchantRoleOptions } from '@/api/merchantRole'
import type { MerchantRoleItem } from '@/api/merchantRole'

interface AccountFormValues {
  groupId?: number
  name?: string
  phone?: string
  loginAccount?: string
  password?: string
  roleId?: number
  storeIds?: number[]
  status?: number
  remark?: string
}

const cardStyle: React.CSSProperties = {
  border: '1px solid var(--border-3)',
  borderRadius: 8,
  background: 'var(--surface-2)',
  padding: '20px 24px',
  marginBottom: 16,
  boxShadow: 'var(--shadow-card-soft)',
}

export default function EmployeeAccountFormPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<AccountFormValues>()
  const [loading, setLoading] = useState(false)
  const [groups, setGroups] = useState<MerchantGroupItem[]>([])
  const [roles, setRoles] = useState<MerchantRoleItem[]>([])
  const [stores, setStores] = useState<StoreItem[]>([])
  const [storesLoading, setStoresLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [groupList, roleList] = await Promise.all([
          fetchAllMerchantGroups(),
          fetchMerchantRoleOptions(),
        ])
        if (cancelled) return
        setGroups(groupList ?? [])
        setRoles(roleList ?? [])
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [t])

  /** 换集团就清空已选门店：旧门店属于上一家集团，留着必然校验失败 */
  const loadStores = useCallback(async (groupId?: number) => {
    if (!groupId) {
      setStores([])
      return
    }
    setStoresLoading(true)
    try {
      setStores(await fetchStoresByGroup(groupId))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setStoresLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const record = await fetchMerchantAccount(Number(editId))
        if (cancelled) return
        form.setFieldsValue({
          groupId: record.groupId,
          name: record.name,
          phone: record.phone,
          loginAccount: record.loginAccount,
          roleId: record.roleId,
          storeIds: record.storeIds,
          status: record.status,
          remark: record.remark,
        })
        await loadStores(record.groupId)
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, form, t, loadStores])

  const handleBack = () => navigate('/merchant-employee-account')

  const handleSubmit = async () => {
    let values: AccountFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload: MerchantAccountPayload = {
      groupId: Number(values.groupId),
      name: (values.name ?? '').trim(),
      phone: values.phone?.trim(),
      loginAccount: (values.loginAccount ?? '').trim(),
      roleId: Number(values.roleId),
      storeIds: values.storeIds ?? [],
      status: values.status ?? MERCHANT_ACCOUNT_STATUS.ENABLED,
      remark: values.remark?.trim(),
    }
    // 编辑时留空表示不改口令：不要把空串当成"清空口令"发给后端
    if (values.password) {
      payload.password = values.password
    }
    setLoading(true)
    try {
      if (isEdit) {
        await updateMerchantAccount(Number(editId), payload)
        message.success(t('accountUpdated'))
      } else {
        await createMerchantAccount(payload)
        message.success(t('accountCreated'))
      }
      navigate('/merchant-employee-account')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <div style={{
        position: 'relative', marginBottom: 16, borderRadius: 12, padding: '14px 24px',
        background: 'var(--surface-2)', border: '1px solid var(--card-outline)',
        boxShadow: 'var(--shadow-card-soft)', display: 'flex', alignItems: 'center', gap: 16,
      }}
      >
        <div style={{
          position: 'absolute', top: 0, left: 0, height: 3, width: '100%',
          borderRadius: '12px 12px 0 0',
          background: 'linear-gradient(90deg, var(--brand) 0%, var(--brand-soft) 50%, var(--brand) 100%)',
          backgroundSize: '200% 100%', animation: 'header-gradient-flow 3s ease infinite',
        }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Button onClick={handleBack} icon={<ArrowLeftOutlined />} style={{
            backgroundColor: 'var(--brand)', borderColor: 'var(--brand)', color: 'var(--on-brand)',
            borderRadius: 8, height: 36, padding: '0 16px', display: 'flex', alignItems: 'center', gap: 6,
            boxShadow: 'var(--shadow-btn-hover)', transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
          }}>{t('common:back')}</Button>
          <div style={{ width: 1, height: 20, background: 'var(--border-3)' }} />
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
            {isEdit ? t('editAccountTitle') : t('createAccount')}
          </h2>
        </div>
      </div>

      <Form form={form} layout="vertical" initialValues={{ status: MERCHANT_ACCOUNT_STATUS.ENABLED }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
            <div style={{
              width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
            >
              <UserOutlined style={{ fontSize: 14, color: 'var(--info)' }} />
            </div>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('cardAccountInfo')}</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('accountRoleNote')}</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item name="groupId" label={t('colGroupName')} rules={[{ required: true, message: t('selectGroup') }]}>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder={t('selectGroup')}
                onChange={value => {
                  form.setFieldValue('storeIds', [])
                  void loadStores(value)
                }}
                options={groups.map(group => ({ value: group.id, label: group.groupName }))}
              />
            </Form.Item>
            <Form.Item name="roleId" label={t('colEmployeeRole')} rules={[{ required: true, message: t('selectRole') }]}>
              <Select
                placeholder={t('selectRole')}
                options={roles.map(role => ({ value: role.id, label: role.name }))}
              />
            </Form.Item>
            <Form.Item name="name" label={t('colName')} rules={[{ required: true, message: t('nameRequired') }, { max: 64 }]}>
              <Input placeholder={t('namePlaceholder')} maxLength={64} />
            </Form.Item>
            <Form.Item name="phone" label={t('colPhone')} rules={[{ max: 32 }]}>
              <Input placeholder={t('phonePlaceholder')} maxLength={32} />
            </Form.Item>
            <Form.Item
              name="loginAccount"
              label={t('colLoginAccount')}
              rules={[{ required: true, message: t('loginAccountRequired') }, { max: 64 }]}
            >
              <Input placeholder={t('loginAccountPlaceholder')} maxLength={64} />
            </Form.Item>
            <Form.Item
              name="password"
              label={isEdit ? t('labelNewPassword') : t('labelPassword')}
              extra={isEdit ? t('passwordEditHint') : t('passwordHint')}
              rules={[
                { required: !isEdit, message: t('passwordRequired') },
                { min: 8, message: t('passwordMin') },
              ]}
            >
              <Input.Password placeholder={t('passwordPlaceholder')} autoComplete="new-password" />
            </Form.Item>
          </div>

          <Form.Item name="storeIds" label={t('colStores')} extra={t('storeScopeHint')}>
            <Select
              mode="multiple"
              allowClear
              loading={storesLoading}
              placeholder={t('selectStores')}
              notFoundContent={storesLoading ? <Spin size="small" /> : t('noStoreInGroup')}
              options={stores.map(store => ({ value: store.id, label: store.storeName }))}
            />
          </Form.Item>

          <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusRequired') }]}>
            <Radio.Group options={[
              { label: t('statusActive'), value: MERCHANT_ACCOUNT_STATUS.ENABLED },
              { label: t('statusFrozen'), value: MERCHANT_ACCOUNT_STATUS.FROZEN },
            ]}
            />
          </Form.Item>

          <Form.Item name="remark" label={t('colRemark')} rules={[{ max: 200 }]}>
            <Input.TextArea rows={3} maxLength={200} showCount placeholder={t('remarkPlaceholder')} />
          </Form.Item>
        </div>
      </Form>

      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>
          {t('common:save')}
        </Button>
      </div>
    </div>
  )
}
