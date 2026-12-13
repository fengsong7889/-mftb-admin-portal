/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 集團權限角色 新增 / 编辑独立表单页（商家中台系统 · 已归入权限管理系统菜单）
 * 依 form-page-style 规范：页面头部 + 模块卡片（角色信息）+ .form-footer。
 * 角色落 sys_role（role_scope=2）+ sys_role_menu（限商家中台菜单）+ sys_role_system 准入，接口 /api/merchant-roles。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, Radio, Select, message } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { MerchantRoleGrant } from '@/api/merchantRole'
import {
  AUTH_OPTION_GROUPS,
  MERCHANT_AUTH_OPTIONS,
  MERCHANT_ROLE_STATUS,
  createMerchantRole,
  fetchMerchantRole,
  updateMerchantRole,
} from '@/api/merchantRole'

interface RoleFormValues {
  roleName?: string
  authMenus?: string[]
  status?: number
  description?: string
}

export default function GroupRoleFormPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<RoleFormValues>()
  const [loading, setLoading] = useState(false)
  /** 编辑时保留该菜单已有的动作集，只对本次新勾的菜单套默认动作（避免改一次名称就把细项授权刷回默认） */
  const [existingActions, setExistingActions] = useState<Map<string, string[]>>(new Map())

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      setExistingActions(new Map())
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const record = await fetchMerchantRole(Number(editId))
        if (cancelled) return
        setExistingActions(new Map(record.authMenus.map(menu => [menu.menuKey, menu.actions])))
        form.setFieldsValue({
          roleName: record.name,
          authMenus: record.authMenus.map(menu => menu.menuKey),
          status: record.status,
          description: record.description,
        })
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isEdit, editId, form, t])

  const handleBack = () => navigate('/merchant-role-list')

  const buildGrants = (menuKeys: string[]): MerchantRoleGrant[] => menuKeys.map(menuKey => ({
    menuKey,
    actions: existingActions.get(menuKey)
      ?? MERCHANT_AUTH_OPTIONS.find(option => option.value === menuKey)?.actions
      ?? ['view'],
  }))

  const handleSubmit = async () => {
    let values: RoleFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const menuKeys = values.authMenus ?? []
    const payload = {
      name: (values.roleName ?? '').trim(),
      description: values.description?.trim(),
      status: values.status ?? MERCHANT_ROLE_STATUS.ENABLED,
      grants: buildGrants(menuKeys),
    }
    setLoading(true)
    try {
      if (isEdit) {
        await updateMerchantRole(Number(editId), payload)
        message.success(t('roleUpdated'))
      } else {
        await createMerchantRole(payload)
        message.success(t('roleCreated'))
      }
      navigate('/merchant-role-list')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  const cardStyle = {
    border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
    padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
  }

  return (
    <div className="content-area">
      {/* 頁面頭部 */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
        borderRadius: 12, boxShadow: 'var(--shadow-card-soft)', overflow: 'hidden',
        border: '1px solid var(--card-outline)',
      }}>
        <div style={{
          height: 3,
          background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Button type="primary" icon={<ArrowLeftOutlined />} onClick={handleBack}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: 'var(--shadow-btn-hover)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}>{t('common:back')}</Button>
            <div style={{ width: 1, height: 20, background: 'var(--border-3)' }} />
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
              {isEdit ? t('editRoleTitle') : t('addRole')}
            </h2>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical" initialValues={{ status: MERCHANT_ROLE_STATUS.ENABLED }}>
        {/* 角色信息 */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
            <div style={{
              width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <SafetyCertificateOutlined style={{ fontSize: 14, color: 'var(--info)' }} />
            </div>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('cardRoleInfo')}</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('roleScopeNote')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="roleName"
              label={t('colRoleName')}
              rules={[
                { required: true, message: t('roleNamePlaceholder') },
                { max: 64, message: t('roleNameMax') },
              ]}
            >
              <Input placeholder={t('roleNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusPlaceholder') }]}>
              <Radio.Group options={[
                { label: t('statusEnabled'), value: MERCHANT_ROLE_STATUS.ENABLED },
                { label: t('statusDisabled'), value: MERCHANT_ROLE_STATUS.DISABLED },
              ]} />
            </Form.Item>
          </div>
          <Form.Item
            name="authMenus"
            label={t('colDefaultAuth')}
            rules={[{ required: true, message: t('defaultAuthRequired') }]}
            extra={t('defaultAuthExtra')}
          >
            <Select
              mode="multiple"
              placeholder={t('defaultAuthPlaceholder')}
              options={AUTH_OPTION_GROUPS.map(group => ({
                // 按系统分组：商家中台是“平台维护商家档案”，店铺经营是“商家自己登录用的”，
                // 混排会让运营看不出自己实授到了哪个系统
                label: t(group.labelKey),
                options: group.options.map(option => ({ value: option.value, label: t(option.labelKey) })),
              }))}
            />
          </Form.Item>
          <Form.Item name="description" label={t('colDescription')} rules={[{ max: 200, message: t('descriptionMax') }]}>
            <Input.TextArea placeholder={t('roleDescPlaceholder')} rows={3} maxLength={200} showCount />
          </Form.Item>
        </div>
      </Form>

      {/* 底部操作 */}
      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </div>
    </div>
  )
}
