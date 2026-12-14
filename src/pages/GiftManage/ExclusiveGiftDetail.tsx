/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { ReactNode } from 'react'
import { Button, Card, Descriptions, Result, Tag } from 'antd'
import { BarChartOutlined, ExportOutlined, FileTextOutlined, ShopOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import DetailPageHeader from '@/components/DetailPageHeader'
import ExclusiveWaterfallTable, { exportPathRows } from './components/ExclusiveWaterfallTable'
import { renderBrandColumn } from './components/shared'
import {
  ALGO_TYPE_LABEL_KEY,
  BENEFIT_UNIT_LABEL_KEY,
  DEMO_ROWS,
  STATUS_META,
  buildPaths,
  grantStatus,
  remainingQuota,
  usedPercent,
  type ExclusiveRow,
} from './exclusiveGiftDemo'

/** 模块标题：24×24 图标色块 + 15px 标题（与订单详情同款） */
function CardTitle({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{
        width: 24,
        height: 24,
        borderRadius: 6,
        background: 'var(--info-soft)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}>
        {icon}
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{text}</span>
    </div>
  )
}

const CARD_STYLE = { marginBottom: 16, borderRadius: 8, border: 'none' } as const
const CARD_BODY = { body: { padding: '16px 24px' } } as const
const DESC_LABEL = { color: 'var(--text-3)', fontSize: 13 } as const
const DESC_CONTENT = { fontSize: 13 } as const
const ID_SUFFIX = { color: 'var(--text-3)', fontSize: 12 } as const

/** 集團门店信息模块 */
function GroupStoreCard({ row }: { row: ExclusiveRow }) {
  const { t } = useTranslation('giftExclusive')
  return (
    <Card
      title={<CardTitle icon={<ShopOutlined style={{ fontSize: 12, color: 'var(--info)' }} />} text={t('giftExclusive:module.groupStore')} />}
      style={CARD_STYLE}
      styles={CARD_BODY}
    >
      <Descriptions column={3} labelStyle={DESC_LABEL} contentStyle={DESC_CONTENT}>
        <Descriptions.Item label={t('giftExclusive:field.group')}>
          <span>{row.groupName}</span>
          <span style={ID_SUFFIX}>（{row.groupCode}）</span>
        </Descriptions.Item>
        <Descriptions.Item label={t('giftExclusive:field.store')}>
          <span>{row.storeName}</span>
          <span style={ID_SUFFIX}>（{row.storeCode}）</span>
        </Descriptions.Item>
        <Descriptions.Item label={t('giftExclusive:field.brand')}>{renderBrandColumn(row.brand)}</Descriptions.Item>
        <Descriptions.Item label={t('giftExclusive:field.level')}>{row.level}</Descriptions.Item>
      </Descriptions>
    </Card>
  )
}

/** 專屬贈送權益模块：算法 / 保障口径 / 额度三项 / 达标进度（字段不与页头标签重复） */
function GrantCard({ row }: { row: ExclusiveRow }) {
  const { t } = useTranslation('giftExclusive')
  const unit = t(BENEFIT_UNIT_LABEL_KEY[row.benefitUnit])
  const isOrder = row.benefitUnit === 'order'
  const status = grantStatus(row)
  const percent = usedPercent(row)
  const remaining = remainingQuota(row)
  const remainingPercent = row.quotaTotal > 0 ? Math.round((remaining / row.quotaTotal) * 1000) / 10 : 0

  return (
    <Card
      title={<CardTitle icon={<FileTextOutlined style={{ fontSize: 12, color: 'var(--info)' }} />} text={t('giftExclusive:module.grant')} />}
      style={CARD_STYLE}
      styles={CARD_BODY}
    >
      <Descriptions column={3} labelStyle={DESC_LABEL} contentStyle={DESC_CONTENT}>
        <Descriptions.Item label={t('giftExclusive:field.algo')}>
          <span>{row.algoName}</span>
          <span style={ID_SUFFIX}>（{row.algoCode}）</span>
        </Descriptions.Item>
        <Descriptions.Item label={t('giftExclusive:field.guarantee')}>
          {t(isOrder ? 'guarantee.order' : 'guarantee.exposure')}
        </Descriptions.Item>
        <Descriptions.Item label={t(isOrder ? 'col.quotaTotalOrder' : 'col.quotaTotal')}>
          {row.quotaTotal.toLocaleString()} {unit}
        </Descriptions.Item>
        <Descriptions.Item label={t(isOrder ? 'col.quotaUsedOrder' : 'col.quotaUsed')}>
          {row.quotaUsed.toLocaleString()} {unit}
        </Descriptions.Item>
        <Descriptions.Item label={t(isOrder ? 'col.remainingOrder' : 'col.remaining')}>
          {remaining.toLocaleString()} {unit}
        </Descriptions.Item>
        <Descriptions.Item label={t('giftExclusive:field.progress')} span={3}>
          <div style={{ maxWidth: 520 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span>{percent}%（{row.quotaUsed.toLocaleString()} / {row.quotaTotal.toLocaleString()} {unit}）</span>
              <span>{t('giftExclusive:progress.remainingLabel')} {remaining.toLocaleString()} {unit}</span>
            </div>
            <div style={{ height: 10, borderRadius: 5, background: 'var(--surface-3)', border: '1px solid var(--border-2)' }}>
              <div style={{
                width: `${percent}%`,
                height: '100%',
                borderRadius: 5,
                background: STATUS_META[status].barColor,
                transition: 'width 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
              }} />
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>
              {status === 'disabled'
                ? t('giftExclusive:progress.disabledText')
                : status === 'completed'
                  ? t('giftExclusive:progress.completedText')
                  : t('giftExclusive:progress.distance', { remaining: remaining.toLocaleString(), unit, percent: remainingPercent })}
            </div>
          </div>
        </Descriptions.Item>
      </Descriptions>
    </Card>
  )
}

/** 专属赠送详情：页头状态标签 → 三个模块卡片（集团门店信息 / 专属赠送权益 / 瀑布流曝光明细） */
export default function ExclusiveGiftDetail() {
  const { t } = useTranslation('giftExclusive')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const row = DEMO_ROWS.find(item => item.key === searchParams.get('key'))

  if (!row) {
    return (
      <div className="content-area">
        <Result
          status="warning"
          title={t('giftExclusive:detail.notFound')}
          subTitle={t('giftExclusive:detail.notFoundSub')}
          extra={<Button onClick={() => navigate('/gift-exclusive')}>{t('common.back')}</Button>}
        />
      </div>
    )
  }

  const status = STATUS_META[grantStatus(row)]
  const paths = buildPaths(row)
  const isOrder = row.benefitUnit === 'order'
  const handleExport = () => exportPathRows(t, `${t('giftExclusive:export.name')}_${row.storeCode}_${row.algoCode}`, paths, isOrder)

  return (
    <div className="content-area">
      <DetailPageHeader
        title={t('giftExclusive:detail.title')}
        tags={(
          <>
            <Tag color="blue" style={{ margin: 0 }}>{t(ALGO_TYPE_LABEL_KEY[row.algoType])}</Tag>
            <Tag color={status.tagColor} style={{ margin: 0 }}>{t(status.labelKey)}</Tag>
            <Tag style={{ margin: 0 }}>{t('demoTag')}</Tag>
          </>
        )}
        onBack={() => navigate('/gift-exclusive')}
      />

      <GroupStoreCard row={row} />
      <GrantCard row={row} />

      <Card
        title={<CardTitle icon={<BarChartOutlined style={{ fontSize: 12, color: 'var(--info)' }} />} text={t('giftExclusive:module.waterfall')} />}
        style={CARD_STYLE}
        styles={CARD_BODY}
      >
        <ExclusiveWaterfallTable
          rows={paths}
          showOrders={isOrder}
          actions={(
            <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>
              {t('common:export')}
            </Button>
          )}
        />
      </Card>
    </div>
  )
}
