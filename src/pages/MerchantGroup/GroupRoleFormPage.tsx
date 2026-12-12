/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 集團權限角色 新增 / 编辑独立表单页（商家中台系统 · 商戶集團管理）
 * 依 form-page-style 规范：页面头部 + 模块卡片（角色信息）+ .form-footer。
 * 第一阶段使用 Mock 数据，保存不落库。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, Select, Radio, message } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { RoleMockItem } from './mockData'
import { MOCK_ROLES } from './mockData'
import { useTranslation } from 'react-i18next'

/** 默認授權可選範圍（集團側可授權的菜單） */
const DEFAULT_AUTH_OPTIONS = [
  { labelKey: 'authGroupList', value: '集團列表' },
  { labelKey: 'authStoreInfo', value: '門店基礎信息管理' },
  { labelKey: 'authContract', value: '合同管理' },
  { labelKey: 'authBrand', value: '集團門店品牌庫管理' },
  { labelKey: 'settleTitle', value: '商家入駐' },
  { labelKey: 'unsettledTitle', value: '未入駐商家' },
  { labelKey: 'authFeedback', value: '商家意見' },
]

interface RoleFormValues {
  roleName?: string
  defaultAuth?: string[]
  status?: RoleMockItem['status']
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

  useEffect(() => {
    const record = (window.history.state?.usr?.record ?? null) as RoleMockItem | null
    const target = record ?? (editId ? MOCK_ROLES.find(item => item.id === Number(editId)) ?? null : null)
    if (isEdit && target) {
      form.setFieldsValue({
        roleName: target.roleName,
        defaultAuth: target.defaultAuth.split(' / ').map(s => s.trim()).filter(Boolean),
        status: target.status,
        description: target.description,
      })
    } else {
      form.resetFields()
    }
  }, [isEdit, editId, form])

  const handleBack = () => navigate('/merchant-role-list')

  const handleSubmit = async () => {
    try {
      await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    setLoading(true)
    try {
      message.success(isEdit ? t('editSuccessMock') : t('addSuccessMock'))
      navigate('/merchant-role-list')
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

      <Form form={form} layout="vertical" initialValues={{ status: 'enabled' }}>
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
                { label: t('statusEnabled'), value: 'enabled' },
                { label: t('statusDisabled'), value: 'disabled' },
              ]} />
            </Form.Item>
          </div>
          <Form.Item
            name="defaultAuth"
            label={t('colDefaultAuth')}
            rules={[{ required: true, message: t('defaultAuthRequired') }]}
            extra={t('defaultAuthExtra')}
          >
            <Select mode="multiple" placeholder={t('defaultAuthPlaceholder')} options={DEFAULT_AUTH_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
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
