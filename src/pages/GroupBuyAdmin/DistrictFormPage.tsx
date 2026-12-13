/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 自定義商圈 新增/编辑独立表单页（禁 Modal 编辑）
 * <p>樓層由本表单维护（源系统是「樓層」弹窗），格式在服务端二次校验：只允许字母数字组合，
 * 逗号分隔；前端的 pattern 只为即时反馈，不能当安全边界。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, message } from 'antd'
import { EnvironmentOutlined, SaveOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { GB_DICT_STATUS, groupbuyDistrictApi } from '@/api/groupbuyStore'

interface DistrictFormValues {
  city: string
  nameZh: string
  nameEn?: string
  floors?: string
  sortOrder?: number
  status: number
}

export default function DistrictFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<DistrictFormValues>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isEdit) {
      form.resetFields()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const rows = await groupbuyDistrictApi.list()
        const target = rows.find(row => row.id === Number(editId))
        if (cancelled || !target) return
        form.setFieldsValue({
          city: target.city,
          nameZh: target.nameZh,
          nameEn: target.nameEn ?? undefined,
          floors: target.floors ?? undefined,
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
    let values: DistrictFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      city: values.city.trim(),
      nameZh: values.nameZh.trim(),
      nameEn: values.nameEn?.trim(),
      floors: values.floors?.trim(),
      sortOrder: values.sortOrder ?? 0,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyDistrictApi.update(Number(editId), payload)
        message.success(t('districtUpdated'))
      } else {
        await groupbuyDistrictApi.create(payload)
        message.success(t('districtCreated'))
      }
      navigate('/groupbuy-store-district')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editDistrict') : t('addDistrict')} />
      <Form form={form} layout="vertical" initialValues={{ status: GB_DICT_STATUS.ENABLED, sortOrder: 0 }}>
        <FormCard icon={<EnvironmentOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardDistrictInfo')} hint={t('districtCityHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item
              name="city"
              label={t('colCity')}
              rules={[{ required: true, message: t('cityPlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('cityPlaceholder')} />
            </Form.Item>
            <Form.Item
              name="nameZh"
              label={t('colNameZh')}
              rules={[{ required: true, message: t('districtNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('districtNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="nameEn" label={t('colNameEn')} rules={[{ max: 64, message: t('nameMax64') }]}>
              <Input placeholder={t('districtNameEnPlaceholder')} />
            </Form.Item>
            <Form.Item
              name="floors"
              label={t('colFloors')}
              rules={[{ pattern: /^[A-Za-z0-9-]+([,，][A-Za-z0-9-]+)*$/, message: t('floorsFormatHint') }]}
              extra={t('floorsFormatHint')}
            >
              <Input placeholder={t('floorsPlaceholder')} />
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
        <Button onClick={() => navigate('/groupbuy-store-district')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
