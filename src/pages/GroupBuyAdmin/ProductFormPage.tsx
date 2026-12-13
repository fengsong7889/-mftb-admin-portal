/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購商品 新增/编辑独立表单页（禁 Modal 编辑）
 * <p>分组照源系统：基本信息 / 价格与库存 / 营销配置。商品ID、所属集团与品牌由服务端裁决，
 * 表单不出现这三项（前端传值一律被忽略，摆出来只会误导运营）。
 */
import { useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, InputNumber, Select, Switch, TreeSelect, message } from 'antd'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import { SaveOutlined, TagOutlined, DollarOutlined, NotificationOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import {
  GB_LISTED, GB_PRODUCT_TYPES, GB_SALE_STATUSES,
  groupbuyPointsTemplateApi, groupbuyProductApi, groupbuyProductCategoryApi, groupbuyProductTagApi,
} from '@/api/groupbuyProduct'
import type { GroupbuyPointsTemplate, GroupbuyProductCategoryNode, GroupbuyProductTag } from '@/api/groupbuyProduct'
import type { ProductAdminRequest } from '@/api/productAdmin'

interface FormValues {
  productName: string
  productType?: string
  categoryCode?: string
  saleRange?: [Dayjs, Dayjs]
  saleStatus?: string
  image?: string
  specCount?: number
  originPrice?: number
  costPrice?: number
  price?: number
  totalStock?: number
  remainingStock?: number
  dailyStock?: number
  remainingDailyStock?: number
  pointsTemplateId?: number
  tagIds?: number[]
  commissionConfig?: string
  listed?: boolean
  userSellable?: boolean
}

/** 分类树 → TreeSelect 数据；选中后同时带回名称，避免服务端按码反查失败时列表空白 */
function toTreeData(nodes: GroupbuyProductCategoryNode[]): Array<{ title: string; value: string; children?: Array<{ title: string; value: string }> }> {
  return nodes.map(node => ({
    title: node.categoryName,
    value: node.categoryCode,
    children: node.children?.length ? toTreeData(node.children) : undefined,
  }))
}

export default function GroupbuyProductFormPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<FormValues>()
  const [loading, setLoading] = useState(false)
  const [categories, setCategories] = useState<GroupbuyProductCategoryNode[]>([])
  const [tags, setTags] = useState<GroupbuyProductTag[]>([])
  const [templates, setTemplates] = useState<GroupbuyPointsTemplate[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [tree, tagRows, templateRows] = await Promise.all([
          groupbuyProductCategoryApi.list({ includeDisabled: false }),
          groupbuyProductTagApi.list(),
          groupbuyPointsTemplateApi.list({ status: 1 }),
        ])
        if (cancelled) return
        setCategories(tree)
        setTags(tagRows.filter(tag => tag.status === 1))
        setTemplates(templateRows)
        if (!isEdit) return
        const target = await groupbuyProductApi.get(Number(editId))
        const product = target.product
        form.setFieldsValue({
          productName: product.productName,
          productType: product.productType ?? undefined,
          categoryCode: product.categoryCode ?? undefined,
          saleRange: product.saleStartDate && product.saleEndDate
            ? [dayjs(product.saleStartDate), dayjs(product.saleEndDate)]
            : undefined,
          saleStatus: product.saleStatus,
          image: product.image ?? undefined,
          specCount: product.specCount,
          originPrice: product.originPrice ?? undefined,
          costPrice: product.costPrice ?? undefined,
          price: product.price,
          totalStock: product.totalStock ?? undefined,
          remainingStock: product.remainingStock ?? undefined,
          dailyStock: product.dailyStock ?? undefined,
          remainingDailyStock: product.remainingDailyStock ?? undefined,
          pointsTemplateId: product.pointsTemplateId ?? undefined,
          tagIds: product.tagIds ?? [],
          commissionConfig: product.commissionConfig ?? undefined,
          listed: product.enabled === GB_LISTED.ON,
          userSellable: product.userSellable === 1,
        })
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, form, t])

  const handleSubmit = async () => {
    let values: FormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const selectedCode = values.categoryCode
    const categoryName = selectedCode ? findCategoryName(categories, selectedCode) : undefined
    const payload: ProductAdminRequest = {
      productName: values.productName.trim(),
      productType: values.productType,
      categoryCode: selectedCode,
      categoryName,
      saleStartDate: values.saleRange?.[0]?.format('YYYY-MM-DD'),
      saleEndDate: values.saleRange?.[1]?.format('YYYY-MM-DD'),
      saleStatus: values.saleStatus,
      image: values.image?.trim(),
      specCount: values.specCount,
      originPrice: values.originPrice,
      costPrice: values.costPrice,
      price: values.price as number,
      totalStock: values.totalStock,
      remainingStock: values.remainingStock,
      dailyStock: values.dailyStock,
      remainingDailyStock: values.remainingDailyStock,
      pointsTemplateId: values.pointsTemplateId,
      tagIds: values.tagIds ?? [],
      commissionConfig: values.commissionConfig?.trim(),
      enabled: values.listed ? GB_LISTED.ON : GB_LISTED.OFF,
      userSellable: values.userSellable ? 1 : 0,
    }
    setLoading(true)
    try {
      if (isEdit) {
        await groupbuyProductApi.update(Number(editId), payload)
        message.success(t('productUpdated'))
      } else {
        await groupbuyProductApi.create(payload)
        message.success(t('productCreated'))
      }
      navigate('/groupbuy-product-list')
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editProduct') : t('addProduct')} />
      <Form form={form} layout="vertical" initialValues={{ specCount: 1, listed: false, userSellable: true, saleStatus: 'on' }}>
        <FormCard icon={<NotificationOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardProductBase')} hint={t('productCodeHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item
              name="productName"
              label={t('colProductName')}
              rules={[{ required: true, message: t('productNamePlaceholder') }, { max: 128, message: t('nameMax128') }]}
            >
              <Input placeholder={t('productNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="productType" label={t('colProductType')}>
              <Select placeholder={t('productTypePlaceholder')} allowClear options={
                GB_PRODUCT_TYPES.map(item => ({ value: item.value, label: t(item.labelKey) }))
              } />
            </Form.Item>
            <Form.Item name="categoryCode" label={t('colProductCategory')}>
              <TreeSelect placeholder={t('categoryPickPlaceholder')} allowClear treeDefaultExpandAll
                showSearch treeNodeFilterProp="title" treeData={toTreeData(categories)} />
            </Form.Item>
            <Form.Item name="saleRange" label={t('colSalePeriod')}>
              <DatePicker.RangePicker style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="saleStatus" label={t('colSaleStatus')}>
              <Select placeholder={t('saleStatusPlaceholder')} allowClear options={
                GB_SALE_STATUSES.map(item => ({ value: item.value, label: t(item.labelKey) }))
              } />
            </Form.Item>
            <Form.Item name="specCount" label={t('colSpecCount')} tooltip={t('specCountTooltip')}>
              <InputNumber min={1} max={999} style={{ width: '100%' }} placeholder={t('specCountPlaceholder')} />
            </Form.Item>
            <Form.Item name="image" label={t('colImage')} style={{ gridColumn: 'span 2' }} extra={t('imageHint')}>
              <Input placeholder={t('imagePlaceholder')} />
            </Form.Item>
          </div>
        </FormCard>

        <FormCard icon={<DollarOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardPriceStock')} hint={t('currencyHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
            <Form.Item name="originPrice" label={t('colOriginPrice')}>
              <InputNumber min={0} precision={2} style={{ width: '100%' }} placeholder={t('pricePlaceholder')} />
            </Form.Item>
            <Form.Item name="costPrice" label={t('colCostPrice')}>
              <InputNumber min={0} precision={2} style={{ width: '100%' }} placeholder={t('pricePlaceholder')} />
            </Form.Item>
            <Form.Item
              name="price"
              label={t('colPrice')}
              rules={[{ required: true, message: t('pricePlaceholder') }]}
            >
              <InputNumber min={0} precision={2} style={{ width: '100%' }} placeholder={t('pricePlaceholder')} />
            </Form.Item>
            <Form.Item name="totalStock" label={t('colTotalStockOnly')}>
              <InputNumber min={0} style={{ width: '100%' }} placeholder={t('stockPlaceholder')} />
            </Form.Item>
            <Form.Item name="remainingStock" label={t('colRemainingStock')}>
              <InputNumber min={0} style={{ width: '100%' }} placeholder={t('stockPlaceholder')} />
            </Form.Item>
            <Form.Item name="dailyStock" label={t('colDailyStockOnly')}>
              <InputNumber min={0} style={{ width: '100%' }} placeholder={t('stockPlaceholder')} />
            </Form.Item>
            <Form.Item name="remainingDailyStock" label={t('colRemainingDailyStock')}>
              <InputNumber min={0} style={{ width: '100%' }} placeholder={t('stockPlaceholder')} />
            </Form.Item>
            <Form.Item name="listed" label={t('colListed')} valuePropName="checked" tooltip={t('listedTooltip')}>
              <Switch checkedChildren={t('listedOn')} unCheckedChildren={t('listedOff')} />
            </Form.Item>
            <Form.Item name="userSellable" label={t('colUserSellable')} valuePropName="checked" tooltip={t('userSellableTooltip')}>
              <Switch checkedChildren={t('sellableYes')} unCheckedChildren={t('sellableNo')} />
            </Form.Item>
          </div>
        </FormCard>

        <FormCard icon={<TagOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardMarketing')} hint={t('marketingHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item name="pointsTemplateId" label={t('colPointsDeduction')} tooltip={t('pointsTemplateTooltip')}>
              <Select placeholder={t('pointsTemplatePlaceholder')} allowClear showSearch optionFilterProp="label" options={
                templates.map(template => ({
                  value: template.id,
                  label: `${template.templateName}（${template.deductRatio}% / MOP ${template.subsidyCap}）`,
                }))
              } />
            </Form.Item>
            <Form.Item name="tagIds" label={t('colTags')}>
              <Select mode="multiple" placeholder={t('tagsPlaceholder')} allowClear optionFilterProp="label" options={
                tags.map(tag => ({ value: tag.id, label: tag.nameZh }))
              } />
            </Form.Item>
            <Form.Item name="commissionConfig" label={t('colCommission')} extra={t('commissionHint')}>
              <Input placeholder={t('commissionPlaceholder')} />
            </Form.Item>
          </div>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate('/groupbuy-product-list')}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}

/** 分类名回显：编码是商品行的关联键，名称只是快照，两者都从同一棵树取，避免前端拼不一致 */
function findCategoryName(nodes: GroupbuyProductCategoryNode[], code: string): string | undefined {
  for (const node of nodes) {
    if (node.categoryCode === code) return node.categoryName
    if (node.children?.length) {
      const hit = findCategoryName(node.children, code)
      if (hit) return hit
    }
  }
  return undefined
}
