/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 退款理由 新增/编辑独立表单页（禁 Modal 编辑）
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, message } from 'antd'
import { SaveOutlined, FileDoneOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { DICT_STATUS, REFUND_LIABILITY, REFUND_TYPE, createDeliveryRefundReason, fetchDeliveryRefundReasons, updateDeliveryRefundReason } from '@/api/delivery'

interface ReasonFormValues {
  reasonZh: string
  reasonEn?: string
  liability: number
  refundType: number
  sortOrder?: number
  status: number
}

export default function RefundReasonFormPage() {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<ReasonFormValues>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const list = await fetchDeliveryRefundReasons()
        const target = list.find(item => item.id === Number(editId))
        if (cancelled || !target) return
        form.setFieldsValue({
          reasonZh: target.reasonZh,
          reasonEn: target.reasonEn,
          liability: target.liability,
          refundType: target.refundType,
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
    let values: ReasonFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      reasonZh: values.reasonZh.trim(),
      reasonEn: values.reasonEn?.trim(),
      liability: values.liability,
      refundType: values.refundType,
      sortOrder: values.sortOrder ?? 0,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await updateDeliveryRefundReason(Number(editId), payload)
        message.success(t('reasonUpdated'))
      } else {
        await createDeliveryRefundReason(payload)
        message.success(t('reasonCreated'))
      }
      navigate('/delivery-refund-reason')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editReason') : t('addReason')} />
      <Form form={form} layout="vertical" initialValues={{
        liability: REFUND_LIABILITY.MERCHANT,
        refundType: REFUND_TYPE.FULL,
        status: DICT_STATUS.ENABLED,
        sortOrder: 0,
      }}>
        <FormCard icon={<FileDoneOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardReasonInfo')} hint={t('reasonScopeHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="reasonZh"
              label={t('colReasonZh')}
              rules={[{ required: true, message: t('reasonPlaceholder') }, { max: 128, message: t('reasonMax') }]}
            >
              <Input placeholder={t('reasonPlaceholder')} />
            </Form.Item>
            <Form.Item name="reasonEn" label={t('colReasonEn')} rules={[{ max: 128, message: t('reasonMax') }]}>
              <Input placeholder={t('reasonEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="liability" label={t('colLiability')} extra={t('liabilityExtra')}>
              <Radio.Group options={[REFUND_LIABILITY.MERCHANT, REFUND_LIABILITY.PLATFORM, REFUND_LIABILITY.USER]
                .map(value => ({ value, label: t(`liability${value}`) }))} />
            </Form.Item>
            <Form.Item name="refundType" label={t('colRefundType')}>
              <Radio.Group options={[REFUND_TYPE.FULL, REFUND_TYPE.PARTIAL]
                .map(value => ({ value, label: t(`refundType${value}`) }))} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('colSortOrder')} extra={t('sortOrderExtra')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} placeholder={t('sortOrderPlaceholder')} />
            </Form.Item>
            <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusPlaceholder') }]}>
              <Radio.Group options={[
                { label: t('statusEnabled'), value: DICT_STATUS.ENABLED },
                { label: t('statusDisabled'), value: DICT_STATUS.DISABLED },
              ]} />
            </Form.Item>
          </div>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate('/delivery-refund-reason')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
