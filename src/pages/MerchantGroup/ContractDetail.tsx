/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 合同详情（商家中台系统 · 商戶集團管理）——只读台账视图
 * 模块划分：合同基礎信息 + 結算與對賬 + 佣金與審核 + 歷史活動 + 審核記錄。
 * 列表行操作「歷史活動」「審核記錄」带 section 参数进入对应模块；数据来自 /api/merchant-contracts/{id}。
 */
import { useEffect, useState } from 'react'
import { Button, Tag, Spin, message } from 'antd'
import {
  ArrowLeftOutlined, FileTextOutlined, AccountBookOutlined, AuditOutlined, HistoryOutlined,
} from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { MerchantContractItem } from '@/api/merchantContract'
import { CONTRACT_STATUS, CONTRACT_STATUS_TEXT, fetchMerchantContract } from '@/api/merchantContract'
import { useTranslation } from 'react-i18next'

const STATUS_TAG_COLOR: Record<number, string> = {
  [CONTRACT_STATUS.ACTIVE]: 'green',
  [CONTRACT_STATUS.EXPIRED]: 'default',
  [CONTRACT_STATUS.TERMINATED]: 'red',
}

/** 只读字段行 */
function FieldRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-3)' }}>
      <span style={{ fontSize: 13, color: 'var(--text-3)', textAlign: 'right' }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--text-1)' }}>{value ?? '-'}</span>
    </div>
  )
}

/** 模块卡片标题行 */
function CardTitle({ icon, iconBg, iconColor, title }: {
  icon: React.ReactNode
  iconBg: string
  iconColor: string
  title: string
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
      <div style={{
        width: 28, height: 28, borderRadius: 6, background: iconBg,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <span style={{ fontSize: 14, color: iconColor, display: 'flex' }}>{icon}</span>
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{title}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
    </div>
  )
}

export default function ContractDetail() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const id = Number(searchParams.get('id'))
  const section = searchParams.get('section')
  const [loading, setLoading] = useState(true)
  const [record, setRecord] = useState<MerchantContractItem | null>(null)

  const handleBack = () => navigate('/contract-list')

  useEffect(() => {
    if (!id) {
      message.error(t('missingContractId'))
      navigate('/contract-list')
      return
    }
    let cancelled = false
    setLoading(true)
    fetchMerchantContract(id)
      .then((res) => {
        if (!cancelled) setRecord(res)
      })
      .catch((err: unknown) => {
        if (!cancelled) message.error(err instanceof Error ? err.message : '查詢失敗')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [id, navigate])

  // 列表行操作「歷史活動」「審核記錄」进入后滚动到对应模块
  useEffect(() => {
    if (!section || !record) return
    const el = document.getElementById(`contract-${section}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [section, record])

  const cardStyle = {
    border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
    padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
  }

  if (loading) {
    return (
      <div className="content-area" style={{ display: 'flex', justifyContent: 'center', padding: '80px 0' }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!record) {
    return (
      <div className="content-area">
        <Button icon={<ArrowLeftOutlined />} onClick={handleBack}>{t('common:back')}</Button>
      </div>
    )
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
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('contractDetailTitle')}</h2>
            <Tag color={STATUS_TAG_COLOR[record.status]}>{CONTRACT_STATUS_TEXT[record.status] ?? '-'}</Tag>
          </div>
        </div>
      </div>

      {/* 合同基礎信息 */}
      <div style={cardStyle}>
        <CardTitle icon={<FileTextOutlined />} iconBg="var(--info-soft)" iconColor="var(--info)" title={t('cardContractBasic')} />
        <FieldRow label={t('colContractNo')} value={record.contractNo} />
        <FieldRow label={t('colGroupName')} value={record.groupName} />
        <FieldRow label={t('colStoreName')} value={record.storeName ?? t('groupLevelContract')} />
        <FieldRow label={t('colBelongBrand')} value={record.brand} />
        <FieldRow label={t('colBizType')} value={record.bizType} />
        <FieldRow label={t('colContractPeriod')} value={`${record.periodStart ?? '-'} ~ ${record.periodEnd ?? '-'}`} />
      </div>

      {/* 結算與對賬 */}
      <div style={cardStyle}>
        <CardTitle icon={<AccountBookOutlined />} iconBg="var(--brand-soft)" iconColor="var(--brand)" title={t('cardSettlement')} />
        <FieldRow label={t('colSettlementMethod')} value={record.settlement} />
        <FieldRow label={t('colCurrency')} value={record.currency} />
        <FieldRow label={t('colReconcileCycle')} value={record.reconcileCycle} />
        <FieldRow label={t('lastUpdate')} value={record.updatedBy ? `${record.updatedBy} · ${record.updatedAt ?? '-'}` : record.updatedAt} />
      </div>

      {/* 佣金與審核 */}
      <div style={cardStyle}>
        <CardTitle icon={<AuditOutlined />} iconBg="var(--success-soft)" iconColor="var(--success)" title={t('cardCommissionAudit')} />
        <FieldRow label={t('colCommissionPlan')} value={record.commissionPlan} />
        <FieldRow label={t('colUseTemplate')} value={record.useTemplate ? '是' : '否'} />
        <FieldRow label={t('colAuditNode')} value={record.auditNode} />
      </div>

      {/* 歷史活動 */}
      <div id="contract-history" style={cardStyle}>
        <CardTitle icon={<HistoryOutlined />} iconBg="var(--purple-soft)" iconColor="var(--purple)" title={t('cardHistory')} />
        {(record.history ?? []).length === 0 && (
          <div style={{ fontSize: 13, color: 'var(--text-3)' }}>{t('noHistory')}</div>
        )}
        {(record.history ?? []).map(item => (
          <div key={item.id} style={{
            display: 'grid', gridTemplateColumns: '170px 110px 1fr', gap: 12,
            padding: '8px 0', borderBottom: '1px solid var(--border-3)',
          }}>
            <span style={{ fontSize: 13, color: 'var(--text-3)' }}>{item.createdAt ?? '-'}</span>
            <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{item.actor ?? '-'}</span>
            <span style={{ fontSize: 13, color: 'var(--text-1)' }}>
              {item.action}
              {item.note && <span style={{ color: 'var(--text-3)' }}>（{item.note}）</span>}
            </span>
          </div>
        ))}
      </div>

      {/* 審核記錄 */}
      <div id="contract-audit" style={cardStyle}>
        <CardTitle icon={<AuditOutlined />} iconBg="var(--info-soft)" iconColor="var(--info)" title={t('cardAuditRecords')} />
        {(record.auditRecords ?? []).length === 0 && (
          <div style={{ fontSize: 13, color: 'var(--text-3)' }}>{t('noAuditRecords')}</div>
        )}
        {(record.auditRecords ?? []).map(item => (
          <div key={item.id} style={{
            display: 'grid', gridTemplateColumns: '170px 150px 110px 1fr', gap: 12,
            padding: '8px 0', borderBottom: '1px solid var(--border-3)',
          }}>
            <span style={{ fontSize: 13, color: 'var(--text-3)' }}>{item.createdAt ?? '-'}</span>
            <span style={{ fontSize: 13, color: 'var(--text-1)' }}>{item.node}</span>
            <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{item.auditor ?? '-'}</span>
            <span style={{ fontSize: 13, color: 'var(--text-1)' }}>{item.result ?? '-'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
