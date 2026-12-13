/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 門店分類 新增/编辑独立表单页（禁 Modal 编辑）
 * <p>父级只能选到二级：服务端会把层级算到三级封顶，选三级节点当父级必被拒，
 * 因此下拉里直接过滤掉三级，不让用户提交后才报错。
 */
import { useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, Select, message } from 'antd'
import { ApartmentOutlined, SaveOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { GB_DICT_STATUS, groupbuyCategoryApi } from '@/api/groupbuyStore'
import type { GroupbuyCategoryItem } from '@/api/groupbuyStore'

interface CategoryFormValues {
  parentId?: number
  nameZh: string
  nameEn?: string
  mapIcon?: string
  mapRestIcon?: string
  sortOrder?: number
  status: number
}

/** 深度优先展平树，供父级下拉展示「父 / 子」路径 */
function flatten(nodes: GroupbuyCategoryItem[], depth = 0, acc: Array<{ node: GroupbuyCategoryItem, depth: number }> = []) {
  nodes.forEach(node => {
    acc.push({ node, depth })
    if (node.children?.length) flatten(node.children, depth + 1, acc)
  })
  return acc
}

export default function StoreCategoryFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const presetParent = searchParams.get('parentId')
  const isEdit = !!editId
  const [form] = Form.useForm<CategoryFormValues>()
  const [loading, setLoading] = useState(false)
  const [categories, setCategories] = useState<GroupbuyCategoryItem[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const rows = await groupbuyCategoryApi.list()
        if (cancelled) return
        setCategories(rows)
        if (!isEdit) {
          if (presetParent) form.setFieldsValue({ parentId: Number(presetParent) })
          return
        }
        const target = flatten(rows).find(item => item.node.id === Number(editId))?.node
        if (!target) return
        form.setFieldsValue({
          parentId: target.parentId ?? undefined,
          nameZh: target.nameZh,
          nameEn: target.nameEn ?? undefined,
          mapIcon: target.mapIcon ?? undefined,
          mapRestIcon: target.mapRestIcon ?? undefined,
          sortOrder: target.sortOrder,
          status: target.status,
        })
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, presetParent, form, t])

  const parentOptions = useMemo(() => flatten(categories)
    // 只允许挂到一/二级下，三级已是末级
    .filter(({ node }) => node.level < 3 && !(isEdit && node.id === Number(editId)))
    .map(({ node, depth }) => ({
      value: node.id,
      label: `${'　'.repeat(depth)}${node.nameZh}`,
    })), [categories, isEdit, editId])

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
      parentId: values.parentId ?? null,
      nameZh: values.nameZh.trim(),
      nameEn: values.nameEn?.trim(),
      mapIcon: values.mapIcon?.trim(),
      mapRestIcon: values.mapRestIcon?.trim(),
      sortOrder: values.sortOrder ?? 0,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyCategoryApi.update(Number(editId), payload)
        message.success(t('categoryUpdated'))
      } else {
        await groupbuyCategoryApi.create(payload)
        message.success(t('categoryCreated'))
      }
      navigate('/groupbuy-store-category')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editCategory') : t('addCategory')} />
      <Form form={form} layout="vertical" initialValues={{ status: GB_DICT_STATUS.ENABLED, sortOrder: 0 }}>
        <FormCard icon={<ApartmentOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardCategoryInfo')} hint={t('categoryLevelHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item name="parentId" label={t('colParentCategory')} extra={t('parentEmptyHint')}>
              <Select placeholder={t('parentPlaceholder')} allowClear showSearch optionFilterProp="label" options={parentOptions} />
            </Form.Item>
            <Form.Item
              name="nameZh"
              label={t('colNameZh')}
              rules={[{ required: true, message: t('categoryNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('categoryNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="nameEn" label={t('colNameEn')} rules={[{ max: 64, message: t('nameMax64') }]}>
              <Input placeholder={t('categoryNameEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('colSortOrder')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} placeholder={t('sortOrderPlaceholder')} />
            </Form.Item>
            <Form.Item name="mapIcon" label={t('colMapIcon')} extra={t('mapIconHint')}>
              <Input placeholder={t('iconPlaceholder')} />
            </Form.Item>
            <Form.Item name="mapRestIcon" label={t('colMapRestIcon')} extra={t('mapIconHint')}>
              <Input placeholder={t('iconPlaceholder')} />
            </Form.Item>
            <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusPlaceholder') }]}>
              <Radio.Group options={[
                { label: t('statusShown'), value: GB_DICT_STATUS.ENABLED },
                { label: t('statusHidden'), value: GB_DICT_STATUS.DISABLED },
              ]} />
            </Form.Item>
          </div>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate('/groupbuy-store-category')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
