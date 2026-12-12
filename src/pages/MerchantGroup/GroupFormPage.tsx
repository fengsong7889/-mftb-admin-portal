/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 集团新增 / 编辑独立表单页（商家中台系统 · 商戶集團管理）
 * 依 form-page-style 规范：页面头部 + 模块卡片 + .form-footer。
 * 來源渠道已随 374 迁移入库（biz_merchant_group.source_channel），随集团接口一并提交。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, Select, message } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, ShopOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { createMerchantGroup, updateMerchantGroup } from '@/api/merchantGroup'
import { useTranslation } from 'react-i18next'

/** 来源渠道选项（与后端白名单 platform/bd/invite 一致；文案按 labelKey 在使用处翻译） */
const SOURCE_CHANNEL_OPTIONS = [
  { labelKey: 'sourceChannelPlatform', value: 'platform' },
  { labelKey: 'sourceChannelBd', value: 'bd' },
  { labelKey: 'sourceChannelInvite', value: 'invite' },
]

interface GroupFormValues {
  groupName: string
  loginAccount?: string
  sourceChannel?: string
}

export default function GroupFormPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<GroupFormValues>()
  const [loading, setLoading] = useState(false)

  // 编辑模式：从列表页跳转时通过 navigate state 带入记录（第一阶段不新增查询接口）
  useEffect(() => {
    const record = (window.history.state?.usr?.record ?? null) as MerchantGroupItem | null
    if (isEdit && record) {
      form.setFieldsValue({
        groupName: record.groupName,
        loginAccount: record.loginAccount,
        sourceChannel: record.sourceChannel ?? undefined,
      })
    }
  }, [isEdit, form])

  const handleBack = () => navigate('/merchant-group-list')

  const handleSubmit = async () => {
    const values = await form.validateFields()
    setLoading(true)
    try {
      const payload = {
        groupName: values.groupName,
        loginAccount: values.loginAccount,
        sourceChannel: values.sourceChannel ?? null,
      }
      if (isEdit && editId) {
        await updateMerchantGroup(Number(editId), payload)
        message.success(t('editSuccess'))
      } else {
        await createMerchantGroup(payload)
        message.success(t('addSuccess'))
      }
      navigate('/merchant-group-list')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('common:operationFailed')
      message.error(msg)
    } finally {
      setLoading(false)
    }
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
              {isEdit ? t('editGroupTitle') : t('addGroupTitle')}
            </h2>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical">
        {/* 基礎信息 */}
        <div style={{
          border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
          padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
            <div style={{
              width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <ShopOutlined style={{ fontSize: 14, color: 'var(--info)' }} />
            </div>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('cardBasicInfo')}</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('groupIdAutoGenMsg')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item
              name="groupName"
              label={t('colGroupName')}
              rules={[
                { required: true, message: t('groupNamePlaceholder') },
                { max: 64, message: t('groupNameMaxMsg') },
              ]}
            >
              <Input placeholder={t('groupNamePlaceholder')} />
            </Form.Item>
            <Form.Item
              name="loginAccount"
              label={t('colLoginAccount')}
              rules={[{ max: 64, message: t('loginAccountMaxMsg') }]}
            >
              <Input placeholder={t('loginAccountPlaceholder')} />
            </Form.Item>
            <Form.Item name="sourceChannel" label={t('sourceChannel')} tooltip={t('sourceChannelTooltip')}>
              <Select placeholder={t('sourceChannelPlaceholder')} allowClear options={SOURCE_CHANNEL_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
            </Form.Item>
          </div>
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
