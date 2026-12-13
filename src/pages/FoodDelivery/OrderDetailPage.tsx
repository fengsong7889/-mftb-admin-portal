/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 訂單詳情 / 退款處理經過（外賣到家系統）—— 只读视图
 * <p>同一个页面两种入口：?id= 打开订单详情，?orderNo= 按订单编号定位，?refundId= 打开退款单。
 * 台账页不允许改数据，所以这里没有任何写操作按钮。
 */
import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Space, Table, Tag, Timeline } from 'antd'
import type { TableColumnsType } from 'antd'
import { ProfileOutlined, ReconciliationOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FieldRow, FormCard, FormFooter, FormPageHeader } from './components/shared'
import { sumColumnWidths } from './components/sumColumnWidths'
import type { DeliveryOrderItem, DeliveryRefundItem } from '@/api/delivery'
import { AFTER_SALE_STATUS, DELIVERY_CHANNEL, ORDER_STATUS, fetchDeliveryOrder, fetchDeliveryOrders, fetchDeliveryRefund } from '@/api/delivery'

/** 处理经过表格列 */
const processColumns = (t: (key: string, opts?: Record<string, unknown>) => string): TableColumnsType<NonNullable<DeliveryRefundItem['processLog']>[number]> => [
  { title: t('colActor'), dataIndex: 'actor', key: 'actor', width: 140, render: (v: string) => v || '-' },
  { title: t('colAction'), dataIndex: 'action', key: 'action', width: 180, render: (v: string) => v || '-' },
  { title: t('colNote'), dataIndex: 'note', key: 'note', render: (v: string) => v || '-' },
  { title: t('colAt'), dataIndex: 'at', key: 'at', width: 180, render: (v: string) => v || '-' },
]

export default function OrderDetailPage({ channel = DELIVERY_CHANNEL.FOOD }: { channel?: number } = {}) {
  // 详情页与列表页同频道：跨频道取同一行会被后端按「不属于本频道」拒绝
  const viewPrefix = channel === DELIVERY_CHANNEL.MARKET ? 'supermarket' : 'delivery'
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const orderId = searchParams.get('id')
  const orderNo = searchParams.get('orderNo')
  const refundId = searchParams.get('refundId')
  const [order, setOrder] = useState<DeliveryOrderItem | null>(null)
  const [refund, setRefund] = useState<DeliveryRefundItem | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      if (refundId) {
        const data = await fetchDeliveryRefund(Number(refundId), channel)
        setRefund(data)
        if (data.orderId) setOrder(await fetchDeliveryOrder(data.orderId, channel))
        return
      }
      if (orderId) {
        setOrder(await fetchDeliveryOrder(Number(orderId), channel))
        return
      }
      if (orderNo) {
        // 台账页跳转只带编号：先按编号取列表命中一条再取详情，避免为了跳转再开一个专用端点
        const list = await fetchDeliveryOrders({ page: 1, size: 1, orderNo, channel })
        const hit = list.records?.[0]
        if (hit) setOrder(await fetchDeliveryOrder(hit.id, channel))
        else setFailed(true)
        return
      }
      setFailed(true)
    } catch {
      setFailed(true)
    }
  }, [orderId, orderNo, refundId])

  useEffect(() => { void load() }, [load])

  const money = (val: number | undefined) => Number(val ?? 0).toFixed(2)
  const yesNo = (val: number | undefined) => (val === 1 ? t('yes') : t('no'))

  return (
    <div className="content-area">
      <FormPageHeader title={refund ? t('refundDetailTitle') : t('orderDetailTitle')} />

      {failed && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('common:queryFailed')}
          description={t('detailNotFound')}
          action={<Button size="small" onClick={() => navigate(`/${viewPrefix}-order-list`)}>{t('common:back')}</Button>}
        />
      )}

      {order && (
        <FormCard icon={<ProfileOutlined style={{ fontSize: 14, color: 'var(--info)' }} />} title={t('cardOrderInfo')}>
          <FieldRow label={t('colOrderNo')} value={order.orderNo} />
          <FieldRow label={t('colOrderSeq')} value={order.orderSeq || '-'} />
          <FieldRow label={t('colGroupName')} value={`${order.groupName ?? '-'}（${order.groupCode ?? '-'}）`} />
          <FieldRow label={t('colStoreName')} value={`${order.storeName ?? '-'}（${order.storeCode ?? '-'}）`} />
          <FieldRow label={t('colBizType')} value={t(`channel${order.channel}`)} />
          <FieldRow label={t('colBrand')} value={order.brand || '-'} />
          <FieldRow label={t('colPreOrder')} value={yesNo(order.preOrder)} />
          <FieldRow label={t('colUserPhone')} value={order.userPhone || '-'} />
          <FieldRow
            label={t('colOrderStatus')}
            value={<Tag color={order.orderStatus === ORDER_STATUS.FINISHED ? 'green' : order.orderStatus === ORDER_STATUS.CANCELLED ? 'default' : 'processing'}>{t(`orderStatus${order.orderStatus}`)}</Tag>}
          />
          <FieldRow
            label={t('colAfterSaleStatus')}
            value={<Tag color={order.afterSaleStatus === AFTER_SALE_STATUS.REFUNDED ? 'red' : order.afterSaleStatus === AFTER_SALE_STATUS.REFUNDING ? 'orange' : 'default'}>{t(`afterSale${order.afterSaleStatus}`)}</Tag>}
          />
        </FormCard>
      )}

      {order && (
        <FormCard icon={<ReconciliationOutlined style={{ fontSize: 14, color: 'var(--success)' }} />} title={t('cardAmountInfo')}>
          <FieldRow label={t('colAmount')} value={money(order.amount)} />
          <FieldRow label={t('colMerchantDiscount')} value={money(order.merchantDiscount)} />
          <FieldRow label={t('colPlatformDiscount')} value={money(order.platformDiscount)} />
          <FieldRow label={t('colDeliveryFee')} value={money(order.deliveryFee)} />
          <FieldRow label={t('colFreeDeliveryFee')} value={money(order.freeDeliveryFee)} />
          <FieldRow label={t('colDeliveryMode')} value={order.deliveryMode ? t(`deliveryMode${order.deliveryMode}`) : '-'} />
          <FieldRow label={t('colDeliveryType')} value={order.deliveryType ? t(`deliveryType${order.deliveryType}`) : '-'} />
        </FormCard>
      )}

      {order && (
        <FormCard icon={<ProfileOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />} title={t('cardTimeline')}>
          <Timeline
            items={[
              { children: `${t('colOrderedAt')}：${order.orderedAt ?? '-'}` },
              { children: `${t('colAcceptedAt')}：${order.acceptedAt ?? '-'}` },
              {
                children: `${t('colReadyAt')}：${order.readyAt ?? '-'}${order.readyOvertimeMinutes ? `（${t('overtimeMinutes', { count: order.readyOvertimeMinutes })}）` : ''}`,
              },
              {
                children: `${t('colFinishedAt')}：${order.finishedAt ?? '-'}${order.finishOvertimeMinutes ? `（${t('overtimeMinutes', { count: order.finishOvertimeMinutes })}）` : ''}`,
              },
            ]}
          />
        </FormCard>
      )}

      {refund && (
        <FormCard icon={<ReconciliationOutlined style={{ fontSize: 14, color: 'var(--error)' }} />} title={t('cardRefundInfo')}>
          <FieldRow label={t('colRefundNo')} value={refund.refundNo} />
          <FieldRow label={t('colRefundType')} value={t(`refundType${refund.refundType}`)} />
          <FieldRow label={t('colRefundReason')} value={refund.refundReason || '-'} />
          <FieldRow label={t('colRefundAmount')} value={money(refund.refundAmount)} />
          <FieldRow
            label={t('colArrivalStatus')}
            value={<Tag color={refund.arrivalStatus === 2 ? 'green' : refund.arrivalStatus === 3 ? 'red' : 'processing'}>{t(`arrival${refund.arrivalStatus}`)}</Tag>}
          />
          <FieldRow label={t('colAppliedAt')} value={refund.appliedAt ?? '-'} />
          <FieldRow label={t('colFinishedAt')} value={refund.finishedAt ?? '-'} />
          {refund.processLog?.length ? (
            <div style={{ marginTop: 16 }}>
              <Table
                size="small"
                rowKey={(row, index) => `${row.at}-${index}`}
                columns={processColumns(t)}
                dataSource={refund.processLog}
                pagination={false}
                scroll={{ x: sumColumnWidths(processColumns(t)) }}
              />
            </div>
          ) : (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('noProcessLog')}</div>
          )}
        </FormCard>
      )}

      <FormFooter>
        <Space>
          <Button onClick={() => navigate(-1)}>{t('common:back')}</Button>
          {order && !refund && order.afterSaleStatus !== AFTER_SALE_STATUS.NONE && (
            <Button onClick={() => navigate(`/${viewPrefix}-refund-order?keyword=${encodeURIComponent(order.orderNo)}`)}>{t('viewRefund')}</Button>
          )}
        </Space>
      </FormFooter>
    </div>
  )
}
