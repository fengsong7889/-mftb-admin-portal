/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家入駐跟進独立表单页（商家中台系统 · 商戶集團管理）
 * 依 form-page-style 规范：页面头部 + 模块卡片 + .form-footer；禁用 Modal 编辑。
 * 提交写 settle_remark / settle_operator / settle_at（接口 /api/merchant-settlements/{id}/follow）。
 */
import { useEffect, useState } from 'react'
import { Button, Form, Input, message } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, CommentOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { MerchantSettlementItem } from '@/api/merchantSettlement'
import { followSettlement } from '@/api/merchantSettlement'

/** 只读字段行 */
function FieldRow({ label, value }: { label: string; value: React.ReactNode }) {
  const { t } = useTranslation('merchantGroup')
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-3)' }}>
      <span style={{ fontSize: 13, color: 'var(--text-3)', textAlign: 'right' }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--text-1)' }}>{value ?? t('dash')}</span>
    </div>
  )
}

export default function MerchantSettleFollowPage() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const storeId = Number(searchParams.get('storeId'))
  const [form] = Form.useForm<{ remark: string }>()
  const [loading, setLoading] = useState(false)
  const [record, setRecord] = useState<MerchantSettlementItem | null>(
    (window.history.state?.usr?.record as MerchantSettlementItem | null) ?? null,
  )

  useEffect(() => {
    if (!storeId) {
      message.error(t('missingStoreId'))
      navigate('/merchant-settle-list')
    }
  }, [storeId, navigate, t])

  useEffect(() => {
    if (record?.remark) {
      form.setFieldValue('remark', record.remark)
    }
  }, [record, form])

  const handleBack = () => navigate('/merchant-settle-list')

  const handleSubmit = async () => {
    const values = await form.validateFields()
    setLoading(true)
    try {
      const saved = await followSettlement(storeId, values.remark.trim())
      setRecord(saved)
      message.success(t('followSaved'))
      navigate('/merchant-settle-list')
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : t('common:operationFailed'))
    } finally {
      setLoading(false)
    }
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
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('followUpTitle')}</h2>
          </div>
        </div>
      </div>

      {/* 門店信息（只读） */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <div style={{
            width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <CommentOutlined style={{ fontSize: 14, color: 'var(--info)' }} />
          </div>
          <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('cardStoreInfo')}</span>
          <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
        </div>
        <FieldRow label={t('colStoreName')} value={record?.storeName} />
        <FieldRow label={t('colGroupId')} value={record?.groupCode} />
        <FieldRow label={t('colGroupName')} value={record?.groupName} />
        <FieldRow label={t('colContact')} value={record?.contact} />
        <FieldRow label={t('colContactPhone')} value={record?.contactPhone} />
        <FieldRow label={t('colStoreAddress')} value={record?.address} />
      </div>

      <Form form={form} layout="vertical">
        {/* 跟進記錄 */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <div style={{
              width: 28, height: 28, borderRadius: 6, background: 'var(--success-soft)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <SaveOutlined style={{ fontSize: 14, color: 'var(--success)' }} />
            </div>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('followRecordCard')}</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border-3)', marginLeft: 8 }} />
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('followRecordHint')}</span>
          </div>
          <Form.Item
            name="remark"
            label={t('colRemark')}
            rules={[
              { required: true, message: t('followRemarkRequired') },
              { max: 255, message: t('followRemarkMax') },
            ]}
          >
            <Input.TextArea placeholder={t('followRemarkPlaceholder')} rows={4} maxLength={255} showCount />
          </Form.Item>
        </div>
      </Form>

      {/* 底部操作 */}
      <div className="form-footer">
        <Button onClick={handleBack}>{t('common:cancel')}</Button>
        <Button type="primary" icon={<SaveOutlined />} onClick={handleSubmit} loading={loading}>
          {t('common:save')}
        </Button>
      </div>
    </div>
  )
}
