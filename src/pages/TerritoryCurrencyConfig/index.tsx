/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Empty, Form, Input, InputNumber, Select, Space, Spin, Switch, Table, Tabs, Tag, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ArrowLeftOutlined, GlobalOutlined, PlusOutlined, ReloadOutlined, SaveOutlined, SearchOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import type { BillingMetadata, CurrencyMetadata, TerritoryMetadata } from '@mftb/contracts/money'
import { fetchBillingMetadata, saveBillingCurrency, saveBillingDefault, saveBillingTerritory } from '@/api/billing'
import { useAuth } from '@/contexts/AuthContext'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import HelpPopover from '@/components/HelpPopover'
import './index.css'

interface ConfigRow { code: string; countryCode?: string; currencyCode: string; nameZh: string; nameEn: string; symbol?: string; minorUnit?: number; enabled: boolean; version: number }
interface EditValues { code: string; countryCode?: string; currencyCode?: string; nameZh: string; nameEn: string; symbol?: string; minorUnit?: number; enabled: boolean }

/** 三个配置页签；新增/编辑独占页面内容，以 URL 保留模式，禁用未知配置提交。 */
export default function TerritoryCurrencyConfig() {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('billing-territory-config:edit')
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'currencies' ? 'currencies' : params.get('tab') === 'default' ? 'default' : 'territories'
  const editCode = params.get('edit')
  const create = params.get('add') === '1'
  const editing = (create || !!editCode) && tab !== 'default'
  const [metadata, setMetadata] = useState<BillingMetadata | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const ticket = useRef(0)
  const [keyword, setKeyword] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [form] = Form.useForm<EditValues>()
  const [defaultCode, setDefaultCode] = useState<string>()
  const load = useCallback(async () => {
    const id = ++ticket.current
    setLoading(true)
    setError(false)
    try {
      const value = await fetchBillingMetadata()
      if (ticket.current !== id) return
      setMetadata(value)
      setDefaultCode(value.defaultTerritoryCode)
    } catch {
      if (ticket.current !== id) return
      setMetadata(null)
      setError(true)
    } finally { if (ticket.current === id) setLoading(false) }
  }, [])
  const cancelLoad = useCallback(() => { ticket.current++ }, [])
  useEffect(() => { void load(); return cancelLoad }, [load, cancelLoad])
  useEffect(() => {
    if (!editing || !metadata) return
    form.resetFields()
    if (create) { form.setFieldsValue({ enabled: true, minorUnit: 2 }); return }
    const row = tab === 'currencies' ? metadata.currencies.find(c => c.currencyCode === editCode) : metadata.territories.find(c => c.territoryCode === editCode)
    if (row) form.setFieldsValue({ ...row, code: 'territoryCode' in row ? row.territoryCode : row.currencyCode })
  }, [metadata, editing, create, editCode, tab, form])
  const currencies = metadata?.currencies ?? []
  const territories = metadata?.territories ?? []
  const rows: ConfigRow[] = tab === 'currencies'
    ? currencies.map(c => ({ ...c, code: c.currencyCode }))
    : territories.map(c => ({ ...c, code: c.territoryCode }))
  const filtered = rows.filter(row => `${row.code} ${row.nameZh} ${row.nameEn} ${row.currencyCode}`.toLowerCase().includes(filter.toLowerCase()))
  const columns: ColumnsType<ConfigRow> = [
    { title: t('billing.code'), dataIndex: 'code', key: 'code', width: 100 },
    { title: t('billing.nameZh'), dataIndex: 'nameZh', key: 'nameZh', width: 180 },
    { title: t('billing.nameEn'), dataIndex: 'nameEn', key: 'nameEn', width: 200 },
    ...(tab === 'currencies' ? [
      { title: t('billing.symbol'), dataIndex: 'symbol', key: 'symbol', width: 100 },
      { title: t('billing.minorUnit'), dataIndex: 'minorUnit', key: 'minorUnit', width: 100 },
    ] : [
      { title: t('billing.sovereignty'), dataIndex: 'countryCode', key: 'countryCode', width: 110 },
      { title: t('billing.currency'), dataIndex: 'currencyCode', key: 'currencyCode', width: 100 },
    ]),
    { title: t('billing.enabled'), key: 'enabled', width: 100, render: (_, row) => <Tag color={row.enabled ? 'success' : 'default'}>{t(row.enabled ? 'billing.active' : 'billing.inactive')}</Tag> },
    { title: t('billing.version'), dataIndex: 'version', key: 'version', width: 100 },
    { title: t('billing.actions'), key: 'action', width: 100, render: (_, row) => canEdit ? <Button type="link" onClick={() => setParams({ tab, edit: row.code })}>{t('billing.edit')}</Button> : '--' },
  ]
  const { configComponent, applyConfig } = useColumnConfig(`billing-${tab}`, columns.map(c => ({ key: String(c.key), title: String(c.title) })))
  const record: CurrencyMetadata | TerritoryMetadata | undefined = tab === 'currencies' ? currencies.find(c => c.currencyCode === editCode) : territories.find(c => c.territoryCode === editCode)
  const handleSave = async () => {
    if (submitting.current || !metadata || !canEdit) return
    submitting.current = true
    let values: EditValues
    try { values = await form.validateFields() }
    catch { submitting.current = false; return }
    if (!create && !record) { submitting.current = false; return }
    setSaving(true)
    try {
      const common = { nameZh: values.nameZh, nameEn: values.nameEn, enabled: values.enabled, expectedVersion: record?.version ?? 0, expectedContextVersion: metadata.contextVersion }
      if (tab === 'currencies') await saveBillingCurrency({ ...common, currencyCode: values.code, symbol: values.symbol ?? '', minorUnit: values.minorUnit ?? 2 }, create)
      else await saveBillingTerritory({ ...common, territoryCode: values.code, countryCode: values.countryCode ?? '', currencyCode: values.currencyCode ?? '' }, create)
      message.success(t('billing.saved'))
      setParams({ tab })
      await load()
    } catch (ex) { message.error(ex instanceof Error ? ex.message : t('billing.saveFailed')) }
    finally { submitting.current = false; setSaving(false) }
  }
  const handleSaveDefault = async () => {
    if (submitting.current || !metadata || !defaultCode || !canEdit) return
    submitting.current = true
    setSaving(true)
    try { await saveBillingDefault(defaultCode, metadata.contextVersion); message.success(t('billing.saved')); await load() }
    catch (ex) { message.error(ex instanceof Error ? ex.message : t('billing.saveFailed')) }
    finally { submitting.current = false; setSaving(false) }
  }
  const guidance = <HelpPopover title={t('billing.title')} ariaLabel={t('billing.help')} content={[
    { tone: 'info', body: t('billing.scopeHint') }, { tone: 'warn', body: t('billing.safetyHint') },
  ]} />
  if (loading && !metadata) return <div className="billing-config__loading"><Spin /></div>
  if (error || !metadata) return <div className="content-area"><Alert type="error" showIcon message={t('billing.loadFailed')} action={<Button onClick={() => { void load() }}>{t('billing.retry')}</Button>} /></div>
  return <div className="content-area billing-config">
    {editing ? <>
      <div className="billing-config__header"><div className="billing-config__gradient" /><div className="billing-config__heading">
        <Button type="primary" icon={<ArrowLeftOutlined aria-hidden="true" />} disabled={saving} onClick={() => setParams({ tab })}>{t('billing.back')}</Button>
        <h2>{t(create ? 'billing.add' : 'billing.edit')} · {t(tab === 'currencies' ? 'billing.currency' : 'billing.territory')}</h2>{guidance}
      </div></div>
      {!create && !record ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('billing.notFound')} /> : <Form form={form} layout="vertical">
        <div className="billing-config__section"><div className="billing-config__section-title"><span className="billing-config__icon"><GlobalOutlined aria-hidden="true" /></span>{t('billing.metadata')}<span className="billing-config__divider" /></div>
          <div className="billing-config__fields">
            <Form.Item name="code" label={t('billing.code')} rules={[{ required: true }, { pattern: tab === 'currencies' ? /^[A-Z]{3}$/ : /^[A-Z]{2}$/ }]}><Input maxLength={tab === 'currencies' ? 3 : 2} disabled={!create || !canEdit} /></Form.Item>
            <Form.Item name="nameZh" label={t('billing.nameZh')} rules={[{ required: true }, { max: 64 }]}><Input disabled={!canEdit} /></Form.Item>
            <Form.Item name="nameEn" label={t('billing.nameEn')} rules={[{ required: true }, { max: 64 }]}><Input disabled={!canEdit} /></Form.Item>
            {tab === 'currencies' ? <>
              <Form.Item name="symbol" label={t('billing.symbol')} rules={[{ required: true }, { max: 16 }]}><Input disabled={!canEdit} /></Form.Item>
              <Form.Item name="minorUnit" label={t('billing.minorUnit')} rules={[{ required: true }]}><InputNumber min={0} max={3} precision={0} disabled={!create || !canEdit} style={{ width: '100%' }} /></Form.Item>
            </> : <>
              <Form.Item name="countryCode" label={t('billing.sovereignty')} rules={[{ required: true }, { pattern: /^[A-Z]{2}$/ }]}><Input maxLength={2} disabled={!create || !canEdit} /></Form.Item>
              <Form.Item name="currencyCode" label={t('billing.currency')} rules={[{ required: true }]}><Select options={currencies.map(c => ({ value: c.currencyCode, label: `${c.currencyCode} · ${c.nameZh}` }))} disabled={!create || !canEdit} /></Form.Item>
            </>}
            <Form.Item name="enabled" label={t('billing.enabled')} valuePropName="checked"><Switch disabled={!canEdit} /></Form.Item>
          </div>
        </div>
      </Form>}
      <div className="form-footer"><Button disabled={saving} onClick={() => setParams({ tab })}>{t('billing.cancel')}</Button><Button type="primary" icon={<SaveOutlined aria-hidden="true" />} loading={saving} disabled={!canEdit || (!create && !record)} onClick={() => { void handleSave() }}>{t('billing.save')}</Button></div>
    </> : <>
      {/* 页头对齐算法库：橙色渐变条 + 图标标题 + 一句范围说明，取代原来的裸 h2 */}
      <div className="billing-config__header">
        <div className="billing-config__gradient" />
        <div className="billing-config__heading billing-config__heading--stack">
          <div className="billing-config__title"><h2><GlobalOutlined aria-hidden="true" />{t('billing.title')}</h2>{guidance}</div>
          <p className="billing-config__desc">{t('billing.scopeHint')}</p>
        </div>
      </div>
      <Alert type="info" showIcon message={t('billing.safetyHint')} description={`${t('billing.mode')}: ${metadata.moneyMode}`} />
      <Tabs activeKey={tab} onChange={key => { setFilter(''); setKeyword(''); setPage(1); setParams({ tab: key }) }} items={[
        { key: 'territories', label: t('billing.territory') }, { key: 'currencies', label: t('billing.currency') }, { key: 'default', label: t('billing.systemDefault') },
      ]} />
      {tab === 'default' ? <div className="billing-config__section"><Form layout="vertical"><Form.Item label={t('billing.systemDefault')}><Select value={defaultCode} options={territories.filter(t => t.enabled && currencies.some(c => c.currencyCode === t.currencyCode && c.enabled)).map(c => ({ value: c.territoryCode, label: `${t(c.nameKey, c.nameZh)} · ${c.currencyCode}` }))} onChange={setDefaultCode} disabled={!canEdit || saving} /></Form.Item></Form>
        <div className="form-footer"><Button type="primary" icon={<SaveOutlined aria-hidden="true" />} onClick={() => { void handleSaveDefault() }} disabled={!canEdit} loading={saving}>{t('billing.save')}</Button></div>
      </div> : <>
        <div className="search-section"><div className="search-grid"><div className="search-item"><label>{t('billing.search')}</label><Input value={keyword} onChange={e => setKeyword(e.target.value)} /></div><div className="search-actions"><Button type="primary" icon={<SearchOutlined aria-hidden="true" />} onClick={() => { setFilter(keyword); setPage(1) }}>{t('billing.search')}</Button><Button icon={<ReloadOutlined aria-hidden="true" />} onClick={() => { setKeyword(''); setFilter(''); setPage(1) }}>{t('billing.reset')}</Button></div></div></div>
        <div className="action-section"><Space><Button icon={<ReloadOutlined aria-hidden="true" />} onClick={() => { void load() }}>{t('billing.refresh')}</Button>{canEdit && <Button type="primary" icon={<PlusOutlined aria-hidden="true" />} onClick={() => setParams({ tab, add: '1' })}>{t('billing.add')}</Button>}{configComponent}</Space></div>
        <Table<ConfigRow> rowKey="code" columns={applyConfig(columns) as ColumnsType<ConfigRow>} dataSource={filtered} loading={loading} scroll={{ x: 1000 }} pagination={{ current: page, pageSize, showSizeChanger: true, showQuickJumper: true, showTotal: count => t('billing.total', { count }), onChange: (next, size) => { setPage(size !== pageSize ? 1 : next); setPageSize(size) } }} />
      </>}
    </>}
  </div>
}
