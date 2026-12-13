/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品參數 新增/编辑独立表单页（禁 Modal 编辑）
 * 候选值用 Select mode=tags：源系统「候選值」是一组自由文本，逐行输入比多行文本框更不易漏项。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, Select, message } from 'antd'
import { SaveOutlined, SlidersOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { DICT_STATUS, createDeliveryParam, fetchDeliveryParams, updateDeliveryParam } from '@/api/delivery'

interface ParamFormValues {
  name: string
  options?: string[]
  sortOrder?: number
  required: number
  searchable: number
  status: number
}

export default function ProductParamFormPage() {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<ParamFormValues>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const params = await fetchDeliveryParams()
        const target = params.find(item => item.id === Number(editId))
        if (cancelled || !target) return
        form.setFieldsValue({
          name: target.name,
          options: target.options,
          sortOrder: target.sortOrder,
          required: target.required ?? 0,
          searchable: target.searchable ?? 0,
          status: target.status,
        })
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, form, t])

  const handleSubmit = async () => {
    let values: ParamFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      name: values.name.trim(),
      options: values.options ?? [],
      sortOrder: values.sortOrder ?? 0,
      required: values.required,
      searchable: values.searchable,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await updateDeliveryParam(Number(editId), payload)
        message.success(t('paramUpdated'))
      } else {
        await createDeliveryParam(payload)
        message.success(t('paramCreated'))
      }
      navigate('/delivery-product-param')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editParam') : t('addParam')} />
      <Form form={form} layout="vertical" initialValues={{ status: DICT_STATUS.ENABLED, required: 0, searchable: 0, sortOrder: 0, options: [] }}>
        <FormCard icon={<SlidersOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardParamInfo')} hint={t('paramScopeHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="name"
              label={t('colParamName')}
              rules={[{ required: true, message: t('paramNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('paramNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('colSortOrder')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} placeholder={t('sortOrderPlaceholder')} />
            </Form.Item>
            <Form.Item name="options" label={t('colOptions')} extra={t('optionsExtra')} className="form-field-wide">
              <Select mode="tags" open={false} tokenSeparators={[',']} placeholder={t('optionsPlaceholder')} />
            </Form.Item>
            <Form.Item name="required" label={t('colRequired')} extra={t('requiredExtra')}>
              <Radio.Group options={[
                { label: t('yes'), value: 1 },
                { label: t('no'), value: 0 },
              ]} />
            </Form.Item>
            <Form.Item name="searchable" label={t('colSearchable')} extra={t('searchableExtra')}>
              <Radio.Group options={[
                { label: t('yes'), value: 1 },
                { label: t('no'), value: 0 },
              ]} />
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
        <Button onClick={() => navigate('/delivery-product-param')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
