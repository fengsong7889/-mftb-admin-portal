/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家意見詳情（商家中台系统 · 商戶集團管理）——只读视图
 * 模块划分：反饋信息 + 處理信息（自主提炼，非照搬源系统平铺布局）。
 * 数据按 id 从 /api/merchant-feedbacks/{id} 取，处理人/处理时间由服务端在标记时写入。
 */
import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Space, Spin, Tag, message } from 'antd'
import { ArrowLeftOutlined, CommentOutlined, CheckCircleOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import BrandTag from '@/components/BrandTag'
import { formatBizChannel } from '@/constants/bizChannel'
import type { MerchantFeedbackItem } from '@/api/merchantFeedback'
import {
  FEEDBACK_LOGIN_PORT_LABEL_KEY,
  FEEDBACK_STATUS,
  FEEDBACK_STATUS_LABEL_KEY,
  fetchMerchantFeedback,
  markMerchantFeedbackHandled,
} from '@/api/merchantFeedback'

/** 只读字段行 */
function FieldRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-3)' }}>
      <span style={{ fontSize: 13, color: 'var(--text-3)', textAlign: 'right' }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--text-1)' }}>{value ?? '-'}</span>
    </div>
  )
}

export default function MerchantFeedbackDetail() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const id = Number(searchParams.get('id'))
  const [record, setRecord] = useState<MerchantFeedbackItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const loadRecord = useCallback(async () => {
    if (!id) {
      setLoading(false)
      setFailed(true)
      return
    }
    setLoading(true)
    try {
      setRecord(await fetchMerchantFeedback(id))
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadRecord()
  }, [loadRecord])

  const handleBack = () => navigate('/merchant-feedback-list')

  const handleMarkHandled = async () => {
    if (!record) return
    try {
      setRecord(await markMerchantFeedbackHandled(record.id))
      message.success(t('markedHandled'))
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operateFailed'))
    }
  }

  const cardStyle = {
    border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
    padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
  }

  const status = record?.status
  const statusLabel = status ? t(FEEDBACK_STATUS_LABEL_KEY[status] ?? '') : ''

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
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('feedbackDetailTitle')}</h2>
            {status ? <Tag color={status === FEEDBACK_STATUS.HANDLED ? 'green' : 'orange'}>{statusLabel}</Tag> : null}
          </div>
        </div>
      </div>

      {failed && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('common:queryFailed')}
          description={t('feedbackDetailNotFound')}
          action={<Button size="small" onClick={handleBack}>{t('common:back')}</Button>}
        />
      )}

      {loading && !record && (
        <div style={{ padding: '48px 0', textAlign: 'center' }}>
          <Spin />
        </div>
      )}

      {record && (
        <>
          {/* 反饋信息 */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <div style={{
                width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <CommentOutlined style={{ fontSize: 14, color: 'var(--info)' }} />
              </div>
              <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('cardFeedbackInfo')}</span>
              <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
            </div>
            <FieldRow label={t('colGroupId')} value={record.groupCode || '-'} />
            <FieldRow label={t('colGroupName')} value={record.groupName || '-'} />
            <FieldRow label={t('colStoreId')} value={record.storeCode || '-'} />
            <FieldRow label={t('colStoreName')} value={record.storeName || '-'} />
            <FieldRow
              label={t('colBelongBrand')}
              value={record.brand
                ? (
                    <Space size={4} wrap>
                      {record.brand.split(',').map(s => s.trim()).filter(Boolean).map(b => <BrandTag key={b} value={b} />)}
                    </Space>
                  )
                : '-'}
            />
            <FieldRow label={t('colBizType')} value={record.bizType ? formatBizChannel(record.bizType) : '-'} />
            <FieldRow label={t('colIssueType')} value={record.issueType || '-'} />
            <FieldRow label={t('colIssueDesc')} value={record.description || '-'} />
            <FieldRow
              label={t('colLoginPort')}
              value={record.loginPort ? t(FEEDBACK_LOGIN_PORT_LABEL_KEY[record.loginPort] ?? '') || '-' : '-'}
            />
            <FieldRow label={t('colAppVersion')} value={record.appVersion || '-'} />
            <FieldRow label={t('colContact')} value={record.contactName || '-'} />
            <FieldRow label={t('colUserPhone')} value={record.userPhone || '-'} />
            <FieldRow label={t('colFeedbackAt')} value={record.feedbackAt || '-'} />
          </div>

          {/* 處理信息 */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <div style={{
                width: 28, height: 28, borderRadius: 6, background: 'var(--success-soft)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <CheckCircleOutlined style={{ fontSize: 14, color: 'var(--success)' }} />
              </div>
              <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('cardHandleInfo')}</span>
              <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
            </div>
            <FieldRow label={t('colStatus')} value={statusLabel || '-'} />
            <FieldRow label={t('colHandledBy')} value={record.handledBy || '-'} />
            <FieldRow label={t('colHandledAt')} value={record.handledAt || '-'} />
          </div>
        </>
      )}

      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:back')}</Button>
        {record?.status === FEEDBACK_STATUS.PENDING && (
          <Button type="primary" icon={<CheckCircleOutlined />} loading={loading} onClick={() => { void handleMarkHandled() }}>
            {t('markHandled')}
          </Button>
        )}
      </div>
    </div>
  )
}
