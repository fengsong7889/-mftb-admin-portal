/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, Descriptions, Result, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { BulbOutlined, EnvironmentOutlined, FileSearchOutlined, NodeIndexOutlined, PrinterOutlined, SearchOutlined, SettingOutlined, SwapOutlined, WalletOutlined } from '@ant-design/icons'
import { useAuth } from '@/contexts/AuthContext'
import DetailPageHeader from '@/components/DetailPageHeader'
import HelpPopover from '@/components/HelpPopover'
import CardTitle, { type CardTitleTone } from '@/components/CardTitle'
import { CANDIDATE_LABEL, PREVIEW_NOTICE, SOURCE_COLOR, SOURCE_LABEL, getPreviewSession, type CandidatePreview, type PreviewRun, type SlotPreview, type StrategyPreview } from './preview'
import './index.css'

type DetailStageKey = 'conclusion' | 'recall' | 'qualification' | 'ranking' | 'allocation' | 'result'
interface StageItem { key: DetailStageKey; title: string; description: string }
interface EvidenceRow { stage: DetailStageKey; id: string; name: string; source: string; condition: string; expected: string; actual: string; outcome: string; effect: string }

const STAGE_ICON: Record<DetailStageKey, ReactNode> = {
  conclusion: <BulbOutlined />, recall: <SearchOutlined />, qualification: <FileSearchOutlined />,
  ranking: <NodeIndexOutlined />, allocation: <SwapOutlined />, result: <EnvironmentOutlined />,
}
const STAGE_TONE: Record<DetailStageKey, CardTitleTone> = {
  conclusion: 'info', recall: 'info', qualification: 'warn', ranking: 'purple', allocation: 'warn', result: 'success',
}

/** 模块卡片：白色圆角容器 + 统一模块标题（图标色块 + 标题 + 分隔线），与后台其它详情页保持一致。 */
function Section({ title, icon, tone = 'info', children }: { title: string; icon: ReactNode; tone?: CardTitleTone; children: ReactNode }) {
  return <div className="wf-insight__section"><CardTitle icon={icon} tone={tone} title={title} />{children}</div>
}

/**
 * 详情步骤按业务解释因果顺序组织，并映射真实执行链：
 * 结论 → 召回 → 资格 → 排序/抽样 → 去重与补位 → 坑位落位。
 */
function buildStages(slot: SlotPreview): StageItem[] {
  return [
    { key: 'conclusion', title: '為什麼在這裡', description: '先告訴商家結論：這個展示位配置了什麼算法，最後為什麼由該商家展示。' },
    { key: 'recall', title: '找到候選', description: '系統先按業務線、品牌、頻道與展示維度尋找候選，不會跨業務線借用商家。' },
    { key: 'qualification', title: '檢查資格', description: '候選還要逐項通過位置、營業狀態、廣告權益或商品可售等條件，才有資格進入下一步。' },
    { key: 'ranking', title: '系統如何選擇', description: slot.source === 'star' ? '同一廣告算法池內隨機無放回抽取，不按購買金額比較，也不產生排序分。' : slot.source === 'empty' ? '沒有候選進入排序或抽樣階段，因此不存在得分。' : '自然流量按商業、店鋪、平台分項直接相加，不額外乘維度權重；分項與總分可逐項對賬。' },
    { key: 'allocation', title: '去重與補位', description: slot.source === 'fallback' ? '原廣告候選不足，系統按已配置的自然兜底，從尚未展示的合格商家中選擇。' : slot.source === 'empty' ? '原廣告候選不足且沒有可用自然兜底，系統保留空位，不複製商家湊滿。' : '同一履約門店只占一個展示位；後續位置會跳過已展示商家，避免重複曝光。' },
    { key: 'result', title: '坑位落位', description: '最後把選中的商家填入展示位；若仍有空缺，保留邏輯位置與缺位原因，方便核對。' },
  ]
}

/** 规则证据按实际来源与执行步骤归类；未执行的條件不填推測值。 */
function buildEvidence(strategy: StrategyPreview, slot: SlotPreview): EvidenceRow[] {
  const naturalPool = strategy.naturalCandidates
  const eligibleNatural = naturalPool.filter(candidate => candidate.state !== 'expired' && candidate.state !== 'outside')
  const scope: EvidenceRow = { stage: 'recall', id: 'UI-SCOPE', name: '業務與維度', source: '界面樣例 · UI-v1', condition: '業務線 / 內容維度', expected: `${strategy.channel} / ${strategy.content === 'product' ? '商品' : '門店'}`, actual: '本業務線固定樣例池', outcome: '通過', effect: '不借用另一業務線候選' }
  const dedupe: EvidenceRow = { stage: 'allocation', id: 'UI-DEDUPE', name: '同商家去重', source: '界面樣例 · UI-v1', condition: '同一履約門店不重複占位', expected: slot.merchantId ? `${slot.merchantId} 只展示一次` : '不重複第 1 位的唯一候選', actual: '固定展示結論', outcome: '通過', effect: '換商品或廣告類型不形成去重豁免' }
  const alloc: EvidenceRow = { stage: 'result', id: 'UI-WF-ALLOC', name: '坑位分配', source: '界面樣例 · UI-v1', condition: '按配置算法選取，遞補須滿足資格與去重', expected: SOURCE_LABEL[slot.source], actual: '固定展示結論', outcome: slot.source === 'empty' ? '空缺' : '通過', effect: slot.reason }
  const starEligible: EvidenceRow = { stage: 'qualification', id: 'UI-STAR-ELIGIBLE', name: '星星展示資格', source: '界面樣例 · UI-v1', condition: '有效權益、位置相符、允許展示', expected: `${strategy.candidates.length} 家中 ${strategy.poolCount} 家合格`, actual: '固定展示結論', outcome: '通過', effect: '過期與位置不符者不參與抽樣' }
  const starShortage: EvidenceRow = { ...starEligible, stage: 'allocation', expected: `合格 ${strategy.poolCount} 家，已於第 1 位用盡`, actual: '原池沒有更多合格候選', outcome: '不足', effect: slot.adShortage ?? '原廣告來源不足' }
  const organicEligible: EvidenceRow = { stage: 'qualification', id: 'UI-ORG-ELIGIBLE', name: '自然展示資格', source: '界面樣例 · UI-v1', condition: '地域、營業狀態、商品可售', expected: `${naturalPool.length} 家中 ${eligibleNatural.length} 家合格`, actual: '固定展示結論', outcome: '通過', effect: '資格不符者不進入計分池' }
  const organicScore: EvidenceRow = { stage: 'ranking', id: 'UI-ORG-SCORE', name: '自然流計分', source: '界面樣例 · UI-v1', condition: '商業 + 店鋪 + 平台 分項直接相加，不乘維度權重', expected: slot.score == null ? '不適用' : `${slot.score} 分`, actual: slot.score == null ? '本坑位無自然分' : '分項可對賬', outcome: slot.score == null ? '未執行' : '通過', effect: slot.scoreParts ? slot.scoreParts.map(part => `${part.name} ${part.value}`).join(' + ') : '缺參數不造分' }
  if (slot.source === 'star') return [scope, starEligible, { stage: 'ranking', id: 'UI-STAR-RANDOM', name: '隨機選取', source: '界面樣例 · UI-v1', condition: '同一池無放回抽取，不按購買金額比較', expected: `${strategy.poolCount} 家合格，選 ${strategy.selectedCount} 家`, actual: '本坑位星星入選', outcome: '通過', effect: '未抽中不等於低分；無競價分' }, dedupe, alloc]
  if (slot.source === 'natural') return [scope, organicEligible, organicScore, dedupe, alloc]
  if (slot.source === 'fallback') return [scope, starShortage, { ...organicEligible, condition: '地域、營業狀態、商品可售、去重' }, organicScore, dedupe, alloc]
  return [scope, starShortage, { stage: 'allocation', id: 'UI-ORG-ELIGIBLE', name: '自然兜底資格', source: '界面樣例 · UI-v1', condition: '自然兜底引用與候選資格', expected: strategy.natural ? '自然兜底已配置' : '此配置示例未配置自然兜底', actual: strategy.natural ? '沒有其他合格候選' : '無可用自然候選', outcome: strategy.natural ? '不足' : '未配置', effect: '不複製商家、不自動擴距、不越出類目' }, dedupe, alloc]
}

function buildStageFacts(strategy: StrategyPreview, slot: SlotPreview, stage: DetailStageKey, evaluationTime: string) {
  if (stage === 'conclusion') return [
    { key: 'merchant', label: '商家', children: `${slot.merchantName ?? '無合格商家'} ${slot.merchantId ?? ''}` },
    { key: 'product', label: '商品', children: slot.productName ? `${slot.productName} ${slot.productId}` : '門店維度，不適用' },
    { key: 'position', label: '坑位 / 展示序號', children: `${slot.position} / ${slot.displayPosition ?? '—'}` },
    { key: 'planned', label: '綁定算法', children: `${slot.plannedName} · ${slot.plannedId}` },
    { key: 'evaluation', label: '評估時刻', children: evaluationTime },
    { key: 'score', label: '得分 / 排序依據', children: slot.score == null ? (slot.source === 'star' ? '不適用（隨機抽取）' : '不適用') : `${slot.score.toFixed(2)} 分` },
  ]
  if (stage === 'recall') return [
    { key: 'scope', label: '業務範圍', children: `${strategy.channel} / ${strategy.content === 'product' ? '商品' : '門店'}` },
    { key: 'source', label: '候選來源', children: slot.source === 'natural' || slot.source === 'fallback' ? '自然流量候選池' : '星星候選池' },
    { key: 'count', label: '原始候選', children: `${slot.source === 'natural' || slot.source === 'fallback' ? strategy.naturalCandidates.length : strategy.candidates.length} 家` },
  ]
  if (stage === 'qualification') return [
    { key: 'criteria', label: '資格條件', children: slot.source === 'natural' || slot.source === 'fallback' ? '地域 / 營業狀態 / 商品可售 / 去重' : '有效權益 / 位置相符 / 允許展示' },
    { key: 'eligible', label: '合格候選', children: `${slot.source === 'natural' || slot.source === 'fallback' ? strategy.naturalCandidates.filter(candidate => candidate.state !== 'expired' && candidate.state !== 'outside').length : strategy.poolCount} 家` },
    { key: 'excluded', label: '排除原則', children: '資格不符不進入下一步' },
  ]
  if (stage === 'ranking') return [
    { key: 'method', label: '選擇方式', children: slot.source === 'star' ? '同池隨機無放回抽取' : slot.source === 'empty' ? '不適用' : '自然權重分直接相加' },
    { key: 'result', label: '本步結果', children: slot.source === 'star' ? `選出 ${strategy.selectedCount} 家` : slot.source === 'empty' ? '無候選' : `${slot.score ?? '—'} 分` },
    { key: 'probability', label: '機率說明', children: slot.source === 'star' ? '未抽中不等於低分' : '不跨算法比較分數' },
  ]
  if (stage === 'allocation') return [
    { key: 'dedupe', label: '去重鍵', children: '履約門店' },
    { key: 'fallback', label: '自然兜底', children: strategy.natural ? '已配置' : '未配置' },
    { key: 'outcome', label: '本步結果', children: slot.source === 'fallback' ? '自然商家補位' : slot.source === 'empty' ? '保留空位' : '本坑位商家入選' },
  ]
  return [
    { key: 'position', label: '最終展示位', children: slot.position },
    { key: 'actual', label: '實際展示算法', children: slot.actualId ? `${slot.actualName} · ${slot.actualId}` : '—' },
    { key: 'distance', label: '直線距離', children: slot.distance },
    { key: 'source', label: '展示來源', children: SOURCE_LABEL[slot.source] },
  ]
}

/** 本次只读参数：按坑位来源给对应口径，不跨来源混写。 */
function buildParams(strategy: StrategyPreview, slot: SlotPreview) {
  const common = [
    { key: 'business', label: '業務線', children: strategy.business === 'delivery' ? '外賣到家' : '團購到店' },
    { key: 'content', label: '內容維度', children: strategy.content === 'product' ? '商品' : '門店' },
    { key: 'fallback', label: '自然兜底', children: strategy.natural ? 'UI-ORGANIC（示例）' : '未配置（示例）' },
    { key: 'dedupe', label: '去重鍵', children: '履約門店（固定展示口徑）' },
    { key: 'version', label: '參數來源', children: 'UI-v1 預製樣例，未讀算法庫' },
  ]
  if (slot.source === 'star') return [{ key: 'exposure', label: '星星曝光方式', children: 'random（固定樣例）' }, { key: 'scoreBasis', label: '計分口徑', children: '隨機抽樣不計分，不生成競價分' }, ...common]
  if (slot.source === 'empty') return [{ key: 'scoreBasis', label: '計分口徑', children: '未進入計分池，無得分' }, ...common]
  return [{ key: 'scoreBasis', label: '計分口徑', children: '商業 + 店鋪 + 平台 直接相加' }, { key: 'distance', label: '距離衰減', children: 'max(0, 100 − 5 × 距離 km)' }, ...common]
}

function EvidenceTable({ rows }: { rows: EvidenceRow[] }) {
  if (!rows.length) return null
  return <>
    <h4 className="wf-insight__subheading">本步驟規則證據</h4>
    <Table size="small" rowKey="id" dataSource={rows} scroll={{ x: 1480 }} pagination={false} columns={[
      { title: '規則編號', dataIndex: 'id', width: 160 },
      { title: '規則名稱', dataIndex: 'name', width: 130 },
      { title: '來源 / 版本', dataIndex: 'source', width: 140 },
      { title: '匹配條件', dataIndex: 'condition', width: 240 },
      { title: '配置值', dataIndex: 'expected', width: 200 },
      { title: '實際值', dataIndex: 'actual', width: 170 },
      { title: '命中結果', dataIndex: 'outcome', width: 110, render: (value: string) => <Tag color={value === '通過' ? 'success' : value === '不足' ? 'warning' : 'default'}>{value}</Tag> },
      { title: '實際處理', dataIndex: 'effect' },
    ]} />
    <p className="wf-insight__muted">UI- 前綴只代表界面展示說明，不冒充正式規則編號或已發布版本。</p>
  </>
}

export default function WaterfallSlotDetail() {
  const navigate = useNavigate()
  const { runId, slotPosition } = useParams<{ runId: string; slotPosition: string }>()
  const { user, hasMenuPermission } = useAuth()
  if (!hasMenuPermission('waterfall-simulation')) return <Result status="403" title="沒有瀑布流推演查看權限" />
  const session = getPreviewSession(`${user?.id}:${user?.username}`)
  const run = runId ? session.runs.get(runId) : undefined
  const position = Number(slotPosition)
  const slot = Number.isInteger(position) && position > 0 ? run?.strategy.slots.find(item => item.position === position) : undefined
  if (!run || !slot) return <div className="content-area wf-insight"><Result status="info" title="演示批次已失效或坑位不存在" subTitle="本階段快照只保留於當前帳號的應用記憶體。刷新或換瀏覽器後不會重新計算來冒充原批次。" extra={<Button type="primary" onClick={() => navigate('/waterfall-simulation')}>返回瀑布流推演</Button>} /></div>
  return <SlotDetail key={`${run.id}:${position}`} run={run} slot={slot} />
}

function SlotDetail({ run, slot }: { run: PreviewRun; slot: SlotPreview }) {
  const navigate = useNavigate()
  const { hasPermission } = useAuth()
  const [stage, setStage] = useState<DetailStageKey>('conclusion')
  const [explanation, setExplanation] = useState(false)
  const [pagination, setPagination] = useState({ page: 1, size: 10 })
  const strategy = run.strategy
  const star = slot.source === 'star'
  const filled = slot.merchantId !== null
  const stages = buildStages(slot)
  const activeStage = stages.find(item => item.key === stage) ?? stages[0]
  const evidence = buildEvidence(strategy, slot)
  const stageEvidence = evidence.filter(item => item.stage === stage)
  // 候选池按本坑位实际考察的池子取：星星坑与缺位坑看星星池，自然与补位坑看自然池
  const starPoolMode = slot.source === 'star' || slot.source === 'empty'
  const allPool = starPoolMode ? strategy.candidates : strategy.naturalCandidates
  const eligiblePool = allPool.filter(candidate => candidate.state !== 'expired' && candidate.state !== 'outside')
  const showCandidateTable = stage === 'recall' || stage === 'qualification' || stage === 'ranking'
  const candidates = stage === 'recall' ? allPool : eligiblePool
  const candidateColumns: TableColumnsType<CandidatePreview> = [
    { key: 'name', title: '候選商家', width: 200, render: (_, candidate) => <div className="wf-insight__id-name"><code>{candidate.id}</code><strong>{candidate.name}</strong></div> },
    { key: 'distance', title: '距離（示例）', dataIndex: 'distance', width: 140 },
    { key: 'score', title: '得分', width: 120, render: (_, candidate) => candidate.score == null ? <span className="wf-insight__muted">不適用</span> : <strong>{candidate.score.toFixed(2)}</strong> },
    { key: 'state', title: '候選去向', width: 160, render: (_, candidate) => <Tag color={candidate.state === 'selected' ? 'success' : candidate.state === 'expired' || candidate.state === 'outside' ? 'error' : 'default'}>{CANDIDATE_LABEL[candidate.state]}</Tag> },
    { key: 'reason', title: '原因（固定樣例）', dataIndex: 'reason' },
  ]
  const selectStage = (key: DetailStageKey) => { setStage(key); setPagination(previous => ({ ...previous, page: 1 })) }
  return <div className="content-area wf-insight">
    <div className="wf-insight__nonprint"><DetailPageHeader title="瀑布流坑位詳情" meta={`第 ${slot.position} 坑位 · ${strategy.name} · ${run.id}`} tags={<Tag color={SOURCE_COLOR[slot.source]}>{SOURCE_LABEL[slot.source]}</Tag>} menuKey="waterfall-simulation" onBack={() => navigate(`/waterfall-simulation?biz=${strategy.business}`)} /></div>
    <div className="wf-insight__stage-nav-card wf-insight__nonprint">
      <CardTitle icon={<NodeIndexOutlined />} tone="info" title="系統執行順序" note="點選步驟查看規則與證據" />
      <nav className="wf-insight__stage-nav" aria-label="系統執行順序">
        {stages.map((item, index) => <button type="button" key={item.key} className="wf-insight__stage-nav-item" aria-current={stage === item.key ? 'step' : undefined} aria-pressed={stage === item.key} onClick={() => selectStage(item.key)}>
          <span className="wf-insight__stage-number">{String(index + 1).padStart(2, '0')}</span>
          <span className="wf-insight__stage-copy"><strong>{item.title}</strong></span>
        </button>)}
      </nav>
    </div>
    <Alert className="wf-insight__notice wf-insight__nonprint" type="info" showIcon message="固定界面快照 · 非正式執行 trace" description={PREVIEW_NOTICE} />
    <div className="action-section wf-insight__nonprint"><div className="action-section-left"><Button disabled={!filled} onClick={() => setExplanation(value => !value)}>{explanation ? '返回完整透視' : '商家解釋版'}</Button>{explanation && hasPermission('waterfall-simulation:export') && <Button className="btn-export" icon={<PrinterOutlined />} onClick={() => window.print()}>列印 / 保存解釋版</Button>}<span className="wf-insight__muted">解釋版只保留目標商家與可讀原因，不展示其他候選</span></div></div>
    {explanation ? <div className="wf-insight__explanation">
      <Tag color="warning">Mock 演示 · 非實際投放憑證</Tag><h3>為什麼出現在第 {slot.position} 位？</h3>
      <p><strong>{slot.productName ?? slot.merchantName}</strong> · {slot.productId ?? slot.merchantId}</p>
      <div className="wf-insight__conclusion">{slot.reason}</div>
      <Descriptions column={1} size="small" items={[{ key: 'source', label: '本次來源', children: SOURCE_LABEL[slot.source] }, { key: 'rule', label: '展示規則', children: slot.ruleCode }, { key: 'ad', label: '廣告狀態（Mock）', children: slot.advertising }, { key: 'time', label: '固定評估時刻', children: run.evaluationTime ?? run.createdAt }]} />
      <div className="wf-insight__watermark">本卡為界面確認樣例，配置、商家與結果未接入真實資料。<br />界面批次：{run.id}<br />展示生成時間：{run.createdAt}</div>
    </div> : <>
      <Section title={activeStage.title} icon={STAGE_ICON[stage]} tone={STAGE_TONE[stage]}>
        <p className="wf-insight__stage-lead">{activeStage.description}</p>
        {stage === 'conclusion' && <div className="wf-insight__conclusion">{slot.reason}</div>}
        <Descriptions column={3} size="small" items={buildStageFacts(strategy, slot, stage, run.evaluationTime ?? run.createdAt)} />
        {showCandidateTable && <>
          <h4 className="wf-insight__subheading">{starPoolMode ? '星星候選池' : '自然候選池'} · {activeStage.title}（固定樣例）</h4>
          <Table<CandidatePreview> size="small" rowKey="id" dataSource={candidates} columns={candidateColumns} scroll={{ x: 980 }} pagination={{ current: pagination.page, pageSize: pagination.size, pageSizeOptions: ['10', '20', '50', '100'], showSizeChanger: true, showQuickJumper: true, showTotal: count => `共 ${count} 家候選`, onChange: (page, size) => setPagination({ page: size !== pagination.size ? 1 : page, size }) }} />
        </>}
        {stage === 'ranking' && slot.score != null && slot.scoreParts && <><h4 className="wf-insight__subheading">自然來源 · 分項與總分（固定樣例）</h4><div className="wf-insight__summary-grid">{slot.scoreParts.map(part => <div className="wf-insight__metric" key={part.name}><span>{part.name}</span><strong>{part.value.toFixed(2)}</strong><span className="wf-insight__muted">{part.explanation}</span></div>)}</div><p>綜合分 = {slot.scoreParts.map(part => part.value).join(' + ')} = <strong>{slot.score.toFixed(2)}</strong>，不另乘維度權重。</p></>}
        {stage === 'allocation' && slot.source === 'fallback' && <Alert type="warning" showIcon message="原廣告來源不足" description={slot.adShortage ?? '原池沒有更多合格候選'} />}
        {stage === 'allocation' && slot.source === 'empty' && <><div className="wf-insight__conclusion">{slot.reason}</div><ul className="wf-insight__bullets"><li>不複製已展示商家湊滿坑位</li><li>不自動擴大距離，也不越出配置類目</li><li>保留邏輯坑位與原因，方便與商家核對</li></ul></>}
        {stage === 'result' && <Table<SlotPreview> size="small" rowKey="position" dataSource={strategy.slots} scroll={{ x: 800 }} pagination={false} columns={[{ title: '邏輯坑位', dataIndex: 'position', width: 100 }, { title: '商家 / 商品', render: (_, item) => item.productName ?? item.merchantName ?? '未填充', width: 180 }, { title: '實際來源', render: (_, item) => <Tag color={SOURCE_COLOR[item.source]}>{SOURCE_LABEL[item.source]}</Tag>, width: 140 }, { title: '處理說明', dataIndex: 'reason' }]} />}
        <EvidenceTable rows={stageEvidence} />
        {stage === 'ranking' && star && <HelpPopover title="合格不代表每批必展示" ariaLabel="星星隨機選取說明" content="本批按合格候選無放回選取。5 家選 3 家時，每家單批入選概率為 60%，不是某個固定坑位的概率；本階段只展示固定抽樣結果，不真正重抽。" />}
      </Section>
      <Section title="廣告權益 · 購買與入選是兩回事" icon={<WalletOutlined />} tone="success">
        <Descriptions column={3} size="small" items={[{ key: 'purchased', label: '是否購買（Mock）', children: slot.purchased == null ? '不適用' : slot.purchased ? '是' : '否' }, { key: 'ad', label: '廣告狀態', children: slot.advertising }, { key: 'remaining', label: '剩餘權益', children: slot.remaining }, { key: 'order', label: '真實訂單', children: '未接入，不查詢真實訂單' }, { key: 'consumption', label: '本次扣款 / 曝光', children: '不扣款，不核銷曝光' }]} />
        <Alert type="info" showIcon message="自然來源也可能買過其他廣告；未抽中不等於廣告已失效" description="星星按有效投放時間展示剩餘時長；投流接入後另顯示剩餘曝光次數，不將兩者混成剩餘天數。" />
      </Section>
      <Section title="本次參數 · 只讀展示，非正式配置" icon={<SettingOutlined />} tone="purple">
        <Descriptions column={3} size="small" items={buildParams(strategy, slot)} />
      </Section>
      <div className="wf-insight__footer"><span>樣例版本：UI-v1</span><span>展示生成時間：{run.createdAt}</span></div>
    </>}
  </div>
}
