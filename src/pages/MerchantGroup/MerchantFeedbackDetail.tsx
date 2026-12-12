/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家意見詳情（商家中台系统 · 商戶集團管理）——只读视图
 * 模块划分：反饋信息 + 處理信息（自主提炼，非照搬源系统平铺布局）。第一阶段使用 Mock 数据。
 */
import { useState } from 'react'
import { Button, Tag, message } from 'antd'
import { ArrowLeftOutlined, CommentOutlined, CheckCircleOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import type { FeedbackMockItem } from './mockData'
import { MOCK_FEEDBACKS, FEEDBACK_STATUS_TEXT } from './mockData'
import { useTranslation } from 'react-i18next'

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
  const record = (window.history.state?.usr?.record as FeedbackMockItem | undefined)
    ?? MOCK_FEEDBACKS.find(item => item.id === id)
    ?? MOCK_FEEDBACKS[0]

  const [status, setStatus] = useState<FeedbackMockItem['status']>(record.status)
  const [handledBy, setHandledBy] = useState<string | undefined>(record.handledBy)
  const [handledAt, setHandledAt] = useState<string | undefined>(record.handledAt)

  const handleBack = () => navigate('/merchant-feedback-list')

  const handleMarkHandled = () => {
    setStatus('handled')
    setHandledBy('當前運營')
    setHandledAt(dayjs().format('YYYY-MM-DD HH:mm:ss'))
    message.success(t('markedHandledMock'))
  }

  const cardStyle = {
    border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)',
    padding: '20px 24px', marginBottom: 16, boxShadow: 'var(--shadow-card-soft)',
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
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('feedbackDetailTitle')}</h2>
            <Tag color={status === 'handled' ? 'green' : 'orange'}>{FEEDBACK_STATUS_TEXT[status]}</Tag>
          </div>
        </div>
      </div>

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
        <FieldRow label={t('colGroupId')} value={record.groupCode} />
        <FieldRow label={t('colGroupName')} value={record.groupName} />
        <FieldRow label={t('colStoreId')} value={record.storeCode} />
        <FieldRow label={t('colStoreName')} value={record.storeName} />
        <FieldRow label={t('colBelongBrand')} value={record.brand} />
        <FieldRow label={t('colBizType')} value={record.bizType} />
        <FieldRow label={t('colIssueType')} value={record.issueType} />
        <FieldRow label={t('colIssueDesc')} value={record.description} />
        <FieldRow label={t('colLoginPort')} value={record.loginPort} />
        <FieldRow label={t('colAppVersion')} value={record.appVersion} />
        <FieldRow label={t('colContact')} value={record.contactName} />
        <FieldRow label={t('colUserPhone')} value={record.userPhone} />
        <FieldRow label={t('colFeedbackAt')} value={record.feedbackAt} />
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
        <FieldRow label={t('colStatus')} value={FEEDBACK_STATUS_TEXT[status]} />
        <FieldRow label={t('colHandledBy')} value={handledBy ?? '-'} />
        <FieldRow label={t('colHandledAt')} value={handledAt ?? '-'} />
      </div>

      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:back')}</Button>
        {status === 'pending' && (
          <Button type="primary" icon={<CheckCircleOutlined />} onClick={handleMarkHandled}>{t('markHandled')}</Button>
        )}
      </div>
    </div>
  )
}
