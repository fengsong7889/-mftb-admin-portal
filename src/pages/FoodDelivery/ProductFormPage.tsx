/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品 新增/编辑独立表单页（外賣到家系統）
 * <p>门店是商品的归属真值：只给门店下拉，集团由后端按门店反推，表单不出现集团字段，
 * 避免「先选集团再选门店」造成两边不一致。
 */
import { useEffect, useMemo, useState } from 'react'
import { Button, Form, Input, InputNumber, Radio, Select, Space, TimePicker, message } from 'antd'
import { SaveOutlined, DeleteOutlined, PlusOutlined, ProfileOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormCard, FormFooter, FormPageHeader } from './components/shared'
import { fetchStores } from '@/api/store'
import type { StoreItem } from '@/api/store'
import type { DeliveryCategoryItem, DeliverySpec, DeliveryTagItem } from '@/api/delivery'
import {
  DELIVERY_CHANNEL,
  DICT_STATUS,
  SPEC_KIND,
  createDeliveryProduct,
  fetchDeliveryProduct,
  fetchDeliveryTags,
  productCategoryApi,
  updateDeliveryProduct,
} from '@/api/delivery'

interface ProductFormValues {
  storeId: number
  productName: string
  productNameEn?: string
  productType: number
  categoryId?: number
  price: number
  mealFee?: number
  stock?: number
  shelfMode: number
  saleRange?: [dayjs.Dayjs, dayjs.Dayjs]
  tagIds?: number[]
  specs?: DeliverySpec[]
}

export default function ProductFormPage() {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  // 频道从查询参数取：超市表单与外卖表单同一份组件，但只能看到自己频道的分类与门店
  const channel = Number(searchParams.get('channel')) === DELIVERY_CHANNEL.MARKET
    ? DELIVERY_CHANNEL.MARKET
    : DELIVERY_CHANNEL.FOOD
  const viewPrefix = channel === DELIVERY_CHANNEL.MARKET ? 'supermarket' : 'delivery'
  const [form] = Form.useForm<ProductFormValues>()
  const [loading, setLoading] = useState(false)
  const [stores, setStores] = useState<StoreItem[]>([])
  const [categories, setCategories] = useState<DeliveryCategoryItem[]>([])
  const [tags, setTags] = useState<DeliveryTagItem[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        // 门店只列已开通当前频道的：未开通频道的门店挂商品会造出进不了菜单的商品
        const [storePage, categoryNodes, tagList] = await Promise.all([
          fetchStores({ page: 1, size: 200, bizType: channel === DELIVERY_CHANNEL.MARKET ? 'superMarket' : 'delivery' }),
          productCategoryApi.list({ channel }),
          fetchDeliveryTags(),
        ])
        if (cancelled) return
        setStores(storePage.records || [])
        setCategories(categoryNodes)
        setTags(tagList.filter(tag => tag.status === DICT_STATUS.ENABLED))
        if (isEdit) {
          const product = await fetchDeliveryProduct(Number(editId), channel)
          if (cancelled) return
          form.setFieldsValue({
            storeId: product.storeId,
            productName: product.productName,
            productNameEn: product.productNameEn,
            productType: product.productType,
            categoryId: product.categoryId,
            price: Number(product.price),
            mealFee: Number(product.mealFee ?? 0),
            stock: product.stock,
            shelfMode: product.shelfMode ?? 1,
            saleRange: product.saleStartTime && product.saleEndTime
              ? [dayjs(product.saleStartTime, 'HH:mm:ss'), dayjs(product.saleEndTime, 'HH:mm:ss')]
              : undefined,
            tagIds: (product.tags ?? []).map(tag => tag.id),
            specs: product.specs ?? [],
          })
        } else {
          form.resetFields()
        }
      } catch {
        if (!cancelled) message.error(t('common:queryFailed'))
      }
    })()
    return () => { cancelled = true }
  }, [isEdit, editId, channel, form, t])

  const categoryOptions = useMemo(() => categories.map(node => ({
    value: node.id,
    label: `${node.parentName ? `${node.parentName} / ` : ''}${node.name}`,
  })), [categories])

  const handleSubmit = async () => {
    let values: ProductFormValues
    try {
      values = await form.validateFields()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(t('common:operationFailed'))
      return
    }
    const payload = {
      storeId: values.storeId,
      channel,
      productName: values.productName.trim(),
      productNameEn: values.productNameEn?.trim(),
      productType: values.productType,
      categoryId: values.categoryId ?? null,
      price: values.price,
      mealFee: values.mealFee ?? 0,
      stock: values.stock ?? 0,
      shelfMode: values.shelfMode,
      saleStartTime: values.saleRange?.[0]?.format('HH:mm:ss'),
      saleEndTime: values.saleRange?.[1]?.format('HH:mm:ss'),
      tagIds: values.tagIds ?? [],
      specs: (values.specs ?? []).filter(spec => spec?.name),
    }
    setLoading(true)
    try {
      if (isEdit) {
        await updateDeliveryProduct(Number(editId), payload)
        message.success(t('productUpdated'))
      } else {
        await createDeliveryProduct(payload)
        message.success(t('productCreated'))
      }
      navigate(`/${viewPrefix}-product-list`)
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      <FormPageHeader title={isEdit ? t('editProduct') : t('addProduct')} />
      <Form form={form} layout="vertical" initialValues={{
        productType: 1, shelfMode: 1, mealFee: 0, stock: 0, specs: [],
      }}>
        <FormCard icon={<ProfileOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardProductBase')} hint={t('productStoreHint')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item name="storeId" label={t('colStoreName')} rules={[{ required: true, message: t('storeRequired') }]}>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder={t('storeSelectPlaceholder')}
                options={stores.map(store => ({ value: store.id, label: `${store.storeName}（${store.storeCode}）` }))}
              />
            </Form.Item>
            <Form.Item name="productType" label={t('colProductType')}>
              <Radio.Group options={[1, 2].map(value => ({ value, label: t(`productType${value}`) }))} />
            </Form.Item>
            <Form.Item name="productName" label={t('colProductName')} rules={[{ required: true, message: t('productNamePlaceholder') }, { max: 128, message: t('nameMax128') }]}>
              <Input placeholder={t('productNamePlaceholder')} />
            </Form.Item>
            <Form.Item name="productNameEn" label={t('colProductNameEn')} rules={[{ max: 128, message: t('nameMax128') }]}>
              <Input placeholder={t('productNameEnPlaceholder')} />
            </Form.Item>
            <Form.Item name="categoryId" label={t('colPlatformCategory')} extra={t('categoryHint')}>
              <Select allowClear showSearch optionFilterProp="label" placeholder={t('categoryPlaceholder')} options={categoryOptions} />
            </Form.Item>
            <Form.Item name="tagIds" label={t('colTags')}>
              <Select
                mode="multiple"
                allowClear
                placeholder={t('tagsPlaceholder')}
                options={tags.map(tag => ({ value: tag.id, label: tag.nameZh }))}
              />
            </Form.Item>
          </div>
        </FormCard>

        <FormCard icon={<ProfileOutlined style={{ fontSize: 14, color: 'var(--success)' }} />} title={t('cardPriceStock')} hint={t('priceCurrencyNote')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
            <Form.Item name="price" label={t('colPrice')} rules={[{ required: true, message: t('priceRequired') }]}>
              <InputNumber min={0} precision={2} style={{ width: '100%' }} placeholder={t('pricePlaceholder')} />
            </Form.Item>
            <Form.Item name="mealFee" label={t('colMealFee')}>
              <InputNumber min={0} precision={2} style={{ width: '100%' }} placeholder={t('mealFeePlaceholder')} />
            </Form.Item>
            <Form.Item name="stock" label={t('colStock')} extra={t('stockHint')}>
              <InputNumber min={0} precision={0} style={{ width: '100%' }} placeholder={t('stockPlaceholder')} />
            </Form.Item>
            <Form.Item name="shelfMode" label={t('colShelfMode')}>
              <Radio.Group options={[1, 2].map(value => ({ value, label: t(`shelfMode${value}`) }))} />
            </Form.Item>
            <Form.Item name="saleRange" label={t('colSaleTime')} extra={t('saleRangeHint')} style={{ gridColumn: 'span 2' }}>
              <TimePicker.RangePicker format="HH:mm" style={{ width: '100%' }} />
            </Form.Item>
          </div>
        </FormCard>

        <FormCard icon={<ProfileOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />} title={t('cardSpecs')} hint={t('specsHint')}>
          <Form.List name="specs">
            {(fields, { add, remove }) => (
              <>
                {fields.map(field => (
                  <Space key={field.key} align="baseline" style={{ display: 'flex', marginBottom: 8 }}>
                    <Form.Item name={[field.name, 'kind']} initialValue={SPEC_KIND.SPEC} style={{ marginBottom: 0 }}>
                      <Select
                        style={{ width: 110 }}
                        options={[SPEC_KIND.SPEC, SPEC_KIND.ATTRIBUTE].map(value => ({ value, label: t(`specKind${value}`) }))}
                      />
                    </Form.Item>
                    <Form.Item name={[field.name, 'name']} style={{ marginBottom: 0 }}
                      rules={[{ required: true, message: t('specNamePlaceholder') }, { max: 64, message: t('nameMax64') }]}
                    >
                      <Input placeholder={t('specNamePlaceholder')} style={{ width: 180 }} />
                    </Form.Item>
                    <Form.Item name={[field.name, 'values']} style={{ marginBottom: 0 }}>
                      <Select
                        mode="tags"
                        open={false}
                        tokenSeparators={[',']}
                        placeholder={t('specValuesPlaceholder')}
                        style={{ minWidth: 320 }}
                      />
                    </Form.Item>
                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
                  </Space>
                ))}
                <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ kind: SPEC_KIND.SPEC, name: '', values: [] })} block>
                  {t('addSpec')}
                </Button>
              </>
            )}
          </Form.List>
        </FormCard>
      </Form>
      <FormFooter>
        <Button onClick={() => navigate(`/${viewPrefix}-product-list`)}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </FormFooter>
    </div>
  )
}
