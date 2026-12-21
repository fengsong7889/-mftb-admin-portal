/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Alert, Descriptions, Segmented, Table, Tabs, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { BarChartOutlined, EditOutlined, ExperimentOutlined } from '@ant-design/icons'
import DetailPageHeader from '@/components/DetailPageHeader'
import HelpPopover from '@/components/HelpPopover'
import type { GroupBuyOrganicRule, GroupBuyOrganicTarget } from '../../Recommend/GroupBuyOrganicScoreConfig/catalog'
import { ScoreDimension } from '../../Recommend/organicTrafficConfig'
import { scoreText } from './display'
import {
  GROUP_BUY_METRIC_PREVIEWS, GROUP_BUY_PREVIEW_ALGORITHMS, GROUP_BUY_PREVIEW_CATALOGS,
  GROUP_BUY_PREVIEW_COMPARISON, GROUP_BUY_PREVIEW_DIMENSIONS, GROUP_BUY_PREVIEW_NOTICE,
  GROUP_BUY_TARGET_LABELS, type GroupBuyMetricPreview, type GroupBuyScorePreviewRow,
} from './groupBuyScorePrototype'

function PreviewSection({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="detail-card organic__gb-card">
    <div className="organic__gb-card-title"><span className="organic__gb-card-icon">{icon}</span><h3>{title}</h3><span className="organic__gb-card-line" /></div>
    {children}
  </section>
}

/** 门店、商品共用只读详情原型；目录、示例分与未来真实指标明确区分。 */
export default function GroupBuyScoreDetail({ target, row, onBack }: {
  target: GroupBuyOrganicTarget; row: GroupBuyScorePreviewRow | null; onBack: () => void
}) {
  const [dimension, setDimension] = useState<ScoreDimension>(ScoreDimension.COMMERCIAL)
  const [updatedBy] = useState<string | null>(null)
  const [updatedAt] = useState<string | null>(null)
  const isProduct = target === 'product'
  const qualityLabel = isProduct ? '商品維度' : '店鋪維度'
  const catalog = GROUP_BUY_PREVIEW_CATALOGS[target]
  const dimensions = GROUP_BUY_PREVIEW_DIMENSIONS.map(meta => ({ ...meta, label: meta.key === 'quality' ? qualityLabel : meta.label }))
  const ruleColumns: TableColumnsType<GroupBuyOrganicRule> = [
    { key: 'id', title: '計分ID', dataIndex: 'id', width: 150 },
    { key: 'name', title: '計分名稱', dataIndex: 'name', width: 180 },
    { key: 'source', title: '外賣對照項', width: 150, render: (_, rule) => rule.sourceRuleId ?? '團購獨立項' },
    { key: 'status', title: '資料性質', width: 150, render: () => <Tag color={row?.total != null ? 'orange' : 'default'}>{row?.total != null ? '固定示例分' : row ? '資料不足示例' : '規則目錄'}</Tag> },
    { key: 'score', title: '示例得分', width: 110, align: 'right', render: (_, rule) => <b className="organic__total-score">{scoreText(row?.ruleScores[rule.id])}</b> },
  ]
  const metricColumns: TableColumnsType<GroupBuyMetricPreview> = [
    { key: 'name', title: '指標', dataIndex: 'name', width: 180 },
    { key: 'field', title: '字段', dataIndex: 'key', width: 180 },
    { key: 'definition', title: '字段定義', dataIndex: 'definition', width: 400 },
    { key: 'weight', title: '子分內建議占比', width: 150, render: (_, metric) => `${metric.weight}%` },
    { key: 'value', title: '真實指標值', width: 130, render: () => <span className="organic__muted">待接入</span> },
  ]
  return <div className="content-area organic">
    <DetailPageHeader title={row ? `${GROUP_BUY_TARGET_LABELS[target]}詳情` : `${GROUP_BUY_TARGET_LABELS[target]}規則說明`}
      tags={<Tag color="orange">界面原型</Tag>} meta={row ? `${row.id} · ${row.name}` : '團購到店 · 規則目錄與建議增強指標'} onBack={onBack} />
    <Alert className="organic__notice" type="info" showIcon message={GROUP_BUY_PREVIEW_NOTICE} />
    {row && <PreviewSection title="示例對象與計分口徑" icon={<ExperimentOutlined />}>
      <Descriptions column={2} size="small">
        <Descriptions.Item label={isProduct ? '商品ID／名稱' : '門店ID／名稱'}>{row.id}／{row.name}</Descriptions.Item>
        <Descriptions.Item label="集團">{row.group}</Descriptions.Item>
        <Descriptions.Item label="自然流量算法">{GROUP_BUY_PREVIEW_ALGORITHMS[target]}（界面示例）</Descriptions.Item>
        <Descriptions.Item label="業務線／計分對象">團購到店／{GROUP_BUY_TARGET_LABELS[target]}</Descriptions.Item>
        <Descriptions.Item label="示例排名">{row.rank ?? '暫不排名'}</Descriptions.Item>
        <Descriptions.Item label="參考位置／快照時間">待接入，不將缺失坐標當作0公里</Descriptions.Item>
        {isProduct && <Descriptions.Item label="適用核銷門店" span={2}>{row.stores.length ? row.stores.join('、') : '未提供有效核銷門店（示例）'}</Descriptions.Item>}
      </Descriptions>
      <div className="organic__dimension-grid">
        {dimensions.map(meta => <div key={meta.key}><h4>{meta.label}示例分</h4><b>{scoreText(row[meta.key])}</b><p>固定界面樣本，非指標計算結果</p></div>)}
      </div>
      <div className="organic__total-box"><span>綜合得分＝商業維度＋{qualityLabel}＋平台維度</span><b>{scoreText(row.total)}</b></div>
      {row.total == null && <p className="organic__muted">資料不足時不補0分、不給出排名；已知分項僅供只讀查看。</p>}
    </PreviewSection>}
    <PreviewSection title="計分規則與資料依據" icon={<BarChartOutlined />}>
      <Tabs items={[
        { key: 'rules', label: `既有計分項（${catalog.length}）`, children: <>
          <div className="organic__rule-filters"><Segmented aria-label="團購計分維度" value={dimension} options={dimensions.map(meta => ({ value: meta.value, label: meta.label }))}
            onChange={value => setDimension(value as ScoreDimension)} />
            <HelpPopover title="團購計分口徑" ariaLabel="團購計分口徑說明" content={[
              { tone: 'info', label: '結構一致', body: `綜合分由商業、${qualityLabel}與平台三個維度直接相加，不恢復全局占比配置。` },
              { tone: 'neutral', label: '配置獨立', body: '門店與商品分別讀取對應算法的scoring；規則目錄不是已保存配置，未配置檔位不得自動命中。' },
              { tone: 'warn', label: '真實資料待接入', body: '本階段只展示既有規則目錄與固定示例分；不推斷活動命中、核銷量、銷量或距離。' },
            ]} /></div>
          <div className="organic__rule-group"><Table<GroupBuyOrganicRule> rowKey="id" size="small" pagination={false}
            columns={ruleColumns} dataSource={catalog.filter(rule => rule.dimension === dimension)} scroll={{ x: 740 }}
            expandable={{ expandedRowRender: rule => <div className="organic__rule-evidence">
              <div className="organic__ev-block"><h5>規則定義（算法庫目錄）</h5><p>{rule.description || '命中對應已保存配置後取得分值；本原型不提供編輯或配置默認命中。'}</p></div>
              <div className="organic__ev-block"><h5>資料 → 命中檔位 → 本項得分</h5><Descriptions column={2} size="small">
                <Descriptions.Item label="原始指標／樣本量">待接入</Descriptions.Item><Descriptions.Item label="統計窗口／命中檔位">待接入</Descriptions.Item>
                <Descriptions.Item label="本項示例分">{scoreText(row?.ruleScores[rule.id])}</Descriptions.Item><Descriptions.Item label="資料依據">固定界面樣本，非真實計分</Descriptions.Item>
              </Descriptions></div>
            </div> }} /></div>
          <p className="organic__muted">距離使用本次榜單統一參考位置；商品取最近有效核銷門店。門店流量均衡按有效核銷份數，商品按有效銷量，兩者不共用門檻。</p>
        </> },
        { key: 'metrics', label: '建議增強指標', children: <>
          <Alert className="organic__notice" type="warning" showIcon message="建議指標尚未參與計分；占比只用於質量子分，不改變既有三維直接求和。" />
          <Table<GroupBuyMetricPreview> rowKey="key" size="small" pagination={false} columns={metricColumns} dataSource={GROUP_BUY_METRIC_PREVIEWS[target]} scroll={{ x: 1040 }} />
          <div className="organic__formula organic__gb-formula">{isProduct
            ? '商品表現評估分＝20H＋25R＋25(1－修正退款率)＋10CTR＋20CVR'
            : '門店質量評估分＝15A＋25R＋25G＋10CTR＋25CVR'}</div>
          <p className="organic__muted">{isProduct ? 'H＝商品熱度，R＝核銷率。' : 'A＝門店活躍度，R＝核銷率，G＝好評率。'}CTR＝自然點擊率，CVR＝自然轉化率。建議本項得分＝配置滿分×評估分÷100，需經新算法版本確認後接入。</p>
          <p className="organic__muted">各指標先處理為[0,1]質量值；比率做小樣本平滑，熱度做同類標準化。核銷與退款使用同一成熟購券批次；缺失或零樣本不偽造滿分。</p>
          <p className="organic__muted">{isProduct ? '商品表現項由新算法版本接入；不得將門店分、退款政策分或新品扶持直接當作商品表現值。' : '門店新版質量子分與原星級檔位二選一，避免同源好評重複計分；多店通用券不能按商品銷量分攤門店核銷率分母。'}</p>
        </> },
        { key: 'compare', label: '與外賣規則對照', children: <Table rowKey="key" size="small" pagination={false} scroll={{ x: 960 }}
          dataSource={GROUP_BUY_PREVIEW_COMPARISON} columns={[
            { key: 'item', title: '對照項', dataIndex: 'item', width: 130 },
            { key: 'delivery', title: '外賣到家（保留）', dataIndex: 'delivery', width: 250 },
            { key: 'store', title: '團購門店計分', dataIndex: 'store', width: 280 },
            { key: 'product', title: '團購商品計分', dataIndex: 'product', width: 300 },
          ]} /> },
      ]} />
    </PreviewSection>
    <PreviewSection title="操作記錄" icon={<EditOutlined />}>
      <Descriptions column={2} size="small"><Descriptions.Item label="最後更新人">{updatedBy ?? '未接入'}</Descriptions.Item><Descriptions.Item label="最後更新時間">{updatedAt ?? '未接入'}</Descriptions.Item></Descriptions>
    </PreviewSection>
  </div>
}
