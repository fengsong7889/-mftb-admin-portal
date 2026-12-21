/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 集团新增 / 编辑独立表单页（商家中台系统 · 商戶集團管理）
 * 依 form-page-style 规范：页面头部 + 模块卡片 + .form-footer。
 * 來源渠道已随 374 迁移入库（biz_merchant_group.source_channel），随集团接口一并提交。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Form, Input, Select, Space, Spin, Switch, message } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, ShopOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { createMerchantGroup, updateMerchantGroup, fetchAllMerchantGroups } from '@/api/merchantGroup'
import { fetchBillingMetadata, fetchGroupBillingMarkets, saveGroupBillingMarkets, type GroupBillingView } from '@/api/billing'
import type { BillingMetadata } from '@mftb/contracts/money'
import { useAuth } from '@/contexts/AuthContext'
import HelpPopover from '@/components/HelpPopover'
import { useTranslation } from 'react-i18next'

/** 来源渠道选项（与后端白名单 platform/bd/invite 一致；文案按 labelKey 在使用处翻译） */
const SOURCE_CHANNEL_OPTIONS = [
  { labelKey: 'sourceChannelPlatform', value: 'platform' },
  { labelKey: 'sourceChannelBd', value: 'bd' },
  { labelKey: 'sourceChannelInvite', value: 'invite' },
]

/** 集团交易配置独立保存，不借集团基本信息接口覆盖全局映射或推进修订号。 */
function GroupBillingSettings({ groupCode }: { groupCode: string }) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('merchant-group-list:edit')
  const [view, setView] = useState<GroupBillingView | null>(null)
  const [metadata, setMetadata] = useState<BillingMetadata | null>(null)
  const [persistedKeys, setPersistedKeys] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const ticket = useRef(0)
  const submitting = useRef(false)
  const load = useCallback(async () => {
    const id = ++ticket.current
    setLoading(true)
    setError(false)
    try {
      const [markets, config] = await Promise.all([fetchGroupBillingMarkets(groupCode), fetchBillingMetadata()])
      if (id !== ticket.current) return
      setView(markets)
      setPersistedKeys(markets.markets.map(m => `${m.brand}:${m.territoryCode}`))
      setMetadata(config)
    } catch { if (id === ticket.current) { setView(null); setError(true) } }
    finally { if (id === ticket.current) setLoading(false) }
  }, [groupCode])
  const cancelLoad = useCallback(() => { ticket.current++ }, [])
  useEffect(() => { void load(); return cancelLoad }, [load, cancelLoad])
  const handleSave = async () => {
    if (submitting.current || !view || !canEdit) return
    if (view.markets.some(m => !m.brand || !m.territoryCode)) { message.warning(t('billing.groupHint')); return }
    submitting.current = true
    setSaving(true)
    try { await saveGroupBillingMarkets(groupCode, view); message.success(t('billing.saved')); await load() }
    catch (ex) { message.error(ex instanceof Error ? ex.message : t('billing.saveFailed')) }
    finally { submitting.current = false; setSaving(false) }
  }
  return <div className="detail-card">
    <h3>{t('billing.groupTitle')} <HelpPopover title={t('billing.groupTitle')} ariaLabel={t('billing.help')} content={t('billing.groupHint')} /></h3>
    {loading ? <Spin /> : error || !view || !metadata ? <Alert type="error" message={t('billing.loadFailed')} action={<Button onClick={() => { void load() }}>{t('billing.retry')}</Button>} /> : <>
      <Form layout="vertical"><Form.Item label={t('billing.systemDefault')}><Select value={view.defaultBillingTerritoryCode} disabled={!canEdit || saving}
        options={metadata.territories.filter(c => c.enabled && view.markets.some(m => m.enabled && m.territoryCode === c.territoryCode)).map(c => ({ value: c.territoryCode, label: `${t(c.nameKey, c.nameZh)} · ${c.currencyCode}` }))}
        onChange={value => setView({ ...view, defaultBillingTerritoryCode: value })} /></Form.Item></Form>
      {view.markets.map((market, index) => <Space key={`${index}-${market.version}`} style={{ display: 'flex', marginBottom: 12 }}>
        <Select aria-label={t('billing.brand')} value={market.brand || undefined} disabled={!canEdit || saving || persistedKeys.includes(`${market.brand}:${market.territoryCode}`)}
          options={view.brands.map(brand => ({ value: brand, label: brand }))} style={{ width: 180 }}
          onChange={brand => setView({ ...view, markets: view.markets.map((m, i) => i === index ? { ...m, brand } : m) })} />
        <Select aria-label={t('billing.territory')} value={market.territoryCode} disabled={!canEdit || saving || persistedKeys.includes(`${market.brand}:${market.territoryCode}`)}
          options={metadata.territories.map(c => ({ value: c.territoryCode, label: `${t(c.nameKey, c.nameZh)} · ${c.currencyCode}` }))} style={{ width: 240 }}
          onChange={territoryCode => setView({ ...view, markets: view.markets.map((m, i) => i === index ? { ...m, territoryCode } : m) })} />
        <Switch aria-label={t('billing.enabled')} checked={market.enabled} disabled={!canEdit || saving}
          onChange={enabled => setView({ ...view, markets: view.markets.map((m, i) => i === index ? { ...m, enabled } : m) })} />
      </Space>)}
      <Button disabled={!canEdit || saving || !view.brands.length} onClick={() => setView({ ...view, markets: [...view.markets, { brand: '', territoryCode: metadata.defaultTerritoryCode, enabled: false, version: 0 }] })}>{t('billing.addMarket')}</Button>
      <div className="form-footer"><Button type="primary" icon={<SaveOutlined />} disabled={!canEdit} loading={saving} onClick={() => { void handleSave() }}>{t('billing.saveMarkets')}</Button></div>
    </>}
  </div>
}

interface GroupFormValues {
  groupName: string
  loginAccount?: string
  sourceChannel?: string
}

export default function GroupFormPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')
  const isEdit = !!editId
  const [form] = Form.useForm<GroupFormValues>()
  const [loading, setLoading] = useState(false)
  const [groupCode, setGroupCode] = useState('')

  // 编辑模式优先复用列表记录；刷新后从有权限的集团列表恢复业务码，不把数字主键当业务码。
  useEffect(() => {
    const record = (window.history.state?.usr?.record ?? null) as MerchantGroupItem | null
    let active = true
    const applyRecord = (value: MerchantGroupItem) => {
      if (!active) return
      form.setFieldsValue({ groupName: value.groupName, loginAccount: value.loginAccount, sourceChannel: value.sourceChannel ?? undefined })
      setGroupCode(value.groupCode)
    }
    if (isEdit && record) applyRecord(record)
    else if (isEdit) void fetchAllMerchantGroups().then(records => {
      const value = records.find(item => String(item.id) === editId)
      if (value) applyRecord(value)
    }).catch(() => { /* 统一请求层处理错误；未知集团不渲染交易配置。 */ })
    return () => { active = false }
  }, [isEdit, editId, form])

  const handleBack = () => navigate('/merchant-group-list')

  const handleSubmit = async () => {
    const values = await form.validateFields()
    setLoading(true)
    try {
      const payload = {
        groupName: values.groupName,
        loginAccount: values.loginAccount,
        sourceChannel: values.sourceChannel ?? null,
      }
      if (isEdit && editId) {
        await updateMerchantGroup(Number(editId), payload)
        message.success(t('editSuccess'))
      } else {
        await createMerchantGroup(payload)
        message.success(t('addSuccess'))
      }
      navigate('/merchant-group-list')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('common:operationFailed')
      message.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="content-area">
      {/* 頁面頭部 */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
        borderRadius: 12, boxShadow: 'var(--shadow-card-soft)', overflow: 'hidden',
        border: '1px solid var(--card-outline)',
      }}>
        <div style={{
          height: 3,
          background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Button type="primary" icon={<ArrowLeftOutlined />} onClick={handleBack}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: 'var(--shadow-btn-hover)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}>{t('common:back')}</Button>
            <div style={{ width: 1, height: 20, background: 'var(--border-3)' }} />
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
              {isEdit ? t('editGroupTitle') : t('addGroupTitle')}
            </h2>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical">
        {/* 基礎信息 */}
        <div style={{
          border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
          padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
            <div style={{
              width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <ShopOutlined style={{ fontSize: 14, color: 'var(--info)' }} />
            </div>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('cardBasicInfo')}</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('groupIdAutoGenMsg')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item
              name="groupName"
              label={t('colGroupName')}
              rules={[
                { required: true, message: t('groupNamePlaceholder') },
                { max: 64, message: t('groupNameMaxMsg') },
              ]}
            >
              <Input placeholder={t('groupNamePlaceholder')} />
            </Form.Item>
            <Form.Item
              name="loginAccount"
              label={t('colLoginAccount')}
              rules={[{ max: 64, message: t('loginAccountMaxMsg') }]}
            >
              <Input placeholder={t('loginAccountPlaceholder')} />
            </Form.Item>
            <Form.Item name="sourceChannel" label={t('sourceChannel')} tooltip={t('sourceChannelTooltip')}>
              <Select placeholder={t('sourceChannelPlaceholder')} allowClear options={SOURCE_CHANNEL_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
            </Form.Item>
          </div>
        </div>
      </Form>

      {isEdit && groupCode && <GroupBillingSettings groupCode={groupCode} />}

      {/* 底部操作 */}
      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </div>
    </div>
  )
}
