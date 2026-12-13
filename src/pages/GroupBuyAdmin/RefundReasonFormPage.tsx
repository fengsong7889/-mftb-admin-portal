/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購退款原因 新增/编辑独立表单页（禁 Modal 编辑）
 * <p>一級品類取門店分類的顶级项：源系统该列显示的就是到店业态（美食/美體綜合…），
 * 自由文本会让同一个品类出现多种写法，退款原因按品类匹配也就失效。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Select, message } from 'antd'
import { FileDoneOutlined, SaveOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { groupbuyCategoryApi, groupbuyRefundReasonApi } from '@/api/groupbuyStore'

interface ReasonFormValues {
  nameZh: string
  nameEn?: string
  category?: string
  sortOrder?: number
}

export default function RefundReasonFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<ReasonFormValues>()
  const [loading, setLoading] = useState(false)
  const [categoryOptions, setCategoryOptions] = useState<Array<{ value: string, label: string }>>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [categories, reasons] = await Promise.all([
          groupbuyCategoryApi.list(),
          isEdit ? groupbuyRefundReasonApi.list() : Promise.resolve([]),
        ])
        if (cancelled) return
        setCategoryOptions(categories.map(category => ({ value: category.nameZh, label: category.nameZh })))
        if (!isEdit) {
          form.resetFields()
          return
        }
        const target = reasons.find(row => row.id === Number(editId))
        if (!target) return
        form.setFieldsValue({
          nameZh: target.nameZh,
          nameEn: target.nameEn ?? undefined,
          category: target.category ?? undefined,
          sortOrder: target.sortOrder,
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
      nameZh: values.nameZh.trim(),
      nameEn: values.nameEn?.trim(),
      category: values.category,
      sortOrder: values.sortOrder ?? 0,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyRefundReasonApi.update(Number(editId), payload)
        message.success(t('reasonUpdated'))
      } else {
        await groupbuyRefundReasonApi.create(payload)
        message.success(t('reasonCreated'))
      }
      navigate('/groupbuy-refund-reason')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editReason') : t('addReason')} />
      <Form form={form} layout="vertical" initialValues={{ sortOrder: 0 }}>
        <FormCard icon={<FileDoneOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardReasonInfo')} hint={t('reasonCategoryHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="nameZh"
              label={t('colReasonZh')}
              rules={[{ required: true, message: t('reasonPlaceholder') }, { max: 128, message: t('reasonMax128') }]}
            >
              <Input placeholder={t('reasonPlaceholder')} />
            </Form.Item>
            <Form.Item name="nameEn" label={t('colReasonEn')} rules={[{ max: 128, message: t('reasonMax128') }]}>
              <Input placeholder={t('reasonEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="category" label={t('colCategory')} extra={t('reasonEmptyCategoryHint')}>
              <Select placeholder={t('categorySelectPlaceholder')} allowClear options={categoryOptions} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('colSortOrder')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} placeholder={t('sortOrderPlaceholder')} />
            </Form.Item>
          </div>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate('/groupbuy-refund-reason')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
