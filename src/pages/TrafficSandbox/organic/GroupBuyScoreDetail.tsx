/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Descriptions, Empty, Segmented, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { BarChartOutlined, ShopOutlined } from '@ant-design/icons'
import { ServiceStatus } from '@mftb/contracts/recommendConstants'
import { formatDateTime } from '@/utils/datetime'
import type { GroupBuyScoreAlgorithm } from '@/api/groupBuyMerchantScore'
import DetailPageHeader from '@/components/DetailPageHeader'
import type { GroupBuyOrganicTarget } from '../../Recommend/GroupBuyOrganicScoreConfig/catalog'
import { ScoreDimension } from '../../Recommend/organicTrafficConfig'
import { scoreText } from './display'
import {
  dimensionName, groupBuyScoreRules, groupText, scoreBrandName, scoreDimensions,
  storeRegionName, storeText, uniqueText, type RankedGroupBuyObject,
} from './groupBuyScoreData'

function ScoreSection({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="detail-card organic__gb-card">
    <div className="organic__gb-card-title"><span className="organic__gb-card-icon">{icon}</span><h3>{title}</h3><span className="organic__gb-card-line" /></div>
    {children}
  </section>
}

const LISTED = { YES: 1, NO: 0 } as const
const BUSINESS_STATUS = { OPEN: 1, RESTING: 2 } as const
const labelListing = (value?: number | null) => value === LISTED.YES ? '已上架' : value === LISTED.NO ? '已下架' : '未提供'
const labelBusinessStatus = (value?: number | null) => value === BUSINESS_STATUS.OPEN ? '營業中' : value === BUSINESS_STATUS.RESTING ? '休息中' : '未提供'
type DisplayRule = ReturnType<typeof groupBuyScoreRules>[number]

/** 详情只展示真实主数据和已保存的规则状态；虚拟分不是业务指标命中结果。 */
export default function GroupBuyScoreDetail({ target, row, algorithm, bindingText, onBack }: {
  target: GroupBuyOrganicTarget; row?: RankedGroupBuyObject; algorithm?: GroupBuyScoreAlgorithm; bindingText: string; onBack: () => void
}) {
  const { t } = useTranslation()
  const [dimension, setDimension] = useState<ScoreDimension>(ScoreDimension.COMMERCIAL)
  const isProduct = target === 'product'
  const targetLabel = t(isProduct ? 'algorithm.organicScoringProduct' : 'algorithm.organicScoringStore')
  const rules = groupBuyScoreRules(target, algorithm)
  const scope = algorithm ? `${algorithm.code}／${algorithm.name}` : '未選擇自然流量算法'
  const ruleColumns: TableColumnsType<DisplayRule> = [
    { key: 'id', title: '計分ID', dataIndex: 'id', width: 150 },
    { key: 'name', title: '計分名稱', dataIndex: 'name', width: 180 },
    { key: 'source', title: '外賣對照項', width: 150, render: (_, rule) => rule.sourceRuleId ?? '團購獨立項' },
    { key: 'status', title: '算法配置狀態', width: 150, render: (_, rule) => <Tag color={rule.savedStatus === ServiceStatus.ENABLED ? 'green' : 'default'}>
      {rule.savedStatus === ServiceStatus.ENABLED ? '已啟用' : rule.savedStatus === ServiceStatus.DISABLED ? '已停用' : '未配置'}</Tag> },
    { key: 'score', title: '虛擬得分', width: 110, align: 'right', render: (_, rule) => <b className="organic__total-score">{scoreText(row?.ruleScores[rule.id])}</b> },
  ]
  return <div>
    <DetailPageHeader title={`${targetLabel}${row ? '詳情' : '規則說明'}`} meta={row ? `${row.code} · ${row.name}` : scope} onBack={onBack} />
    {row && <ScoreSection title="業務資料與計分口徑" icon={<ShopOutlined />}>
      <Descriptions column={2} size="small">
        <Descriptions.Item label={isProduct ? '商品ID／名稱' : '門店ID／名稱'}>{row.code}／{row.name}</Descriptions.Item>
        <Descriptions.Item label="所屬集團">{uniqueText(row.stores.map(groupText)) || '未提供'}</Descriptions.Item>
        <Descriptions.Item label="運營商圈">{uniqueText(row.stores.map(store => storeRegionName(store, t))) || '未提供'}</Descriptions.Item>
        <Descriptions.Item label="榜單品牌">{algorithm ? scoreBrandName(algorithm.brand) : '未提供'}</Descriptions.Item>
        <Descriptions.Item label="類目">{row.category || '未提供'}</Descriptions.Item>
        <Descriptions.Item label={isProduct ? '上架狀態' : '營業狀態'}>{isProduct ? labelListing(row.listed) : labelBusinessStatus(row.stores[0]?.businessStatus)}</Descriptions.Item>
        <Descriptions.Item label="自然流量算法">{scope}</Descriptions.Item>
        <Descriptions.Item label="算法版本">{algorithm?.revision ?? '未提供'}</Descriptions.Item>
        <Descriptions.Item label="算法最後更新時間">{algorithm?.updatedAt == null ? '未提供' : formatDateTime(algorithm.updatedAt)}</Descriptions.Item>
        <Descriptions.Item label="綁定瀑布流">{bindingText}</Descriptions.Item>
        <Descriptions.Item label="排名">{row.rank ?? '暫不排名'}</Descriptions.Item>
        <Descriptions.Item label="資料最後更新時間">{row.updatedAt == null ? '未提供' : formatDateTime(row.updatedAt)}</Descriptions.Item>
        {isProduct && <Descriptions.Item label="適用核銷門店（授權範圍）" span={2}>{uniqueText(row.stores.map(storeText)) || '未提供'}</Descriptions.Item>}
      </Descriptions>
      <div className="organic__dimension-grid">
        {scoreDimensions.map(value => <div key={value}><h4>{dimensionName(value, target)}虛擬分</h4><b>{scoreText(row.dimensions[value])}</b></div>)}
      </div>
      <div className="organic__total-box"><span>綜合得分＝商業維度＋{dimensionName(ScoreDimension.STORE, target)}＋平台維度</span><b>{scoreText(row.total)}</b></div>
      {row.total == null && <p className="organic__muted">此算法沒有可用的已保存啟用計分項，不補零分或名次。</p>}
    </ScoreSection>}
    <ScoreSection title="計分規則與資料依據" icon={<BarChartOutlined />}>
      <p className="organic__muted">{algorithm ? `${scope} · 版本：${algorithm.revision ?? '未提供'}` : '未選擇算法，以下只展示規則目錄。'}</p>
      <Segmented aria-label="團購計分維度" value={dimension} options={scoreDimensions.map(value => ({ value, label: dimensionName(value, target) }))} onChange={setDimension} />
      <div className="organic__rule-group"><Table<DisplayRule> rowKey="id" size="small" pagination={false}
        columns={ruleColumns} dataSource={rules.filter(rule => rule.dimension === dimension)} scroll={{ x: 740 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        expandable={{ expandedRowRender: rule => <div className="organic__rule-evidence">
          <p>{rule.description || '團購自然流量計分項。'}</p>
          <Descriptions column={2} size="small">
            <Descriptions.Item label="原始業務指標">{row && rule.id === 'GB_STB_04' && row.stores[0]?.businessStatus != null
              ? labelBusinessStatus(row.stores[0].businessStatus) : '未提供'}</Descriptions.Item>
            <Descriptions.Item label="計分依據">虛擬展示，未執行真實指標匹配或計分</Descriptions.Item>
          </Descriptions>
        </div> }} /></div>
      <p className="organic__muted">核銷量、有效銷量、活動命中及距離等未取得可核對的統計資料時不展示，也不以零或估算值替代。</p>
    </ScoreSection>
  </div>
}
