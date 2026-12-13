/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 分类新增/编辑独立表单页（商品平台分類 / 門店營業品類 共用）
 * 层级不可手填：由所选上级分类推导，最多三级（与后端 createCategory 同口径）。
 */
import { useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, TreeSelect, message } from 'antd'
import { SaveOutlined, PartitionOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import type { DeliveryCategoryItem } from '@/api/delivery'
import { CATEGORY_SCOPE, DELIVERY_CHANNEL, DICT_STATUS, productCategoryApi, storeCategoryApi } from '@/api/delivery'

interface CategoryFormProps {
  /** 分类域默认值（实际以 query 里的 scope 为准，列表页两个菜单各自传 1/2） */
  defaultScope: number
  listPath: string
}

interface CategoryFormValues {
  parentId?: number
  name: string
  nameEn?: string
  icon?: string
  sortOrder?: number
  status: number
}

export default function CategoryFormPage({ defaultScope, listPath }: CategoryFormProps) {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const scope = Number(searchParams.get('scope') ?? defaultScope)
  // 频道从列表页带过来：不传则默认外卖，避免超市表单往外卖树里写分类
  const channel = Number(searchParams.get('channel')) === DELIVERY_CHANNEL.MARKET
    ? DELIVERY_CHANNEL.MARKET
    : DELIVERY_CHANNEL.FOOD
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<CategoryFormValues>()
  const [loading, setLoading] = useState(false)
  const [all, setAll] = useState<DeliveryCategoryItem[]>([])
  const api = scope === CATEGORY_SCOPE.PRODUCT ? productCategoryApi : storeCategoryApi

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const nodes = await api.list({ channel })
        if (cancelled) return
        setAll(nodes)
        if (isEdit) {
          const target = nodes.find(node => node.id === Number(editId))
          if (target) {
            form.setFieldsValue({
              parentId: target.parentId ?? undefined,
              name: target.name,
              nameEn: target.nameEn,
              icon: target.icon,
              sortOrder: target.sortOrder,
              status: target.status,
            })
          }
        } else {
          form.resetFields()
        }
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [api, isEdit, editId, form, t])

  /** 上级候选：排除自身与自身后代，否则提交后端会判环 */
  const parentOptions = useMemo(() => {
    const excluded = new Set<number>()
    if (isEdit) {
      const selfId = Number(editId)
      excluded.add(selfId)
      let grew = true
      while (grew) {
        grew = false
        for (const node of all) {
          if (node.parentId != null && excluded.has(node.parentId) && !excluded.has(node.id)) {
            excluded.add(node.id)
            grew = true
          }
        }
      }
    }
    return all
      .filter(node => !excluded.has(node.id) && (node.level ?? 1) < 3)
      .map(node => ({ value: node.id, title: `${'　'.repeat(Math.max(0, (node.level ?? 1) - 1))}${node.name}` }))
  }, [all, isEdit, editId])

  const selectedParent = Form.useWatch('parentId', form)
  const derivedLevel = useMemo(() => {
    const parent = all.find(node => node.id === selectedParent)
    return parent ? (parent.level ?? 1) + 1 : 1
  }, [all, selectedParent])

  const handleSubmit = async () => {
    let values: CategoryFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      scope,
      channel,
      parentId: values.parentId ?? null,
      name: values.name.trim(),
      nameEn: values.nameEn?.trim(),
      icon: values.icon?.trim(),
      sortOrder: values.sortOrder ?? 0,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await api.update(Number(editId), payload)
        message.success(t('categoryUpdated'))
      } else {
        await api.create(payload)
        message.success(t('categoryCreated'))
      }
      navigate(listPath)
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editCategory') : t('addCategory')} />
      <Form form={form} layout="vertical" initialValues={{ status: DICT_STATUS.ENABLED, sortOrder: 0 }}>
        <FormCard icon={<PartitionOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardCategoryInfo')} hint={t('categoryLevelHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item name="parentId" label={t('colParent')} extra={t('parentEmptyHint')}>
              <TreeSelect treeData={parentOptions} allowClear placeholder={t('parentPlaceholder')} treeDefaultExpandAll />
            </Form.Item>
            <Form.Item label={t('colLevel')}>
              <Input value={t(`level${derivedLevel}`)} disabled />
            </Form.Item>
            <Form.Item
              name="name"
              label={t('colCategoryName')}
              rules={[{ required: true, message: t('categoryNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('categoryNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="nameEn" label={t('colCategoryNameEn')} rules={[{ max: 64, message: t('nameMax64') }]}>
              <Input placeholder={t('categoryNameEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="icon" label={t('colIcon')} rules={[{ max: 255, message: t('iconMax') }]}>
              <Input placeholder={t('iconPlaceholder')} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('colSortOrder')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} placeholder={t('sortOrderPlaceholder')} />
            </Form.Item>
            <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusPlaceholder') }]}>
              <Radio.Group options={[
                { label: t('statusVisible'), value: DICT_STATUS.ENABLED },
                { label: t('statusHidden'), value: DICT_STATUS.DISABLED },
              ]} />
            </Form.Item>
          </div>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate(listPath)}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
