/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 推广数据「曝光路径」下钻抽屉。
 *
 * 为什么单独成文件：推广明细在 index.tsx 里有四套自绘表格，入口分散在主文件；
 * 路径列口径与数据计算集中在这里，主文件只负责把「统计范围」传进来。
 *
 * 数据来源说明：
 * - 真实路径统计接口尚未接入，当前路径数字由「该范围总量」按固定规则拆分；
 * - 拆分只依赖范围维度做稳定哈希，同一行每次打开数字一致，不用随机数；
 * - 严格保证 路径合计 + 未归因 = 范围总量（曝光与点击分别对账），不与主表汇总矛盾。
 */
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Drawer, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { ExportOutlined } from '@ant-design/icons'
import HelpPopover from '@/components/HelpPopover'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV, type ExportColumn } from '@/utils/exportCSV'
import './PromotionPathsDrawer.css'
import type { AdPromotionPathData, AdPromotionPathRow } from '@/api/adPromotion'

/** 下钻统计范围：行入口继承该行维度与该行总量，整单入口为整单累计 */
export interface PromotionPathScope {
  /** row=推广明细某一行；order=整单累计 */
  kind: 'row' | 'order'
  orderNo: string
  /** 行维度（日期/商圈/商品/餐段/标签等），整单入口为空数组 */
  dimensions: { label: string; value: string }[]
  /** 该范围总曝光（曝光占比分母）；不是当前分页合计 */
  totalImpressions: number
  totalClicks: number
  recordKeys?: string[]
  savedPaths?: AdPromotionPathData
}

type PromotionPathRow = AdPromotionPathRow
type PathData = AdPromotionPathData

// 路径已由服务端随快照保存，缺失时展示空态，禁止按界面标签重新拆分。

const EMPTY_DATA: PathData = {
  rows: [],
  totalImpressions: 0,
  totalClicks: 0,
  unattributedImpressions: 0,
  unattributedClicks: 0,
}

const fmtInt = (n: number) => n.toLocaleString()
/** 分母为 0 时不显示 0%，避免把「没有分母」读成「占比为零」 */
const fmtPct = (num: number, den: number) => (den > 0 ? `${((num / den) * 100).toFixed(2)}%` : '—')

interface Props {
  open: boolean
  onClose: () => void
  scope: PromotionPathScope | null
}

export default function PromotionPathsDrawer({ open, onClose, scope }: Props) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  // 换范围时回到第 1 页：上一个范围的翻页状态不能带到新范围
  useEffect(() => { setPage(1) }, [scope])

  const data = useMemo<PathData>(() => scope?.savedPaths ?? EMPTY_DATA, [scope])
  const rows = useMemo(
    () => [...data.rows].sort((a, b) => b.impressions - a.impressions || a.strategyCode.localeCompare(b.strategyCode)),
    [data],
  )

  // 列配置面板用的纯文字列名（表头带 HelpPopover 节点，不能直接给面板）
  const columnMeta = useMemo(() => [
    { key: 'path', title: t('orderDetail.pathColPath') },
    { key: 'waterfallId', title: t('orderDetail.pathColWaterfallId') },
    { key: 'impressions', title: t('orderDetail.colImpressions') },
    { key: 'clicks', title: t('orderDetail.colClicks') },
    { key: 'ctr', title: t('orderDetail.pathColCtr') },
    { key: 'share', title: t('orderDetail.pathColShare') },
  ], [t])

  // 列显隐/排序（存 localStorage）：曝光路径默认锁头，其余列可拖入非锁定区解除
  const { configComponent, applyConfig } = useColumnConfig('order-detail-promotion-paths', columnMeta, [
    { key: 'path', visible: true, locked: 'head' as const },
  ])

  // 导出固定全量字段：不跟随列显隐配置，否则同一份报表在不同人电脑上列不一样、无法对账
  const exportFields = useMemo<ExportColumn[]>(() => [
    { title: t('orderDetail.pathExportOrderNo'), dataIndex: 'orderNo' },
    { title: t('orderDetail.pathScopeLabel'), dataIndex: 'scopeText' },
    { title: t('orderDetail.pathColPath'), dataIndex: 'path' },
    { title: t('orderDetail.pathColWaterfallId'), dataIndex: 'strategyCode' },
    { title: t('orderDetail.colImpressions'), dataIndex: 'impressions' },
    { title: t('orderDetail.colClicks'), dataIndex: 'clicks' },
    { title: t('orderDetail.pathColCtr'), dataIndex: 'ctr' },
    { title: t('orderDetail.pathColShare'), dataIndex: 'share' },
  ], [t])

  const scopeText = scope
    ? (scope.kind === 'order' ? t('orderDetail.pathScopeOrder') : scope.dimensions.map(d => `${d.label}：${d.value}`).join(' / '))
    : ''

  /** 导出当前范围的全量路径（不是当前分页），口径与界面一致 */
  const handleExport = () => {
    if (!scope || rows.length === 0) return
    exportToCSV(
      `曝光路徑_${scope.orderNo}`,
      exportFields,
      rows.map(r => ({
        orderNo: scope.orderNo,
        scopeText,
        path: r.strategyName,
        strategyCode: r.strategyCode,
        impressions: r.impressions,
        clicks: r.clicks,
        ctr: fmtPct(r.clicks, r.impressions),
        share: fmtPct(r.impressions, data.totalImpressions),
      })),
    )
  }

  const baseColumns: TableColumnsType<PromotionPathRow> = [
    {
      key: 'path',
      width: 280,
      title: (
        <span className="promo-paths__th">
          {t('orderDetail.pathColPath')}
          <HelpPopover
            title={t('orderDetail.pathHelpGroupTitle')}
            ariaLabel={t('orderDetail.pathHelpGroupAria')}
            placement="bottomLeft"
            width={380}
            content={[
              { tone: 'info', label: t('orderDetail.pathHelpGroup1Label'), body: t('orderDetail.pathHelpGroup1Body') },
              { tone: 'neutral', label: t('orderDetail.pathHelpGroup2Label'), body: t('orderDetail.pathHelpGroup2Body') },
              { tone: 'warn', label: t('orderDetail.pathHelpGroup3Label'), body: t('orderDetail.pathHelpGroup3Body') },
            ]}
          />
        </span>
      ),
      render: (_, r) => <span className="promo-paths__name">{r.strategyName}</span>,
    },
    {
      key: 'waterfallId',
      width: 180,
      title: t('orderDetail.pathColWaterfallId'),
      render: (_, r) => <span className="num">{r.strategyCode}</span>,
    },
    {
      key: 'impressions',
      width: 110,
      align: 'right',
      title: t('orderDetail.colImpressions'),
      render: (_, r) => fmtInt(r.impressions),
    },
    {
      key: 'clicks',
      width: 100,
      align: 'right',
      title: t('orderDetail.colClicks'),
      render: (_, r) => fmtInt(r.clicks),
    },
    {
      key: 'ctr',
      width: 130,
      align: 'right',
      title: (
        <span className="promo-paths__th">
          {t('orderDetail.pathColCtr')}
          <HelpPopover
            title={t('orderDetail.pathHelpCtrTitle')}
            ariaLabel={t('orderDetail.pathHelpCtrAria')}
            placement="bottomLeft"
            width={360}
            content={[
              { tone: 'info', label: t('orderDetail.pathHelpCtr1Label'), body: t('orderDetail.pathHelpCtr1Body') },
              { tone: 'warn', label: t('orderDetail.pathHelpCtr2Label'), body: t('orderDetail.pathHelpCtr2Body') },
              { tone: 'neutral', label: t('orderDetail.pathHelpCtr3Label'), body: t('orderDetail.pathHelpCtr3Body') },
            ]}
          />
        </span>
      ),
      render: (_, r) => fmtPct(r.clicks, r.impressions),
    },
    {
      key: 'share',
      width: 190,
      title: (
        <span className="promo-paths__th">
          {t('orderDetail.pathColShare')}
          <HelpPopover
            title={t('orderDetail.pathHelpShareTitle')}
            ariaLabel={t('orderDetail.pathHelpShareAria')}
            placement="bottomLeft"
            width={380}
            content={[
              { tone: 'info', label: t('orderDetail.pathHelpShare1Label'), body: t('orderDetail.pathHelpShare1Body') },
              { tone: 'warn', label: t('orderDetail.pathHelpShare2Label'), body: t('orderDetail.pathHelpShare2Body') },
              { tone: 'neutral', label: t('orderDetail.pathHelpShare3Label'), body: t('orderDetail.pathHelpShare3Body') },
            ]}
          />
        </span>
      ),
      render: (_, r) => {
        const pct = fmtPct(r.impressions, data.totalImpressions)
        const ratio = data.totalImpressions > 0 ? (r.impressions / data.totalImpressions) * 100 : 0
        return (
          <div className="promo-paths__share">
            <span className="promo-paths__share-num">{pct}</span>
            <span className="promo-paths__share-bar">
              <span className="promo-paths__share-fill" style={{ width: `${ratio}%` }} />
            </span>
          </div>
        )
      },
    },
  ]
  const columns = applyConfig(baseColumns) as TableColumnsType<PromotionPathRow>

  const title = (
    <div className="promo-paths__title">
      <span className="promo-paths__title-main">{t('orderDetail.pathDrawerTitle')}</span>
      <span className="promo-paths__title-sub">
        {t('orderDetail.pathDrawerOrder', { orderNo: scope?.orderNo ?? '—' })} · {scope?.kind === 'order' ? t('orderDetail.pathScopeOrder') : t('orderDetail.pathScopeRow')}
      </span>
    </div>
  )

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={title}
      width="min(1000px, calc(100vw - 48px))"
      destroyOnClose
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <div className="promo-paths">
        {(scope?.dimensions.length ?? 0) > 0 && (
          <div className="promo-paths__scope">
            <span className="promo-paths__muted">{t('orderDetail.pathScopeLabel')}</span>
            {scope!.dimensions.map((d, i) => (
              <Tag key={i} style={{ margin: 0 }}>{d.label}：{d.value}</Tag>
            ))}
          </div>
        )}

        <div className="promo-paths__summary">
          <div className="promo-paths__summary-item">
            <span className="promo-paths__summary-label">{t('orderDetail.pathSumImpressions')}</span>
            <span className="promo-paths__summary-value">{fmtInt(data.totalImpressions)}</span>
          </div>
          <div className="promo-paths__summary-item">
            <span className="promo-paths__summary-label">{t('orderDetail.pathSumClicks')}</span>
            <span className="promo-paths__summary-value">{fmtInt(data.totalClicks)}</span>
          </div>
          <div className="promo-paths__summary-item">
            <span className="promo-paths__summary-label">{t('orderDetail.pathSumCtr')}</span>
            <span className="promo-paths__summary-value">{fmtPct(data.totalClicks, data.totalImpressions)}</span>
          </div>
          <div className="promo-paths__summary-item">
            <span className="promo-paths__summary-label">{t('orderDetail.pathSumCount')}</span>
            <span className="promo-paths__summary-value">{rows.length}</span>
          </div>
        </div>

        {rows.length === 1 && (
          <div className="promo-paths__note">{t('orderDetail.pathSingleNote')}</div>
        )}

        {(data.unattributedImpressions > 0 || data.unattributedClicks > 0) && (
          <Alert
            type="info"
            showIcon
            message={t('orderDetail.pathUnattributedMsg', {
              impressions: fmtInt(data.unattributedImpressions),
              clicks: fmtInt(data.unattributedClicks),
            })}
            description={t('orderDetail.pathUnattributedDesc')}
          />
        )}

        <div className="promo-paths__toolbar">
          <span className="promo-paths__toolbar-fill" />
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport} disabled={rows.length === 0}>
            {t('orderDetail.pathExport')}
          </Button>
          {configComponent}
        </div>

        <Table<PromotionPathRow>
          rowKey="waterfallId"
          size="middle"
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1000 }}
          pagination={{
            current: page,
            pageSize,
            total: rows.length,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showQuickJumper: true,
            showTotal: (total) => t('orderDetail.pathTotalCount', { count: total }),
            // 换页长时回到第 1 页，避免停留在不存在的页码上
            onChange: (p, s) => { setPage(s !== pageSize ? 1 : p); setPageSize(s) },
          }}
        />
      </div>
    </Drawer>
  )
}
