/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 品牌新增 / 编辑独立表单页（商家中台系统 · 商戶集團管理）
 * 依 form-page-style 规范：页面头部 + 模块卡片 + .form-footer；已接入后端 /api/brands。
 * 品牌码值创建后不可修改（门店按码值关联，改码会断开关联，后端直接拒绝）。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, Select, message } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, ShopOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { BrandItem } from '@/api/brand'
import { BRAND_STATUS, createBrand, updateBrand } from '@/api/brand'
import { useTranslation } from 'react-i18next'

interface BrandFormValues {
  brandCode: string
  brandName: string
  brandNameEn?: string
  status?: number
}

export default function BrandFormPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<BrandFormValues>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const record = (window.history.state?.usr?.record ?? null) as BrandItem | null
    if (isEdit && record) {
      form.setFieldsValue({
        brandCode: record.brandCode,
        brandName: record.brandName,
        brandNameEn: record.brandNameEn ?? undefined,
        status: record.status,
      })
    } else {
      form.resetFields()
    }
  }, [isEdit, form])

  const handleBack = () => navigate('/brand-list')

  const handleSubmit = async () => {
    const values = await form.validateFields()
    setLoading(true)
    try {
      const payload = {
        brandCode: values.brandCode.trim(),
        brandName: values.brandName.trim(),
        brandNameEn: values.brandNameEn?.trim() || null,
        status: values.status ?? BRAND_STATUS.ENABLED,
      }
      if (isEdit && editId) {
        await updateBrand(Number(editId), payload)
        message.success(t('editSuccess'))
      } else {
        await createBrand(payload)
        message.success(t('addSuccess'))
      }
      navigate('/brand-list')
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(err instanceof Error ? err.message : t('common:operationFailed'))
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
              {isEdit ? t('editBrandTitle') : t('addBrandTitle')}
            </h2>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical" initialValues={{ status: BRAND_STATUS.ENABLED }}>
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
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('brandSharedNote')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item
              name="brandCode"
              label={t('colBrandCode')}
              tooltip={t('brandCodeTooltip')}
              rules={[
                { required: true, message: t('brandCodeRequired') },
                { max: 32, message: t('brandCodeMax') },
                { pattern: /^[A-Za-z0-9_-]+$/, message: t('brandCodePatternMsg') },
              ]}
            >
              <Input placeholder={t('brandCodePlaceholder')} disabled={isEdit} />
            </Form.Item>
            <Form.Item
              name="brandName"
              label={t('colBrandName')}
              rules={[{ required: true, message: t('brandNameRequired') }, { max: 64, message: t('brandNameMax') }]}
            >
              <Input placeholder={t('brandNameRequired')} />
            </Form.Item>
            <Form.Item name="brandNameEn" label={t('colNameEn')} rules={[{ max: 64, message: t('nameEnMax') }]}>
              <Input placeholder={t('nameEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="status" label={t('colStatus')}>
              <Select options={[
                { label: t('statusEnabled'), value: BRAND_STATUS.ENABLED },
                { label: t('statusDisabled'), value: BRAND_STATUS.DISABLED },
              ]} />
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
