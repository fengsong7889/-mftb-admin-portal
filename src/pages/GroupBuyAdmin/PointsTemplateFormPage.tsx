/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 積分抵扣模板 新增/编辑独立表单页（禁 Modal 编辑）
 * <p>比例与上限是模板的两个真值：商品只挂模板ID，改这里会同步刷新已挂商品的展示快照，
 * 因此表单不提供「只改某个商品的比例」的入口，否则又变成两处各说各话。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, message } from 'antd'
import { PayCircleOutlined, SaveOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { GB_DICT_STATUS, groupbuyPointsTemplateApi } from '@/api/groupbuyProduct'

interface TemplateFormValues {
  templateName: string
  deductRatio?: number
  subsidyCap?: number
  status: number
}

export default function PointsTemplateFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<TemplateFormValues>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const rows = await groupbuyPointsTemplateApi.list()
        const target = rows.find(row => row.id === Number(editId))
        if (cancelled || !target) return
        form.setFieldsValue({
          templateName: target.templateName,
          deductRatio: Number(target.deductRatio),
          subsidyCap: Number(target.subsidyCap),
          status: target.status,
        })
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, form, t])

  const handleSubmit = async () => {
    let values: TemplateFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      templateName: values.templateName.trim(),
      deductRatio: values.deductRatio as number,
      subsidyCap: values.subsidyCap as number,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyPointsTemplateApi.update(Number(editId), payload)
        message.success(t('templateUpdated'))
      } else {
        await groupbuyPointsTemplateApi.create(payload)
        message.success(t('templateCreated'))
      }
      navigate('/groupbuy-points-template')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editTemplate') : t('addTemplate')} />
      <Form form={form} layout="vertical" initialValues={{ status: GB_DICT_STATUS.ENABLED, deductRatio: 30, subsidyCap: 50 }}>
        <FormCard icon={<PayCircleOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardTemplateInfo')} hint={t('templateUniqueHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="templateName"
              label={t('colTemplateName')}
              rules={[{ required: true, message: t('templateNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('templateNamePlaceholder')} />
            </Form.Item>
            <Form.Item
              name="deductRatio"
              label={t('colDeductRatio')}
              tooltip={t('deductRatioTooltip')}
              rules={[{ required: true, message: t('deductRatioPlaceholder') }]}
            >
              <InputNumber min={0} max={100} precision={2} style={{ width: '100%' }} addonAfter="%" placeholder={t('deductRatioPlaceholder')} />
            </Form.Item>
            <Form.Item
              name="subsidyCap"
              label={t('colSubsidyCap')}
              tooltip={t('subsidyCapTooltip')}
              rules={[{ required: true, message: t('subsidyCapPlaceholder') }]}
            >
              <InputNumber min={0} precision={2} style={{ width: '100%' }} addonAfter={t('currencyMop')} placeholder={t('subsidyCapPlaceholder')} />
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
        <Button onClick={() => navigate('/groupbuy-points-template')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
