/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購訂單詳情 — 只读（商家中台批次 3C）
 * <p>不做成 Modal：交易记录要能被复制单号、截图、贴进工单，弹窗一改就丢上下文。
 * <p>本页没有任何写操作按钮：订单金额的修改只能由交易侧发生，平台这边给一个编辑入口
 * 就等于允许人工改账。
 */
import { useCallback, useEffect, useState } from 'react'
import { Space, Spin, Tag, Typography, message } from 'antd'
import { FileTextOutlined, PayCircleOutlined, BarcodeOutlined } from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import BrandTag from '@/components/BrandTag'
import { FieldRow, FormCard, FormPageHeader } from './components/shared'
import { GB_ACTIVITY_TYPES, GB_ORDER_STATUS, fetchGroupbuyOrder } from '@/api/groupbuyOrder'
import type { GroupbuyOrderRecord } from '@/api/groupbuyOrder'

export default function GroupbuyOrderDetailPage() {
  const { t } = useTranslation('groupbuyAdmin')
  const [searchParams] = useSearchParams()
  const id = Number(searchParams.get('id'))
  const [loading, setLoading] = useState(true)
  const [record, setRecord] = useState<GroupbuyOrderRecord | null>(null)

  const loadData = useCallback(async () => {
    if (!id) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      setRecord(await fetchGroupbuyOrder(id))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [id, t])

  useEffect(() => { void loadData() }, [loadData])

  const money = (val?: number) => Number(val ?? 0).toFixed(2)
  const status = GB_ORDER_STATUS.find(item => item.value === record?.orderStatus)
  const activity = GB_ACTIVITY_TYPES.find(item => item.value === record?.activityType)

  if (loading) {
    return <div className="content-area" style={{ padding: 60, textAlign: 'center' }}><Spin /></div>
  }
  if (!record) {
    // 直接给一句取不到记录，而不是渲染一张空壳详情：id 不合法与订单不存在要分开看
    return <div className="content-area"><Typography.Text type="danger">{t('detailMissing')}</Typography.Text></div>
  }

  return (
    <div className="content-area">
      <FormPageHeader
        title={
          <Space size={8}>
            <span>{t('orderDetailTitle')}</span>
            <Tag color="blue">{record.orderNo}</Tag>
            {status && <Tag>{t(status.labelKey)}</Tag>}
          </Space>
        }
        extra={<span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('readonlyHint')}</span>}
      />

      <FormCard icon={<FileTextOutlined />} title={t('cardOrderBase')} hint={t('snapshotHint')}>
        <FieldRow label={t('colOrderNo')} value={record.orderNo} />
        <FieldRow label={t('colOrderStatus')} value={status ? t(status.labelKey) : '-'} />
        <FieldRow label={t('colActivityType')} value={activity ? t(activity.labelKey) : '-'} />
        <FieldRow label={t('colGroups')} value={record.groupName || '-'} />
        <FieldRow
          label={t('colBrand')}
          value={record.brand ? <BrandTag value={record.brand} /> : '-'}
        />
        <FieldRow label={t('colProductName')} value={record.productName || '-'} />
        <FieldRow label={t('colProductCode')} value={record.productCode || '-'} />
        <FieldRow label={t('colProductType')} value={record.productType || '-'} />
        <FieldRow label={t('colProductCategory')} value={record.categoryName || '-'} />
        <FieldRow label={t('colSalePlatform')} value={record.salePlatform || '-'} />
        <FieldRow label={t('colPayChannel')} value={record.payChannel || '-'} />
        <FieldRow label={t('colUserNickname')} value={record.userNickname || '-'} />
        <FieldRow label={t('colUserPhone')} value={record.userPhone || '-'} />
        <FieldRow label={t('colOrderedAt')} value={record.orderedAt || '-'} />
        <FieldRow label={t('colFinishedAt')} value={record.finishedAt || '-'} />
      </FormCard>

      <FormCard icon={<PayCircleOutlined />} title={t('cardOrderAmount')}>
        <FieldRow label={t('colGoodsAmount')} value={money(record.goodsAmount)} />
        <FieldRow label={t('colOrderAmount')} value={money(record.orderAmount)} />
        <FieldRow label={t('colPointsDeduct')} value={record.pointsDeduct ?? 0} />
        <FieldRow label={t('colPointsAmount')} value={money(record.pointsAmount)} />
        <FieldRow label={t('colPlatformSubsidy')} value={money(record.platformSubsidy)} />
        <FieldRow label={t('colUserPaid')} value={money(record.userPaid)} />
      </FormCard>

      <FormCard
        icon={<BarcodeOutlined />}
        title={t('cardOrderCodes')}
        hint={t('codeCountHint', { count: record.verifyCodes?.length ?? 0 })}
      >
        {record.verifyCodes?.length ? (
          <Space size={[8, 8]} wrap>
            {record.verifyCodes.map(code => <Tag key={code}>{code}</Tag>)}
          </Space>
        ) : <span style={{ color: 'var(--text-3)' }}>{t('noVerifyCodes')}</span>}
      </FormCard>
    </div>
  )
}
