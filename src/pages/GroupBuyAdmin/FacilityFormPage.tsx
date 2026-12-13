/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 門店服務設施 新增/编辑独立表单页（禁 Modal 编辑）
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, message } from 'antd'
import { SaveOutlined, ToolOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { GB_DICT_STATUS, groupbuyFacilityApi } from '@/api/groupbuyStore'

interface FacilityFormValues {
  nameZh: string
  nameEn?: string
  icon?: string
  sortOrder?: number
  status: number
}

export default function FacilityFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<FacilityFormValues>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const rows = await groupbuyFacilityApi.list()
        const target = rows.find(row => row.id === Number(editId))
        if (cancelled || !target) return
        form.setFieldsValue({
          nameZh: target.nameZh,
          nameEn: target.nameEn ?? undefined,
          icon: target.icon ?? undefined,
          sortOrder: target.sortOrder,
          status: target.status,
        })
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, form, t])

  const handleSubmit = async () => {
    let values: FacilityFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      nameZh: values.nameZh.trim(),
      nameEn: values.nameEn?.trim(),
      icon: values.icon?.trim(),
      sortOrder: values.sortOrder ?? 0,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyFacilityApi.update(Number(editId), payload)
        message.success(t('facilityUpdated'))
      } else {
        await groupbuyFacilityApi.create(payload)
        message.success(t('facilityCreated'))
      }
      navigate('/groupbuy-store-facility')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editFacility') : t('addFacility')} />
      <Form form={form} layout="vertical" initialValues={{ status: GB_DICT_STATUS.ENABLED, sortOrder: 0 }}>
        <FormCard icon={<ToolOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardFacilityInfo')} hint={t('facilityIconHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="nameZh"
              label={t('colNameZh')}
              rules={[{ required: true, message: t('facilityNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('facilityNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="nameEn" label={t('colNameEn')} rules={[{ max: 64, message: t('nameMax64') }]}>
              <Input placeholder={t('facilityNameEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="icon" label={t('colIcon')} extra={t('facilityIconNameHint')}>
              <Input placeholder={t('iconPlaceholder')} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('colSortOrder')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} placeholder={t('sortOrderPlaceholder')} />
            </Form.Item>
            <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusPlaceholder') }]}>
              <Radio.Group options={[
                { label: t('statusEnabled'), value: GB_DICT_STATUS.ENABLED },
                { label: t('statusDisabled'), value: GB_DICT_STATUS.DISABLED },
              ]} />
            </Form.Item>
          </div>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate('/groupbuy-store-facility')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
