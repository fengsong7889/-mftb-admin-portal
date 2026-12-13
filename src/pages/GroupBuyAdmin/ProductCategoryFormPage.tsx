/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購商品分類 新增/编辑独立表单页（禁 Modal 编辑）
 * <p>類目編碼由服务端按父级发号（gc / gcNN / gcNNNN），表单不出现编码：
 * 商品行是按编码关联的，让运营手填会造出两套编号体系。
 */
import { useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, TreeSelect, message } from 'antd'
import { FolderOutlined, SaveOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { GB_CATEGORY_STATUS, groupbuyProductCategoryApi } from '@/api/groupbuyProduct'
import type { GroupbuyProductCategoryNode } from '@/api/groupbuyProduct'

interface CategoryFormValues {
  parentId?: number
  categoryName: string
  imageZh?: string
  imageEn?: string
  sortOrder?: number
  status: number
}

/** 父级候选：只允许挂到一/二级下，三级已是末级 */
function toParentTreeData(nodes: GroupbuyProductCategoryNode[], depth = 0): Array<{ title: string; value: number; selectable: boolean, children?: Array<{ title: string; value: number, selectable: boolean }> }> {
  return nodes.map(node => ({
    title: `${'　'.repeat(depth)}${node.categoryName}`,
    value: node.id,
    selectable: node.level < 3,
    children: node.children?.length ? toParentTreeData(node.children, depth + 1) : undefined,
  }))
}

export default function ProductCategoryFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const presetParent = searchParams.get('parentId')
  const isEdit = !!editId
  const [form] = Form.useForm<CategoryFormValues>()
  const [loading, setLoading] = useState(false)
  const [tree, setTree] = useState<GroupbuyProductCategoryNode[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const rows = await groupbuyProductCategoryApi.list({ includeDisabled: true })
        if (cancelled) return
        setTree(rows)
        if (!isEdit) {
          if (presetParent) form.setFieldsValue({ parentId: Number(presetParent) })
          return
        }
        const target = findNode(rows, Number(editId))
        if (!target) return
        form.setFieldsValue({
          parentId: target.parentId ?? undefined,
          categoryName: target.categoryName,
          imageZh: target.imageZh ?? undefined,
          imageEn: target.imageEn ?? undefined,
          sortOrder: target.sortOrder,
          status: target.status,
        })
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, presetParent, form, t])

  const parentData = useMemo(() => {
    const data = toParentTreeData(tree)
    return isEdit ? excludeSelf(data, Number(editId)) : data
  }, [tree, isEdit, editId])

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
      categoryName: values.categoryName.trim(),
      imageZh: values.imageZh?.trim(),
      imageEn: values.imageEn?.trim(),
      sortOrder: values.sortOrder ?? 0,
      status: values.status,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyProductCategoryApi.update(Number(editId), payload)
        message.success(t('categoryUpdated'))
      } else {
        await groupbuyProductCategoryApi.create(payload)
        message.success(t('categoryCreated'))
      }
      navigate('/groupbuy-product-category')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editCategory') : t('addCategory')} />
      <Form form={form} layout="vertical" initialValues={{ status: GB_CATEGORY_STATUS.ENABLED, sortOrder: 0 }}>
        <FormCard icon={<FolderOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardCategoryInfo')} hint={t('productCategoryLevelHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item name="parentId" label={t('colParentCategory')} extra={t('parentEmptyHint')}>
              <TreeSelect placeholder={t('parentPlaceholder')} allowClear treeDefaultExpandAll treeData={parentData} />
            </Form.Item>
            <Form.Item
              name="categoryName"
              label={t('colCategoryName')}
              rules={[{ required: true, message: t('categoryNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
            >
              <Input placeholder={t('categoryNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="imageZh" label={t('colImageZh')} extra={t('imageHint')}>
              <Input placeholder={t('imagePlaceholder')} />
            </Form.Item>
            <Form.Item name="imageEn" label={t('colImageEn')} extra={t('imageHint')}>
              <Input placeholder={t('imagePlaceholder')} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('colSortOrder')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} placeholder={t('sortOrderPlaceholder')} />
            </Form.Item>
            <Form.Item name="status" label={t('colStatus')} rules={[{ required: true, message: t('statusPlaceholder') }]}>
              <Radio.Group options={[
                { label: t('categoryEnabledLabel'), value: GB_CATEGORY_STATUS.ENABLED },
                { label: t('categoryDisabledLabel'), value: GB_CATEGORY_STATUS.DISABLED },
              ]} />
            </Form.Item>
          </div>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate('/groupbuy-product-category')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}

function findNode(nodes: GroupbuyProductCategoryNode[], id: number): GroupbuyProductCategoryNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node
    if (node.children?.length) {
      const hit = findNode(node.children, id)
      if (hit) return hit
    }
  }
  return undefined
}

type ParentNode = { title: string; value: number; selectable: boolean; children?: ParentNode[] }

/** 编辑时把自己（及子孙）从父级候选里去掉，否则提交必被服务端的层级/自环校验打回 */
function excludeSelf(nodes: ParentNode[], id: number): ParentNode[] {
  return nodes
    .filter(node => node.value !== id)
    .map(node => ({ ...node, children: node.children ? excludeSelf(node.children, id) : undefined }))
}
