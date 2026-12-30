/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
/**
 * 商品售卖标签配置抽屉（外卖/超市/团购三条业务线共用，channel 决定取词频道）。
 *
 * 面板做两件事：
 * - 从「本频道独立词库」勾选售卖标签（≤10）；
 * - 词库里没有想要的词条时，就地新增一个本频道词条并选中。
 *
 * 上限、去重、频道一致、启用性全部由服务端裁决，这里只是体验层约束：
 * 选满 10 个后再选会被拦下并提示，保存失败直接回显服务端原因（如「不屬於當前業務頻道」）。
 * 售卖标签与「瀑布流计分」「门店身份标签」是不同维度，互不共用。
 */
import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Divider, Drawer, Input, Select, Space, Typography, message } from 'antd'
import { useTranslation } from 'react-i18next'
import {
  saleTagApi,
  MAX_SALE_TAGS_PER_PRODUCT,
  type SaleTagOption,
} from '@/api/productSaleTag'

const { Text } = Typography

interface SaleTagConfigDrawerProps {
  open: boolean
  /** 业务频道：1=外卖 2=超市 3=团购 */
  channel: number
  /** 目标商品 ID；为 null 时不拉数据 */
  productId: number | null
  /** 商品名称，仅用于标题展示 */
  productName?: string
  onClose: () => void
  /** 保存成功回调（父页面可刷新列表标签列） */
  onSaved?: () => void
}

export default function SaleTagConfigDrawer({
  open,
  channel,
  productId,
  productName,
  onClose,
  onSaved,
}: SaleTagConfigDrawerProps) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [options, setOptions] = useState<SaleTagOption[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [newTagName, setNewTagName] = useState('')
  const [creating, setCreating] = useState(false)

  // 打开或切换商品时：并发取「本频道词条」与「当前已绑标签」，并集展示保证停用项也能回显
  useEffect(() => {
    if (!open || productId == null) return
    let cancelled = false
    setLoading(true)
    setSelected([])
    Promise.allSettled([
      saleTagApi.options(channel, { includeDisabled: false }),
      saleTagApi.get(channel, productId),
    ]).then(([optSettled, assignSettled]) => {
      if (cancelled) return
      const opts = optSettled.status === 'fulfilled' ? optSettled.value : []
      const current = assignSettled.status === 'fulfilled' ? assignSettled.value : { tagIds: [], tags: [] }
      // 已绑但已从启用列表消失的词条（如被停用）并入下拉，避免回显丢失
      const seen = new Set(opts.map(o => o.id))
      const merged = [...opts, ...current.tags.filter(tag => !seen.has(tag.id))]
      setOptions(merged)
      setSelected(current.tagIds)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [open, channel, productId])

  const reachedMax = selected.length >= MAX_SALE_TAGS_PER_PRODUCT

  const handleChange = useCallback((values: number[]) => {
    if (values.length > MAX_SALE_TAGS_PER_PRODUCT) {
      message.warning(t('saleTag.limitReached', { max: MAX_SALE_TAGS_PER_PRODUCT, defaultValue: '已達上限，最多 {{max}} 個售賣標籤' }))
      return
    }
    setSelected(values)
  }, [t])

  const handleCreate = useCallback(async () => {
    const name = newTagName.trim()
    if (!name) return
    if (reachedMax) {
      message.warning(t('saleTag.limitReached', { max: MAX_SALE_TAGS_PER_PRODUCT, defaultValue: '已達上限，最多 {{max}} 個售賣標籤' }))
      return
    }
    setCreating(true)
    try {
      const created = await saleTagApi.createTag(channel, { nameZh: name })
      const option: SaleTagOption = { id: created.id, nameZh: created.nameZh, nameEn: created.nameEn, bgColor: created.bgColor, textColor: created.textColor }
      setOptions(prev => (prev.some(o => o.id === option.id) ? prev : [...prev, option]))
      setSelected(prev => (prev.includes(option.id) ? prev : [...prev, option.id]))
      setNewTagName('')
      message.success(t('saleTag.tagCreated', { defaultValue: '標籤已新增' }))
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed', { defaultValue: '操作失敗' }))
    } finally {
      setCreating(false)
    }
  }, [channel, newTagName, reachedMax, t])

  const handleSave = useCallback(async () => {
    if (productId == null) return
    setSaving(true)
    try {
      await saleTagApi.replace(channel, productId, selected)
      message.success(t('saleTag.saved', { defaultValue: '售賣標籤已保存' }))
      onSaved?.()
      onClose()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed', { defaultValue: '操作失敗' }))
    } finally {
      setSaving(false)
    }
  }, [channel, onClose, onSaved, productId, selected, t])

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={480}
      destroyOnClose
      title={productName
        ? `${t('saleTag.title', { defaultValue: '售賣標籤配置' })} · ${productName}`
        : t('saleTag.title', { defaultValue: '售賣標籤配置' })}
      footer={
        <Space style={{ float: 'right' }}>
          <Button onClick={onClose}>{t('common:cancel', { defaultValue: '取消' })}</Button>
          <Button type="primary" loading={saving} disabled={loading || productId == null} onClick={() => void handleSave()}>
            {t('common:save', { defaultValue: '保存' })}
          </Button>
        </Space>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message={t('saleTag.hint', { defaultValue: '僅可選用本業務頻道的售賣標籤，單個商品最多 {{max}} 個；超額、重複、跨頻道由服務端攔截。', max: MAX_SALE_TAGS_PER_PRODUCT })}
      />

      <div style={{ marginBottom: 8 }}>
        <Text type="secondary">
          {t('saleTag.selectedCount', { n: selected.length, max: MAX_SALE_TAGS_PER_PRODUCT, defaultValue: '已選 {{n}}/{{max}}' })}
        </Text>
      </div>
      <Select
        mode="multiple"
        style={{ width: '100%' }}
        loading={loading}
        value={selected}
        onChange={handleChange}
        allowClear
        showSearch
        optionFilterProp="label"
        placeholder={t('saleTag.selectPlaceholder', { defaultValue: '選擇售賣標籤' })}
        maxTagCount="responsive"
        disabled={loading}
        options={options.map(o => ({ value: o.id, label: o.nameZh }))}
        notFoundContent={loading ? undefined : t('saleTag.noOptions', { defaultValue: '本頻道暫無可選標籤，可在下方新增' })}
      />

      <Divider style={{ margin: '20px 0 12px' }} />
      <div style={{ marginBottom: 8 }}>
        <Text type="secondary">{t('saleTag.addNewLabel', { defaultValue: '新增標籤到本頻道詞庫' })}</Text>
      </div>
      <Space.Compact style={{ width: '100%' }}>
        <Input
          value={newTagName}
          maxLength={64}
          disabled={reachedMax || creating}
          placeholder={t('saleTag.newTagPlaceholder', { defaultValue: '輸入標籤名稱（中文）' })}
          onChange={e => setNewTagName(e.target.value)}
          onPressEnter={() => void handleCreate()}
        />
        <Button type="primary" loading={creating} disabled={reachedMax || !newTagName.trim()} onClick={() => void handleCreate()}>
          {t('common:add', { defaultValue: '新增' })}
        </Button>
      </Space.Compact>
      {reachedMax && (
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>
          {t('saleTag.limitReached', { max: MAX_SALE_TAGS_PER_PRODUCT, defaultValue: `已達上限，最多 ${MAX_SALE_TAGS_PER_PRODUCT} 個售賣標籤` })}
        </div>
      )}
    </Drawer>
  )
}
