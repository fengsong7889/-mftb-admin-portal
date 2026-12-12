/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 新增合同独立表单页（商家中台系统 · 商戶集團管理）
 * 依 form-page-style 规范：页面头部 + 三个模块卡片（合同基礎信息 / 結算與對賬 / 佣金與審核）+ .form-footer。
 * 已接入后端 /api/merchant-contracts；合同编号由后端生成，審核流屬後續批次範圍。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, Select, Radio, DatePicker, Switch, message } from 'antd'
import {
  ArrowLeftOutlined, SaveOutlined, FileTextOutlined, AccountBookOutlined, AuditOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { fetchAllMerchantGroups } from '@/api/merchantGroup'
import type { StoreItem } from '@/api/store'
import { fetchStores } from '@/api/store'
import type { BrandItem } from '@/api/brand'
import { fetchBrands } from '@/api/brand'
import {
  CONTRACT_CURRENCY_OPTIONS, CONTRACT_SETTLEMENT_OPTIONS, CONTRACT_RECONCILE_OPTIONS,
  createMerchantContract,
} from '@/api/merchantContract'
import { useTranslation } from 'react-i18next'

const { RangePicker } = DatePicker

/** 業務類型（多选，提交时以「、」连接） */
const BIZ_TYPE_OPTIONS = [
  { labelKey: 'bizFoodDelivery', value: '美食外送' },
  { labelKey: 'bizSupermarket', value: '超市百貨' },
  { labelKey: 'bizGroupBuy', value: '團購到店' },
]

/** 審核節點（本期台账仅登记节点，不做审核流） */
const AUDIT_NODE_OPTIONS = [
  { labelKey: 'auditNodeOps', value: '運營主管審核' },
  { labelKey: 'auditNodeFinance', value: '財務覆核' },
  { labelKey: 'auditNodeArchived', value: '已歸檔' },
]

interface ContractFormValues {
  groupId?: number
  storeId?: number
  brand?: string
  bizTypes?: string[]
  period?: [Dayjs | null, Dayjs | null] | null
  settlement?: string
  currency?: string
  reconcileCycle?: string
  commissionPlan?: string
  useTemplate?: boolean
  auditNode?: string
}

export default function ContractFormPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm<ContractFormValues>()
  const [loading, setLoading] = useState(false)
  const [groups, setGroups] = useState<MerchantGroupItem[]>([])
  const [stores, setStores] = useState<StoreItem[]>([])
  const [brands, setBrands] = useState<BrandItem[]>([])

  const groupId = Form.useWatch('groupId', form)

  // 集团下拉 + 品牌下拉
  useEffect(() => {
    fetchAllMerchantGroups().then(setGroups).catch(() => message.error(t('loadGroupsFailed')))
    fetchBrands({ page: 1, size: 200 }).then(res => setBrands(res.records || [])).catch(() => message.error(t('loadBrandsFailed')))
  }, [])

  // 门店下拉跟随所选集团（门店必须属于所选集团，后端会二次校验）
  useEffect(() => {
    if (!groupId) {
      setStores([])
      form.setFieldValue('storeId', undefined)
      return
    }
    fetchStores({ page: 1, size: 200, groupId })
      .then(res => setStores(res.records || []))
      .catch(() => message.error(t('loadStoresFailed')))
  }, [groupId, form])

  const handleBack = () => navigate('/contract-list')

  const handleSubmit = async () => {
    const values = await form.validateFields()
    const range = values.period
    if (!range || !range[0] || !range[1]) {
      message.error(t('contractPeriodRequired'))
      return
    }
    setLoading(true)
    try {
      await createMerchantContract({
        groupId: values.groupId as number,
        storeId: values.storeId ?? null,
        brand: values.brand,
        bizType: (values.bizTypes ?? []).join('、'),
        settlement: values.settlement,
        currency: values.currency,
        reconcileCycle: values.reconcileCycle,
        commissionPlan: values.commissionPlan?.trim() || undefined,
        useTemplate: Boolean(values.useTemplate),
        auditNode: values.auditNode,
        periodStart: dayjs(range[0]).format('YYYY-MM-DD'),
        periodEnd: dayjs(range[1]).format('YYYY-MM-DD'),
      })
      message.success(t('addContractSuccessNote'))
      navigate('/contract-list')
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error(err instanceof Error ? err.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
  }

  const cardStyle = {
    border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
    padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
  }

  const cardTitle = (icon: React.ReactNode, iconBg: string, iconColor: string, title: string, extra?: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
      <div style={{
        width: 28, height: 28, borderRadius: 6, background: iconBg,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: 14, color: iconColor, display: 'flex' }}>{icon}</span>
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{title}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
      {extra && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{extra}</span>}
    </div>
  )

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
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('addContract')}</h2>
          </div>
        </div>
      </div>

      <Form form={form} layout="vertical" initialValues={{ useTemplate: true, auditNode: '運營主管審核' }}>
        {/* 合同基礎信息 */}
        <div style={cardStyle}>
          {cardTitle(<FileTextOutlined />, 'var(--info-soft)', 'var(--info)', t('cardContractBasic'), t('contractNoAutoGen'))}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item label={t('colContractNo')}>
              <Input value={t('autoGenerated')} disabled />
            </Form.Item>
            <Form.Item
              name="groupId"
              label={t('colGroupName')}
              rules={[{ required: true, message: t('groupRequired') }]}
            >
              <Select
                placeholder={t('groupRequired')}
                showSearch
                optionFilterProp="label"
                options={groups.map(g => ({ label: `${g.groupCode} - ${g.groupName}`, value: g.id }))}
              />
            </Form.Item>
            <Form.Item name="storeId" label={t('colStoreName')} tooltip={t('storeOptionalTooltip')}>
              <Select
                placeholder={groupId ? t('storeOptionalPlaceholder') : t('selectGroupFirst')}
                allowClear
                disabled={!groupId}
                showSearch
                optionFilterProp="label"
                options={stores.map(s => ({ label: `${s.storeCode} - ${s.storeName}`, value: s.id }))}
              />
            </Form.Item>
            <Form.Item name="brand" label={t('colBelongBrand')}>
              <Select
                placeholder={t('brandPlaceholder')}
                allowClear
                options={brands.map(b => ({ label: b.brandName, value: b.brandCode }))}
              />
            </Form.Item>
            <Form.Item
              name="bizTypes"
              label={t('colBizType')}
              rules={[{ required: true, message: t('bizTypeRequired') }]}
            >
              <Select mode="multiple" placeholder={t('bizTypePlaceholder')} options={BIZ_TYPE_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
            </Form.Item>
            <Form.Item
              name="period"
              label={t('colContractPeriod')}
              rules={[{ required: true, message: t('contractPeriodRequired') }]}
            >
              <RangePicker format="YYYY-MM-DD" placeholder={[t('common:startDate'), t('common:endDate')]} style={{ width: '100%' }} />
            </Form.Item>
          </div>
        </div>

        {/* 結算與對賬 */}
        <div style={cardStyle}>
          {cardTitle(<AccountBookOutlined />, 'var(--brand-soft)', 'var(--brand)', t('cardSettlement'))}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item name="settlement" label={t('colSettlementMethod')} rules={[{ required: true, message: t('settlementPlaceholder') }]}>
              <Select placeholder={t('settlementPlaceholder')} options={CONTRACT_SETTLEMENT_OPTIONS} />
            </Form.Item>
            <Form.Item name="currency" label={t('colCurrency')} rules={[{ required: true, message: t('currencyPlaceholder') }]}>
              <Select placeholder={t('currencyPlaceholder')} options={CONTRACT_CURRENCY_OPTIONS} />
            </Form.Item>
            <Form.Item name="reconcileCycle" label={t('colReconcileCycle')} rules={[{ required: true, message: t('reconcileCycleRequired') }]}>
              <Select placeholder={t('reconcileCycleRequired')} options={CONTRACT_RECONCILE_OPTIONS} />
            </Form.Item>
          </div>
        </div>

        {/* 佣金與審核 */}
        <div style={cardStyle}>
          {cardTitle(<AuditOutlined />, 'var(--success-soft)', 'var(--success)', t('cardCommissionAudit'), t('commissionAuditLaterNote'))}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item name="commissionPlan" label={t('colCommissionPlan')}>
              <Input placeholder={t('commissionPlanPlaceholder')} maxLength={128} />
            </Form.Item>
            <Form.Item name="useTemplate" label={t('colUseTemplate')} valuePropName="checked">
              <Switch checkedChildren={t('yes')} unCheckedChildren={t('no')} />
            </Form.Item>
            <Form.Item name="auditNode" label={t('colAuditNode')}>
              <Radio.Group options={AUDIT_NODE_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
            </Form.Item>
          </div>
        </div>
      </Form>

      {/* 底部操作 */}
      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>{t('common:save')}</Button>
      </div>
    </div>
  )
}
