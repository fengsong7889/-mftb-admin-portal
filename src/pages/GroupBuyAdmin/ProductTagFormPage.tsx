/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購商品標籤 新增/编辑独立表单页（禁 Modal 编辑）
 * <p>颜色用文本框而非 ColorPicker：ColorPicker 的值是对象，直接提交会写进脏数据；
 * 本处按 #RGB / #RRGGBB 校验，服务端再校验一次（前端校验不是安全边界）。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, message } from 'antd'
import { SaveOutlined, TagsOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { GB_DICT_STATUS, groupbuyProductTagApi } from '@/api/groupbuyProduct'

interface TagFormValues {
  nameZh: string
  nameEn?: string
  bgColor?: string
  textColor?: string
  sortOrder?: number
  status: number
}

const COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

export default function ProductTagFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<TagFormValues>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const rows = await groupbuyProductTagApi.list()
        const target = rows.find(row => row.id === Number(editId))
        if (cancelled || !target) return
        form.setFieldsValue({
          nameZh: target.nameZh,
          nameEn: target.nameEn ?? undefined,
          bgColor: target.bgColor ?? undefined,
          textColor: target.textColor ?? undefined,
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
    let values: TagFormValues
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
      bgColor: values.bgColor?.trim(),
      textColor: values.textColor?.trim(),
      sortOrder: values.sortOrder ?? 0,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyProductTagApi.update(Number(editId), payload)
        message.success(t('tagUpdated'))
      } else {
        await groupbuyProductTagApi.create(payload)
        message.success(t('tagCreated'))
      }
      navigate('/groupbuy-product-tag')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  const colorRules = [{ pattern: COLOR_PATTERN, message: t('colorFormatHint') }]

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editTag') : t('addTag')} />
      <Form form={form} layout="vertical" initialValues={{ status: GB_DICT_STATUS.ENABLED, sortOrder: 0 }}>
        <FormCard icon={<TagsOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardTagInfo')} hint={t('tagColorHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="nameZh"
              label={t('colTagNameZh')}
              rules={[{ required: true, message: t('tagNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('tagNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="nameEn" label={t('colTagNameEn')} rules={[{ max: 64, message: t('nameMax64') }]}>
              <Input placeholder={t('tagNameEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="bgColor" label={t('colBgColor')} rules={colorRules} extra={t('colorFormatHint')}>
              <Input placeholder={t('colorPlaceholder')} />
            </Form.Item>
            <Form.Item name="textColor" label={t('colTextColor')} rules={colorRules} extra={t('colorFormatHint')}>
              <Input placeholder={t('colorPlaceholder')} />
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
        <Button onClick={() => navigate('/groupbuy-product-tag')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
