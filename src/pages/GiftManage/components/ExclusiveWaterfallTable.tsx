/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Button, Modal, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import HelpPopover from '@/components/HelpPopover'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV, type ExportColumn } from '@/utils/exportCSV'
import {
  ORDER_STATUS_META,
  WATERFALL_STATUS_META,
  sumImpressions,
  type DemoOrder,
  type DemoOrderStatus,
  type ExclusivePathRow,
  type WaterfallStatus,
} from '../exclusiveGiftDemo'

interface ExclusiveWaterfallTableProps {
  rows: ExclusivePathRow[]
  /** 联盟商家展示「下单数量」与「转化率」列（下单数量可点击查看订单明细） */
  showOrders?: boolean
  /** 操作区左侧动作（导出等）；列配置固定在右侧 */
  actions?: ReactNode
}

/** 导出路径明细：导出当前范围全量而非当前分页；固定列不跟随列显隐，末列标注数据性质 */
export function exportPathRows(t: TFunction, filename: string, rows: ExclusivePathRow[], showOrders = false) {
  const total = sumImpressions(rows)
  const columns: ExportColumn[] = [
    { title: t('giftExclusive:path.title'), dataIndex: 'strategyName' },
    { title: 'ID', dataIndex: 'strategyCode' },
    {
      title: t('giftExclusive:path.status'),
      dataIndex: 'waterfallStatus',
      render: (value: WaterfallStatus | undefined) => (value ? t(WATERFALL_STATUS_META[value].labelKey) : '—'),
    },
    { title: t('giftExclusive:col.impressions'), dataIndex: 'impressions' },
    { title: t('giftExclusive:col.clicks'), dataIndex: 'clicks' },
    {
      title: t('giftExclusive:col.ctr'),
      dataIndex: 'impressions',
      render: (value: number, record: ExclusivePathRow) => (value > 0
        ? `${((record.clicks / value) * 100).toFixed(2)}%`
        : '—'),
    },
    ...(showOrders ? [
      {
        title: t('giftExclusive:path.conversion'),
        dataIndex: 'clicks',
        render: (value: number, record: ExclusivePathRow) => (value > 0
          ? `${((record.attributedOrders / value) * 100).toFixed(2)}%`
          : '—'),
      },
      { title: t('giftExclusive:path.orderCount'), dataIndex: 'attributedOrders' },
    ] : []),
    {
      title: t('giftExclusive:path.share'),
      dataIndex: 'impressions',
      render: (value: number) => (total > 0 ? `${((value / total) * 100).toFixed(1)}%` : '—'),
    },
    { title: t('giftExclusive:export.dataNature'), dataIndex: 'strategyCode', render: () => t('giftExclusive:export.dataNature') },
  ]
  exportToCSV(filename, columns, rows)
}

/**
 * 瀑布流曝光明细：一条算法被多条瀑布流引用时逐条列出，
 * 同一策略多坑位合并一行（不按坑位拆行）；状态列记录瀑布流当前状态（启用/停用/删除），
 * 未归因单列不冒充路径。联盟商家多一列转化率与下单数量，点击下单数量可看订单明细。
 */
export default function ExclusiveWaterfallTable({ rows, showOrders = false, actions }: ExclusiveWaterfallTableProps) {
  const { t } = useTranslation('giftExclusive')
  const [orderModal, setOrderModal] = useState<{ title: string; orders: DemoOrder[] } | null>(null)
  const totalImpressions = sumImpressions(rows)

  const conversionColumn: TableColumnsType<ExclusivePathRow>[number] = {
    title: (
      <span>
        {t('giftExclusive:path.conversion')}
        <HelpPopover
          title={t('giftExclusive:help.convTitle')}
          ariaLabel={t('giftExclusive:help.convTitle')}
          content={[
            { label: t('giftExclusive:help.convDefineLabel'), body: t('giftExclusive:help.convDefineBody'), tone: 'info' },
            { label: t('giftExclusive:help.convZeroLabel'), body: t('giftExclusive:help.convZeroBody'), tone: 'neutral' },
            { label: t('giftExclusive:help.convBoundaryLabel'), body: t('giftExclusive:help.convBoundaryBody'), tone: 'warn' },
          ]}
        />
      </span>
    ),
    key: 'conversion',
    width: 120,
    align: 'right',
    // 转化率 = 下单数量 ÷ 点击量；分母为 0 时显示「—」
    render: (_, record) => (record.clicks > 0
      ? `${((record.attributedOrders / record.clicks) * 100).toFixed(2)}%`
      : '—'),
  }

  const orderCountColumn: TableColumnsType<ExclusivePathRow>[number] = {
    title: t('giftExclusive:path.orderCount'),
    key: 'orderCount',
    width: 110,
    align: 'right',
    render: (_, record) => (record.attributedOrders > 0 ? (
      <Button
        type="link"
        size="small"
        onClick={() => setOrderModal({ title: record.strategyName, orders: record.orders })}
      >
        {record.attributedOrders}
      </Button>
    ) : <span style={{ color: 'var(--text-3)' }}>0</span>),
  }

  const columns: TableColumnsType<ExclusivePathRow> = [
    {
      title: t('giftExclusive:path.title'),
      key: 'strategy',
      width: 260,
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 500, color: record.unattributed ? 'var(--text-3)' : 'var(--text-1)' }}>
            {record.unattributed && <Tag style={{ marginRight: 6 }}>{t('giftExclusive:path.unattributed')}</Tag>}
            {record.strategyName}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{record.strategyCode}</div>
        </div>
      ),
    },
    {
      title: t('giftExclusive:path.status'),
      key: 'waterfallStatus',
      width: 100,
      render: (_, record) => (record.waterfallStatus ? (
        <Tag color={WATERFALL_STATUS_META[record.waterfallStatus].tagColor}>
          {t(WATERFALL_STATUS_META[record.waterfallStatus].labelKey)}
        </Tag>
      ) : <span style={{ color: 'var(--text-3)' }}>—</span>),
    },
    {
      title: t('giftExclusive:col.impressions'),
      dataIndex: 'impressions',
      key: 'impressions',
      width: 110,
      align: 'right',
      render: (value: number) => value.toLocaleString(),
    },
    {
      title: t('giftExclusive:col.clicks'),
      dataIndex: 'clicks',
      key: 'clicks',
      width: 100,
      align: 'right',
      render: (value: number) => value.toLocaleString(),
    },
    {
      title: t('giftExclusive:col.ctr'),
      key: 'ctr',
      width: 100,
      align: 'right',
      // CTR 一律用原始计数相除，不对各行百分比取平均；分母为 0 时显示「—」
      render: (_, record) => (record.impressions > 0
        ? `${((record.clicks / record.impressions) * 100).toFixed(2)}%`
        : '—'),
    },
    ...(showOrders ? [conversionColumn, orderCountColumn] : []),
    {
      title: t('giftExclusive:path.share'),
      key: 'share',
      width: 110,
      align: 'right',
      // 占比分母取同范围总曝光（含未归因），不是分页合计
      render: (_, record) => (totalImpressions > 0
        ? `${((record.impressions / totalImpressions) * 100).toFixed(1)}%`
        : '—'),
    },
  ]

  // 列配置面板只吃字符串标题：带问号说明的表头在这里回退为纯文本
  const columnMeta = columns.map(col => ({
    key: col.key as string,
    title: typeof col.title === 'string' ? col.title : t('giftExclusive:path.conversion'),
  }))
  const { configComponent, applyConfig } = useColumnConfig('gift-exclusive-paths', columnMeta, [
    { key: 'strategy', visible: true, locked: 'head' },
  ])

  return (
    <>
      <div className="action-section">
        <div className="action-section-left">{actions}</div>
        <div className="action-section-right">{configComponent}</div>
      </div>
      <Table
        columns={applyConfig(columns)}
        dataSource={rows}
        rowKey="key"
        size="small"
        locale={{ emptyText: t('giftExclusive:path.empty') }}
        pagination={{
          pageSize: 10,
          showSizeChanger: true,
          showQuickJumper: true,
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: total => t('common:total', { count: total }),
        }}
        scroll={{ x: 'max-content' }}
      />

      {/* 订单明细：纯展示型弹窗（订单号 / 下单时间 / 订单状态） */}
      <Modal
        open={!!orderModal}
        title={t('giftExclusive:orders.modalTitle', { name: orderModal?.title ?? '' })}
        onCancel={() => setOrderModal(null)}
        footer={null}
        width={720}
        destroyOnClose
      >
        <Table
          rowKey="orderNo"
          size="small"
          dataSource={orderModal?.orders ?? []}
          columns={[
            { title: t('giftExclusive:orders.orderNo'), dataIndex: 'orderNo', width: 220 },
            { title: t('giftExclusive:orders.orderTime'), dataIndex: 'orderTime', width: 180 },
            {
              title: t('giftExclusive:orders.orderStatus'),
              dataIndex: 'orderStatus',
              width: 120,
              render: (value: DemoOrderStatus) => (
                <Tag color={ORDER_STATUS_META[value].tagColor}>{t(ORDER_STATUS_META[value].labelKey)}</Tag>
              ),
            },
          ]}
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            showQuickJumper: true,
            pageSizeOptions: ['10', '20', '50'],
            showTotal: total => t('common:total', { count: total }),
          }}
        />
      </Modal>
    </>
  )
}
