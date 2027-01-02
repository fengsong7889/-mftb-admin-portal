/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/* 投流配置公式试算：覆盖率/衰减/相似度/坑位排序/历史曝光比例五处公式的交互式试算。
 * 交互形态对齐自然流量计分面板试算（小按钮+弹层、输入即时重算、只读态仍可用）；
 * 纯函数导出供单测，弹层只做演示计算，不写库、不替代后端重验。 */
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Alert, Button, ConfigProvider, Input, InputNumber, Modal, Radio, Select, Space, Switch, Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import { CalculatorOutlined, DeleteOutlined, PlusOutlined, QuestionCircleOutlined, LineChartOutlined, ShopOutlined, UserOutlined, ClockCircleOutlined, ReloadOutlined, DownOutlined, SafetyOutlined, CheckCircleOutlined } from '@ant-design/icons'
import HelpPopover, { type HelpSection } from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import { MEAL_PERIOD_FIXED_LAYER, MEAL_PERIOD_LAYER_OPTIONS, RANK_TIE_BREAK_OPTIONS, RANK_TIE_TO_FACTOR, TRAFFIC_FIELDS, rankField, trafficOptionKey, trafficUnitKey, type RankPrefix, type TrafficAlgorithmValues } from './config'
import { computeCoverage, decayState, windowScore, evaluateInterestTrial, evaluateClickTrial, collaborativeScores, matchOf, evaluateRecallPool, buildAllPositiveRows, computeSimilarity, normalizeRank, randomTieScore, rankScore, tieBreakOrder, tagSetJaccard, computeExplorationQuotas, type RankNorms, type SimRow, type TagScore, type TrialMerchant, type RankInput, type Neighbor, type TieRaw, type ExplorationQuotaSourceId, type RecallCandidate } from './trialCalcMath'
import { DocFormulaBlock, TrafficMath } from './TrafficMath'
import { usePanelSlot, useDocTrialLabel } from '../AlgorithmForm/panelSlot'

/** 试算触发按钮：只读态父 Form disabled 会连带禁用按钮，试算必须保留可用（对齐自然流量面板）。
 *  导出供全域相似策略新增试算复用：触发形态与弹窗高度口径不得各写一套。 */
export function TrialTrigger({ aria, onClick, label }: { aria: string; onClick: () => void; label?: string }) {
  const { t } = useTranslation()
  const slot = usePanelSlot()
  const button = (
    <Button type="link" size="small" disabled={false} aria-label={aria} icon={<CalculatorOutlined aria-hidden />} onClick={onClick}>
      {label ?? t('recommend.similar.trial.button', { defaultValue: '試算' })}
    </Button>
  )
  // undefined=独立使用原地渲染；null=标题行插槽未就绪暂不渲染；节点就绪则 portal 到模块标题行（左对齐并排，不占正文一行）。
  if (slot === undefined) return button
  if (slot === null) return null
  return createPortal(button, slot)
}

/** 纯说明单入口：本就无试算体的模块（不强行造右栏参数），复用同一按钮文案与弹层，仅展示公式与口径。 */
export function DocOnlyTrial({ title, doc, sections }: { title: string; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const [open, setOpen] = useState(false)
  const label = useDocTrialLabel()
  return (
    <>
      <TrialTrigger aria={`${label}：${title}`} label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title={`${title} · ${label}`} width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <></>
      </TrialModal>
    </>
  )
}

/** 试算弹窗：默认高度与「公式与算例」弹层一致（min(72vh, 760px)），两个入口的弹窗等高；
 *  内容装不下时在弹窗内滚动，不再出现「弹窗很矮要反复上下滑」。数据量大的试算（相似度/点击后推荐）传更高值。
 *  doc/sections：合并入口后，原「公式与算例」的补充内容并入本弹窗，渲染在双栏之下（全宽）。 */
export function TrialModal({ open, onClose, title, width = 600, maxHeight = 'min(72vh, 760px)', centered = false, footer = null, children, doc, sections }: { open: boolean; onClose: () => void; title: string; width?: number | string; maxHeight?: number | string; centered?: boolean; footer?: ReactNode; children: ReactNode; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const hasDoc = doc != null || (sections != null && sections.length > 0)
  return (
    <Modal open={open} onCancel={onClose} footer={footer} width={width} centered={centered} title={title}
      styles={{ body: { maxHeight, overflowY: 'auto' } }}>
      <ConfigProvider componentDisabled={false}>
        <div className="traffic-trial">
          {children}
          {hasDoc && (
            <div className="algorithm-formula-examples__body traffic-trial__doc">
              {doc}
              {sections?.map((section, index) => (
                <section key={index} className={`algorithm-formula-examples__section algorithm-formula-examples__section--${section.tone ?? 'neutral'}`}>
                  {section.label && <h4>{section.label}</h4>}
                  {typeof section.body === 'string' ? <p>{section.body}</p> : section.body}
                </section>
              ))}
            </div>
          )}
        </div>
      </ConfigProvider>
    </Modal>
  )
}

const newRandomSeed = () => Math.floor(Math.random() * 0xffffffff)

export function Num({ label, value, onChange, min, max, step, unit, labelHelp }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; labelHelp?: ReactNode
}) {
  return (
    <label className="traffic-trial__field">
      <span>{label}{labelHelp}</span>
      {/* 显式 aria-label：包装 label 内嵌数值控件的可访问名在不同渲染环境下不稳定，试算输入需确定性命名。 */}
      <InputNumber size="small" aria-label={label} value={value} min={min} max={max} step={step} style={{ width: 110 }} addonAfter={unit} onChange={v => onChange(typeof v === 'number' ? v : 0)} />
    </label>
  )
}

/** 热度来源证据：只列出双方均达标交集标签的商家有效分，直接展示 H 的合计过程。 */
function TagHeatEvidence({ name, rows }: { name: string; rows: SimRow[] }) {
  const matched = rows.filter(row => row.a > 0 && row.b > 0)
  const heat = matched.reduce((sum, row) => sum + row.a, 0)
  return (
    <div className="traffic-trial__row">
      <strong>{name} 热度来源</strong>
      <span>{matched.length > 0 ? `${matched.map(row => `${row.label}(${row.a})`).join(' + ')} → H = ${heat}` : '无双方达标交集标签 → H = 0'}</span>
    </div>
  )
}

/** 覆盖率试算：输入用户达标标签总数与商家覆盖数，即时看覆盖率与门槛判定。 */
export function CoverageTrial({ values, doc, sections }: { values: Partial<TrafficAlgorithmValues>; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const { t } = useTranslation()
  const label = useDocTrialLabel()
  const [open, setOpen] = useState(false)
  const [total, setTotal] = useState(5)
  const [covered, setCovered] = useState(2)
  const enabled = values.coverageFilterEnabled === true
  const threshold = enabled ? (values.matchThreshold ?? 30) : 0
  const valid = covered <= total
  const cov = computeCoverage(covered, total)
  const pass = valid && covered > 0 && (threshold === 0 || cov >= threshold)
  return (
    <>
      <TrialTrigger aria="覆盖率试算" label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title="覆盖率试算" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">① 覆盖率公式</div>
              <DocFormulaBlock specId="coverage" />
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 准入判定</div>
              <p className="traffic-trial__note">开启最低覆盖比例时须达到阈值；关闭时仍须至少命中一个共同达标标签。实际推荐还受质量、配送、时段及频控约束。</p>
            </div>
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">配置输入</div>
              <div className="traffic-trial__fields">
                <Num label={t('recommend.trafficCfg.trial.t23', { defaultValue: '用户达标偏好标签总数' })} value={total} onChange={setTotal} min={0} max={50} unit={t(trafficUnitKey('个'), { defaultValue: '个' })} />
                <Num label={t('recommend.trafficCfg.trial.t24', { defaultValue: '商家覆盖的偏好标签数' })} value={covered} onChange={setCovered} min={0} max={50} unit={t(trafficUnitKey('个'), { defaultValue: '个' })} />
              </div>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">代入计算与结果</div>
              <div className="traffic-trial__formula">{!valid ? '请修正输入' : total === 0 ? '|B| = 0：按约定 coverage = 0，转冷启动' : `coverage = min(100, ${covered} ÷ ${total} × 100) = ${cov.toFixed(2)}%`}</div>
              <div className="traffic-trial__result">
                <span>{enabled ? `最低覆盖比例 ${threshold}%` : '覆盖过滤关闭（仍须共同标签）'}</span>
                <Tag color={pass ? 'success' : 'error'}>{!valid ? '覆盖数量不能大于总数' : total === 0 ? '无偏好，走冷启动' : pass ? '满足标签准入' : '不满足标签准入'}</Tag>
              </div>
            </div>
          </div>
        </div>
      </TrialModal>
    </>
  )
}

/** 窗口口径对照面板：仅在策略开启计分窗口时渲染。以「炸鸡历史爆品（已出窗）vs 鸡翅近期主推」两标签算例，
 *  实时计算窗口有效分与现行线性衰减有效分的翻转；纯演示，不写库。 */
function WindowContrastPanel({ windowDays, cap, decayDays, decayPoints, clearDays }: {
  windowDays: number; cap: number; decayDays: number; decayPoints: number; clearDays: number | null
}) {
  const { t } = useTranslation()
  const [burst, setBurst] = useState(50000)
  const [recent, setRecent] = useState(300)
  const fried = windowScore([{ daysAgo: windowDays, points: burst }], windowDays, cap)
  const wings = windowScore([{ daysAgo: 0, points: recent }], windowDays, cap)
  const friedLegacy = decayState(burst, windowDays, decayDays, decayPoints, 0, clearDays, 0).score
  const wingsLegacy = decayState(recent, 0, decayDays, decayPoints, 0, clearDays, 0).score
  const heatLegacy = friedLegacy + wingsLegacy
  const heatWindow = fried.effective + wings.effective
  return <AlgorithmSection title={t('recommend.tagDecay.window.contrastTitle', { defaultValue: '計分窗口口徑對照' })} icon={<LineChartOutlined />} tone="strategy"
    extra={<Button size="small" disabled={false} onClick={() => { setBurst(50000); setRecent(300) }}>{t('recommend.tagDecay.window.preset', { defaultValue: '爆品切換算例' })}</Button>}>
    <div className="decay-trial-grid">
      <div className="decay-trial-field"><span className="decay-trial-field__label">{t('recommend.tagDecay.window.burstLabel', { defaultValue: '炸鸡歷史加分（已出窗）' })}</span>
        <InputNumber aria-label={t('recommend.tagDecay.window.burstLabel', { defaultValue: '炸鸡歷史加分（已出窗）' })} value={burst} min={0} max={100000} onChange={v => setBurst(typeof v === 'number' ? v : 0)} /></div>
      <div className="decay-trial-field"><span className="decay-trial-field__label">{t('recommend.tagDecay.window.recentLabel', { defaultValue: '鸡翅近期加分（窗口內）' })}</span>
        <InputNumber aria-label={t('recommend.tagDecay.window.recentLabel', { defaultValue: '鸡翅近期加分（窗口內）' })} value={recent} min={0} max={100000} onChange={v => setRecent(typeof v === 'number' ? v : 0)} /></div>
    </div>
    <table className="decay-trial-contrast">
      <thead><tr><th>{t('recommend.tagDecay.window.colTag', { defaultValue: '標籤' })}</th><th>{t('recommend.tagDecay.window.colRaw', { defaultValue: '原始累計' })}</th><th>{t('recommend.tagDecay.window.colWindow', { defaultValue: '窗口有效分' })}</th><th>{t('recommend.tagDecay.window.colLegacy', { defaultValue: '現行衰減有效分' })}</th></tr></thead>
      <tbody>
        <tr><td>{t('recommend.tagDecay.window.fried', { defaultValue: '炸鸡（歷史爆品）' })}</td><td>{burst}</td><td>{fried.effective}</td><td>{friedLegacy}</td></tr>
        <tr><td>{t('recommend.tagDecay.window.wings', { defaultValue: '鸡翅（近期主推）' })}</td><td>{recent}</td><td>{wings.effective}</td><td>{wingsLegacy}</td></tr>
      </tbody>
    </table>
    <p className="traffic-trial__note">{t('recommend.tagDecay.window.contrastNote', { defaultValue: '窗口 W = {{window}} 天、單標籤上限 = {{cap}} 分。供給強度（tagHeat）由現行 {{heatLegacy}} 分（炸鸡主導）翻轉為窗口 {{heatWindow}} 分（鸡翅主導）；歷史爆品出窗即歸零，不再鎖死推薦。', window: windowDays, cap, heatLegacy, heatWindow })}</p>
  </AlgorithmSection>
}

/** 衰减试算：对齐自然流量计分面板的宽敞弹层（760 居中 + 模块分区 + 快捷案例 + 统一宽输入）。
 * 选商家/用户侧读当前全局配置，输入初始分/经过天数/闲置天数即时重算；只读态仍可用。 */
export function DecayTrial({ values, scopeLabel, showQualification = true, presentation = 'default' }: {
  values: Partial<TrafficAlgorithmValues> & { merchantScoreWindowDays?: number | null; userScoreWindowDays?: number | null; merchantSaturationCap?: number; userSaturationCap?: number }; scopeLabel?: string; showQualification?: boolean; presentation?: 'default' | 'workbench'
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<'merchant' | 'user'>('merchant')
  const [initial, setInitial] = useState(12)
  const [elapsed, setElapsed] = useState(30)
  const [idleDays, setIdleDays] = useState(0)
  // 去全局后不再有「全局預設」兜底名：未传业务标签时退回策略中心自身的名称。
  const policyName = scopeLabel ?? t('recommend.tagDecay.title')
  const cases = [
    { name: t('recommend.tagDecay.trial.newMerchant'), side: 'merchant' as const, initial: 12, elapsed: 7, idle: 0 },
    { name: t('recommend.tagDecay.trial.repeatUser'), side: 'user' as const, initial: 40, elapsed: 30, idle: 2 },
    { name: t('recommend.tagDecay.trial.idleBoundary'), side: 'merchant' as const, initial: 12, elapsed: 30, idle: 30 },
  ]
  const decayDays = (side === 'merchant' ? values.merchantDecayDays : values.userDecayDays) ?? 7
  const decayPoints = (side === 'merchant' ? values.merchantDecayPoints : values.userDecayPoints) ?? 1
  const clearDays = (side === 'merchant' ? values.merchantTagIdleClearDays : values.userTagIdleClearDays) ?? null
  const windowDays = (side === 'merchant' ? values.merchantScoreWindowDays : values.userScoreWindowDays) ?? null
  const cap = (side === 'merchant' ? values.merchantSaturationCap : values.userSaturationCap) ?? (side === 'merchant' ? 50000 : 1000)
  const minimum = (side === 'merchant' ? values.merchantPreferenceMinScore : values.userPreferenceMinScore) ?? 10
  const { steps, score, expired, qualified } = decayState(initial, elapsed, decayDays, decayPoints, idleDays, clearDays, minimum)
  const reset = () => { setSide('merchant'); setInitial(12); setElapsed(30); setIdleDays(0) }
  const field = (label: string, control: ReactNode) => (
    <div className="decay-trial-field"><span className="decay-trial-field__label">{label}</span>{control}</div>
  )
  // 策略页显式启用工作台布局；共用原有试算状态与公式，不影响算法配置页的呈现。
  // 工作台文案复用标签策略命名空间，样式由策略页自身加载，不依赖访问其它路由。
  if (presentation === 'workbench') {
    const positive = showQualification ? qualified : score > 0
    return <>
      <TrialTrigger aria={t('recommend.tagDecay.trial.aria')} label={t('recommend.similar.trial.button')} onClick={() => setOpen(true)} />
      <Modal className="tag-decay-trial-modal" open={open} onCancel={() => setOpen(false)} centered
        width="min(1040px, calc(100vw - 32px))" styles={{ body: { maxHeight: 'calc(100dvh - 210px)', overflowY: 'auto' } }}
        title={<div className="tag-decay-trial__title">
          <span className="tag-decay-trial__title-icon"><CalculatorOutlined aria-hidden /></span>
          <div><div>{t('recommend.tagDecay.trial.title', { name: policyName })}</div><p>{t('recommend.tagDecay.workbench.subtitle')}</p></div>
        </div>}
        footer={<div className="tag-decay-trial__footer">
          <span><SafetyOutlined aria-hidden />{t('recommend.tagDecay.workbench.localOnly')}</span>
          <div className="tag-decay-trial__footer-actions">
            <Button disabled={false} icon={<ReloadOutlined />} onClick={reset}>{t('recommend.tagDecay.trial.reset')}</Button>
            <Button disabled={false} type="primary" onClick={() => setOpen(false)}>{t('recommend.tagDecay.trial.close')}</Button>
          </div>
        </div>}>
        <ConfigProvider componentDisabled={false}>
          <div className="tag-decay-trial">
            <div className="tag-decay-trial__policy" aria-label={t('recommend.tagDecay.workbench.policyAria')}>
              <div><span>{t('recommend.tagDecay.workbench.scope')}</span><strong>{policyName}</strong></div>
              <div><span>{t('recommend.tagDecay.workbench.decaySide', { side: side === 'merchant' ? t('recommend.tagDecay.sideMerchant') : t('recommend.tagDecay.sideUser') })}</span><strong>{t('recommend.tagDecay.previewDecay', { days: decayDays, points: decayPoints })}</strong></div>
              <div><span>{t('recommend.tagDecay.idleTitle')}</span><strong>{clearDays === null ? t('recommend.tagDecay.noCleanup') : t('recommend.tagDecay.previewIdle', { days: clearDays })}</strong></div>
            </div>
            <div className="tag-decay-trial__workspace">
              <AlgorithmSection className="tag-decay-trial__input" title={t('recommend.tagDecay.trial.input')} icon={<CalculatorOutlined />} tone="info">
                <div className="tag-decay-trial__fields">
                  <div className="tag-decay-trial__field">
                    <span className="tag-decay-trial__label">{t('recommend.tagDecay.workbench.subject')}</span>
                    <Radio.Group className="tag-decay-trial__side" aria-label={t('recommend.tagDecay.workbench.subject')} value={side} onChange={event => setSide(event.target.value)}>
                      <Radio.Button value="merchant"><ShopOutlined aria-hidden />{t('recommend.tagDecay.sideMerchant')}</Radio.Button>
                      <Radio.Button value="user"><UserOutlined aria-hidden />{t('recommend.tagDecay.sideUser')}</Radio.Button>
                    </Radio.Group>
                    <span className="tag-decay-trial__help">{t('recommend.tagDecay.workbench.subjectHint')}</span>
                  </div>
                  <label className="tag-decay-trial__field">
                    <span className="tag-decay-trial__label">{t('recommend.tagDecay.trial.initial')}</span>
                    <InputNumber size="large" aria-label={t('recommend.tagDecay.trial.initial')} value={initial} min={0} max={1000}
                      suffix={<span className="tag-decay-unit">{t(trafficUnitKey('分'), { defaultValue: '分' })}</span>} onChange={v => setInitial(typeof v === 'number' ? v : 0)} />
                    <span className="tag-decay-trial__help">{t('recommend.tagDecay.workbench.initialHint')}</span>
                  </label>
                  <label className="tag-decay-trial__field">
                    <span className="tag-decay-trial__label">{t('recommend.tagDecay.trial.elapsed')}</span>
                    <InputNumber size="large" aria-label={t('recommend.tagDecay.trial.elapsed')} value={elapsed} min={0} max={365}
                      suffix={<span className="tag-decay-unit">{t(trafficUnitKey('天'), { defaultValue: '天' })}</span>} onChange={v => setElapsed(typeof v === 'number' ? v : 0)} />
                    <span className="tag-decay-trial__help">{t('recommend.tagDecay.workbench.elapsedHint')}</span>
                  </label>
                  <label className="tag-decay-trial__field">
                    <span className="tag-decay-trial__label">{t('recommend.tagDecay.trial.idle')}</span>
                    <InputNumber size="large" aria-label={t('recommend.tagDecay.trial.idle')} value={idleDays} min={0} max={365}
                      suffix={<span className="tag-decay-unit">{t('recommend.dayUnit')}</span>} onChange={v => setIdleDays(typeof v === 'number' ? v : 0)} />
                    <span className="tag-decay-trial__help">{t('recommend.tagDecay.workbench.idleHint')}</span>
                  </label>
                </div>
                <div className="tag-decay-trial__examples">
                  <div className="tag-decay-trial__examples-heading"><strong>{t('recommend.tagDecay.workbench.casesTitle')}</strong><span>{t('recommend.tagDecay.workbench.casesHint')}</span></div>
                  <div className="tag-decay-trial__cases">
                    {cases.map((c, index) => {
                      const selected = side === c.side && initial === c.initial && elapsed === c.elapsed && idleDays === c.idle
                      return <Button key={c.name} className={`tag-decay-trial__case${selected ? ' tag-decay-trial__case--selected' : ''}`} aria-label={c.name} aria-pressed={selected}
                        onClick={() => { setSide(c.side); setInitial(c.initial); setElapsed(c.elapsed); setIdleDays(c.idle) }}>
                        <span className="tag-decay-trial__case-icon">{index === 2 ? <ClockCircleOutlined aria-hidden /> : c.side === 'merchant' ? <ShopOutlined aria-hidden /> : <UserOutlined aria-hidden />}</span>
                        <span className="tag-decay-trial__case-text"><strong>{c.name}</strong><span>{t('recommend.tagDecay.workbench.caseValues', { initial: c.initial, elapsed: c.elapsed, idle: c.idle })}</span></span>
                        {selected && <CheckCircleOutlined className="tag-decay-trial__case-check" aria-hidden />}
                      </Button>
                    })}
                  </div>
                </div>
              </AlgorithmSection>
              <AlgorithmSection className="tag-decay-trial__output" title={t('recommend.tagDecay.trial.result')} icon={<LineChartOutlined />} tone="strategy"
                extra={<HelpPopover title={t('recommend.tagDecay.workbench.resultHelpTitle')} ariaLabel={t('recommend.tagDecay.workbench.resultHelpAria')} content={showQualification ? t('recommend.tagDecay.trial.threshold', { minimum }) : t('recommend.tagDecay.trial.noThreshold')} />}>
                <div className={`tag-decay-trial__score${positive ? ' tag-decay-trial__score--positive' : ''}`} role="status" aria-live="polite" aria-atomic="true">
                  <div className="tag-decay-trial__score-heading"><span>{t('recommend.tagDecay.trial.effective')}</span><span className="tag-decay-trial__live">{t('recommend.tagDecay.workbench.liveResult')}</span></div>
                  <div className="tag-decay-trial__score-value"><strong>{score}</strong><span>{t(trafficUnitKey('分'), { defaultValue: '分' })}</span></div>
                  <Tag color={positive ? 'success' : 'default'}>{expired ? t('recommend.tagDecay.trial.expired') : score === 0 ? t('recommend.tagDecay.trial.zero') : !showQualification ? t('recommend.tagDecay.trial.positive') : qualified ? t('recommend.tagDecay.trial.qualified') : t('recommend.tagDecay.trial.below')}</Tag>
                </div>
                <div className="tag-decay-trial__calculation">
                  <h4>{t('recommend.tagDecay.workbench.calculation')}</h4>
                  <ol className="tag-decay-trial__steps">
                    <li><span className="tag-decay-trial__step-index">1</span><div><span>{t('recommend.tagDecay.workbench.completeSteps')}</span><code>steps = ⌊{elapsed} ÷ {decayDays}⌋ = {steps}</code></div></li>
                    <li><span className="tag-decay-trial__step-index">2</span><div><span>{t('recommend.tagDecay.workbench.subtractStep')}</span><code>score(t) = max(0, {initial} − {steps} × {decayPoints})</code></div></li>
                    <li><span className="tag-decay-trial__step-index">3</span><div><span>{t('recommend.tagDecay.workbench.idleCheck')}</span><strong>{clearDays === null ? t('recommend.tagDecay.noCleanup') : `idle = ${idleDays} ${t('recommend.dayUnit')}，C = ${clearDays} ${t('recommend.dayUnit')} · ${expired ? t('recommend.tagDecay.workbench.idleTriggered') : t('recommend.tagDecay.workbench.idlePending')}`}</strong></div></li>
                  </ol>
                  <p className="tag-decay-trial__conclusion">{expired ? t('recommend.tagDecay.trial.afterIdle', { days: clearDays }) : t('recommend.tagDecay.trial.afterDecay')}，{t('recommend.tagDecay.trial.effective')} = {score}</p>
                </div>
              </AlgorithmSection>
            </div>
            {windowDays !== null && <WindowContrastPanel windowDays={windowDays} cap={cap} decayDays={decayDays} decayPoints={decayPoints} clearDays={clearDays} />}
            <details className="tag-decay-trial__notes">
              <summary><QuestionCircleOutlined aria-hidden /><h3>{t('recommend.tagDecay.trial.notes')}</h3><span>{t('recommend.tagDecay.workbench.notesSummary')}</span><DownOutlined className="tag-decay-trial__notes-arrow" aria-hidden /></summary>
              <div className="tag-decay-trial__notes-body">
                <p>{t('recommend.tagDecay.trial.formula')}</p>
                <DocFormulaBlock specId="decaySteps" showExample={false} />
                <DocFormulaBlock specId="decayScore" showExample={false} />
                <DocFormulaBlock specId="decayFinal" />
                <p>{t('recommend.tagDecay.trial.idleNote', { days: clearDays ?? t('recommend.tagDecay.noCleanup') })}</p>
                <p>{showQualification ? t('recommend.tagDecay.trial.threshold', { minimum }) : t('recommend.tagDecay.trial.noThreshold')}</p>
                <p>{t('recommend.tagDecay.trial.boundary')}</p>
              </div>
            </details>
          </div>
        </ConfigProvider>
      </Modal>
    </>
  }
  return (
    <>
      <TrialTrigger aria={t('recommend.tagDecay.trial.aria')} label={t('recommend.similar.trial.button')} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title={t('recommend.tagDecay.trial.title', { name: policyName })} width={760} centered maxHeight="70vh"
        footer={<Space><Button onClick={reset}>{t('recommend.tagDecay.trial.reset')}</Button><Button onClick={() => setOpen(false)}>{t('recommend.tagDecay.trial.close')}</Button></Space>}>
        <AlgorithmSection title={t('recommend.tagDecay.trial.input')} icon={<CalculatorOutlined />} tone="info">
          <div className="decay-trial-grid">
            {field(t('recommend.tagDecay.trial.side'), <Select value={side} onChange={setSide} options={[{ label: t('recommend.trafficCfg.merchant', { defaultValue: '商家' }), value: 'merchant' }, { label: t('recommend.trafficCfg.user', { defaultValue: '用户' }), value: 'user' }]} />)}
            {field(t('recommend.tagDecay.trial.initial'), <InputNumber aria-label={t('recommend.tagDecay.trial.initial')} value={initial} min={0} max={1000} suffix={<span className="traffic-config__unit">{t(trafficUnitKey('分'), { defaultValue: '分' })}</span>} onChange={v => setInitial(typeof v === 'number' ? v : 0)} />)}
            {field(t('recommend.tagDecay.trial.elapsed'), <InputNumber aria-label={t('recommend.tagDecay.trial.elapsed')} value={elapsed} min={0} max={365} suffix={<span className="traffic-config__unit">{t(trafficUnitKey('天'), { defaultValue: '天' })}</span>} onChange={v => setElapsed(typeof v === 'number' ? v : 0)} />)}
            {field(t('recommend.tagDecay.trial.idle'), <InputNumber aria-label={t('recommend.tagDecay.trial.idle')} value={idleDays} min={0} max={365} suffix={<span className="traffic-config__unit">{t('recommend.dayUnit')}</span>} onChange={v => setIdleDays(typeof v === 'number' ? v : 0)} />)}
          </div>
          <p className="decay-trial-hint">{t('recommend.tagDecay.trial.scope', { name: policyName, days: decayDays, points: decayPoints, clearDays: clearDays ?? t('recommend.tagDecay.noCleanup') })}</p>
          <div className="decay-trial-cases">
            {cases.map(c => <Button key={c.name} size="small" aria-label={c.name}
              onClick={() => { setSide(c.side); setInitial(c.initial); setElapsed(c.elapsed); setIdleDays(c.idle) }}>{c.name}</Button>)}
          </div>
        </AlgorithmSection>
        <AlgorithmSection title={t('recommend.tagDecay.trial.result')} icon={<LineChartOutlined />} tone="strategy">
          <div className="decay-trial-calc">
            <div className="traffic-trial__formula">score(t) = max(0, {initial} − {steps} × {decayPoints})；{expired ? t('recommend.tagDecay.trial.afterIdle', { days: clearDays }) : t('recommend.tagDecay.trial.afterDecay')} {t('recommend.tagDecay.trial.effective')} = {score}</div>
            <div className="traffic-trial__result">
              <span className={`organic-score-value ${(showQualification ? qualified : score > 0) ? 'organic-score-value--bonus' : 'organic-score-value--disabled'}`}>
                <span className="organic-score-value__badge">{t('recommend.tagDecay.trial.effective')}</span>
                <span className="organic-score-value__number">{score}</span>
              </span>
              <Tag color={(showQualification ? qualified : score > 0) ? 'success' : 'default'}>{expired ? t('recommend.tagDecay.trial.expired') : score === 0 ? t('recommend.tagDecay.trial.zero') : !showQualification ? t('recommend.tagDecay.trial.positive') : qualified ? t('recommend.tagDecay.trial.qualified') : t('recommend.tagDecay.trial.below')}</Tag>
            </div>
            <p className="traffic-trial__note">{showQualification ? t('recommend.tagDecay.trial.threshold', { minimum }) : t('recommend.tagDecay.trial.noThreshold')}</p>
          </div>
        </AlgorithmSection>
        {windowDays !== null && <WindowContrastPanel windowDays={windowDays} cap={cap} decayDays={decayDays} decayPoints={decayPoints} clearDays={clearDays} />}
        <AlgorithmSection title={t('recommend.tagDecay.trial.notes')} icon={<QuestionCircleOutlined />} tone="info">
          <p className="algorithm-form__hint">{t('recommend.tagDecay.trial.formula')}</p>
          <DocFormulaBlock specId="decaySteps" showExample={false} />
          <DocFormulaBlock specId="decayScore" showExample={false} />
          <DocFormulaBlock specId="decayFinal" />
          <p className="algorithm-form__hint">{t('recommend.tagDecay.trial.idleNote', { days: clearDays ?? t('recommend.tagDecay.noCleanup') })}</p>
          <p className="algorithm-form__hint">{t('recommend.tagDecay.trial.boundary')}</p>
        </AlgorithmSection>
      </TrialModal>
    </>
  )
}

type MerchantDemo = TrialMerchant
const DEMO_USER: TagScore[] = [
  { label: '汉堡', score: 12 },
  { label: '鸡翅', score: 10 },
  { label: '甜品', score: 30 },
  { label: '沙拉', score: 15 },
  { label: '奶茶', score: 4 },
]
const DEMO_MERCHANTS: MerchantDemo[] = [
  { id: 'A', paid: true, category: '快餐', name: '商家 A', tags: [{ label: '汉堡', score: 90 }, { label: '鸡翅', score: 50 }, { label: '甜品', score: 55 }, { label: '奶茶', score: 80 }], remaining: 900, total: 1000, quality: 4, distance: 4 },
  { id: 'B', paid: true, category: '快餐', name: '商家 B', tags: [{ label: '汉堡', score: 60 }, { label: '沙拉', score: 20 }, { label: '奶茶', score: 70 }], remaining: 1900, total: 10000, quality: 4, distance: 2 },
  { id: 'C', paid: true, category: '快餐', name: '商家 C', tags: [{ label: '汉堡', score: 40 }, { label: '鸡翅', score: 55 }, { label: '甜品', score: 60 }], remaining: 400, total: 2000, quality: 4.5, distance: 1 },
  { id: 'D', category: '快餐', name: '商家 D（未购）', tags: [{ label: '汉堡', score: 95 }, { label: '鸡翅', score: 60 }, { label: '甜品', score: 65 }], remaining: 500, total: 1000, quality: 4.8, distance: 1, paid: false },
  { id: 'E', paid: true, category: '快餐', name: '商家 E（暂无评分）', tags: [{ label: '汉堡', score: 70 }, { label: '甜品', score: 55 }], remaining: 300, total: 1000, quality: 0, distance: 2, qualityKnown: false },
]
const DEMO_MAX_DISTANCE = 5

/** 统一探索配额试算：三类来源同以本广告总坑位 L 为分母，合计受共享上限与固定优先级约束。
 * triggerAria 供同一组件被多个面板复用时区分入口；可见文本统一用默认「試算」。 */
export function ExplorationQuotaTrial({ values, triggerAria = '探索配额试算', doc, sections }: { values: Partial<TrafficAlgorithmValues>; triggerAria?: string; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const [open, setOpen] = useState(false)
  const label = useDocTrialLabel()
  const initial = (): { totalSlots: number; capPercent: number; collaborative: QuotaSourceLocal; quasiEmpty: QuotaSourceLocal; merchantColdStart: QuotaSourceLocal } => ({
    totalSlots: 10,
    capPercent: values.explorationCapPercent ?? 30,
    collaborative: { enabled: values.matchingUserSimilarEnabled === true, mode: (values.matchingUserSimilarMode ?? 'fill') as QuotaSourceLocal['mode'], ratio: values.matchingUserSimilarRatio ?? 10, slots: values.matchingUserSimilarSlots ?? 1, candidates: null },
    quasiEmpty: { enabled: values.quasiEmptyEnabled === true, mode: (values.quasiEmptyReserveMode ?? 'ratio') as QuotaSourceLocal['mode'], ratio: values.quasiEmptyRatio ?? 10, slots: values.quasiEmptySlots ?? 1, candidates: null },
    merchantColdStart: { enabled: values.merchantColdStartEnabled === true, mode: (values.merchantColdStartReserveMode ?? 'ratio') as QuotaSourceLocal['mode'], ratio: values.merchantColdStartRatio ?? 10, slots: values.merchantColdStartSlots ?? 1, candidates: null },
  })
  const [local, setLocal] = useState(initial)
  const sourceLabel: Record<ExplorationQuotaSourceId, string> = { collaborative: '用户协同补充', quasiEmpty: '准空弱相关', merchantColdStart: '商家冷启动' }
  const setSource = (id: ExplorationQuotaSourceId, patch: Partial<QuotaSourceLocal>) => setLocal(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  const result = computeExplorationQuotas(local.totalSlots, local.capPercent, [
    { id: 'collaborative', ...local.collaborative },
    { id: 'quasiEmpty', ...local.quasiEmpty },
    { id: 'merchantColdStart', ...local.merchantColdStart },
  ])
  const sourceControl = (id: ExplorationQuotaSourceId) => {
    const source = local[id]
    const modes = id === 'collaborative'
      ? [{ value: 'fill', label: '不足时补充' }, { value: 'ratio', label: '按比例预留' }, { value: 'fixed', label: '固定坑位' }]
      : [{ value: 'ratio', label: '按比例预留' }, { value: 'fixed', label: '固定坑位' }]
    return (
      <div className="traffic-trial__module" key={id}>
        <div className="traffic-trial__module-title">
          <Switch size="small" checked={source.enabled} onChange={enabled => setSource(id, { enabled })} /> {sourceLabel[id]}
        </div>
        <div className="traffic-trial__fields">
          <label className="traffic-trial__field"><span>预留方式</span><Select size="small" value={source.mode} onChange={mode => setSource(id, { mode })} options={modes} style={{ width: 150 }} /></label>
          {source.mode === 'ratio' && <Num label="请求比例" value={source.ratio} onChange={ratio => setSource(id, { ratio })} min={1} max={50} unit="%" />}
          {source.mode === 'fixed' && <Num label="固定请求" value={source.slots} onChange={slots => setSource(id, { slots })} min={1} max={10} unit="个" />}
          <label className="traffic-trial__field"><span>候选数（空=不限）</span><InputNumber size="small" value={source.candidates} onChange={candidates => setSource(id, { candidates })} min={0} max={100000} style={{ width: 130 }} placeholder="不限" /></label>
        </div>
        {source.mode === 'fill' && <p className="traffic-trial__note">不足时补充不参与探索预留，只在直接匹配填不满时补缺口。</p>}
      </div>
    )
  }
  return (
    <>
      <TrialTrigger aria={triggerAria} label={label} onClick={() => { setLocal(initial()); setOpen(true) }} />
      <TrialModal open={open} onClose={() => setOpen(false)} title="探索预留共享配额试算" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">① 统一配额规则</div>
              <div className="traffic-trial__formula"><TrafficMath display={false} latex={'E = \\left\\lfloor \\frac{L \\times C}{100} \\right\\rfloor'} /></div>
              <p className="traffic-trial__note">L＝本广告本轮实际可用坑位；C＝共享探索总上限（默认 30%，硬上限 50%）；E＝三类探索来源合计最多预留坑位。</p>
              <p className="traffic-trial__note">比例请求：⌊L×r÷100⌋；固定请求：min(X,L)。三类各自计算，不逐层扣减剩余坑位。</p>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 封顶与优先级</div>
              <p className="traffic-trial__note">匹配主路先保留 L−E；探索内部按「用户协同 &gt; 准空弱相关 &gt; 商家冷启动」分配，低优先级先被压缩。</p>
              <p className="traffic-trial__note">候选不足释放的名额先让给后续探索来源，仍有余量回补匹配；任何情况下探索合计不超过 E。</p>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">③ 边界示例</div>
              <p className="traffic-trial__note">L=10、C=30% → E=3；三项均请求 10% 时各得 1，匹配保底 7。</p>
              <p className="traffic-trial__note">L=10、三项均固定 2 → 协同 2、准空 1、冷启动 0，匹配保底 7。</p>
              <p className="traffic-trial__note">L=3、C=30% → E=0；固定请求也会被统一护栏截为 0，3 个坑位全部归匹配。</p>
            </div>
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">试算输入</div>
              <div className="traffic-trial__fields">
                <Num label="本广告可用坑位 L" value={local.totalSlots} onChange={totalSlots => setLocal(prev => ({ ...prev, totalSlots }))} min={0} max={1000} unit="个" />
                <Num label="共享总上限 C" value={local.capPercent} onChange={capPercent => setLocal(prev => ({ ...prev, capPercent }))} min={10} max={50} unit="%" />
              </div>
            </div>
            {sourceControl('collaborative')}
            {sourceControl('quasiEmpty')}
            {sourceControl('merchantColdStart')}
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">④ 配额分配结果</div>
              <div className="traffic-quota-table-wrap">
                <table className="traffic-quota-table">
                  <thead><tr><th>来源</th><th>请求</th><th>优先级初配</th><th>候选数</th><th>最终占位</th><th>说明</th></tr></thead>
                  <tbody>{result.rows.map(row => (
                    <tr key={row.id}><th>{sourceLabel[row.id]}</th><td>{row.requested}</td><td>{row.initialQuota}</td><td>{row.candidates ?? '不限'}</td><td>{row.finalSlots}</td><td>{row.note}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="traffic-trial__result">
                <Tag color="processing">共享上限 E={result.capSlots}；探索合计 {result.reservedSlots}；匹配主路 {result.matchSlots}</Tag>
              </div>
              <p className="traffic-trial__note">请求合计 {result.requestedTotal}；{result.truncated ? '已发生共享上限/优先级裁剪。' : '未发生超限裁剪。'} 最终探索占位 {result.reservedSlots}/{result.capSlots}，匹配主路保底 {result.totalSlots - result.capSlots}。</p>
            </div>
          </div>
        </div>
      </TrialModal>
    </>
  )
}

type QuotaSourceLocal = { enabled: boolean; mode: 'fill' | 'ratio' | 'fixed'; ratio: number; slots: number; candidates: number | null }

/** 相似度试算·推荐推演：四模块双栏——①标签准入 ②相似度计算 ③同分决胜 ④最终结果排序。
 * 门槛/算法/策略/决胜均读当前配置；落选商家给原因；输入即时重算；大面板尽量一屏看全。 */
export function SimilarityTrial({ values, triggerAria = '相似度试算', doc, sections }: { values: Partial<TrafficAlgorithmValues>; triggerAria?: string; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const { t } = useTranslation()
  const label = useDocTrialLabel()
  const [open, setOpen] = useState(false)
  const [user, setUser] = useState<TagScore[]>(DEMO_USER)
  const [merchants, setMerchants] = useState<MerchantDemo[]>(DEMO_MERCHANTS)
  const [availableSlots, setAvailableSlots] = useState(3)
  const [randomSeed, setRandomSeed] = useState(newRandomSeed)
  // 局部输入只覆盖本次试算；未调整项继续读取传入配置，不写父 Form 或 API。
  const [localParams, setLocalParams] = useState<Partial<Pick<TrafficAlgorithmValues,
    'similarityMetric' | 'userPreferenceMinScore' | 'merchantPreferenceMinScore' | 'coverageFilterEnabled' | 'matchThreshold'>>>({})
  const handleClose = () => { setOpen(false); setLocalParams({}) }
  // 弹层关闭时不重算：父表单每次键入都会重渲染本组件，CF/全量匹配只在打开时计算。
  if (!open) return <TrialTrigger aria={triggerAria} label={label} onClick={() => { setLocalParams({}); setOpen(true) }} />
  const metric = localParams.similarityMetric ?? values.similarityMetric ?? 'cosine'
  const metricLabel = t(trafficOptionKey('similarityMetric', metric), { defaultValue: TRAFFIC_FIELDS.similarityMetric.options?.find(o => o.value === metric)?.label })
  const uMin = localParams.userPreferenceMinScore ?? values.userPreferenceMinScore ?? 10
  const mMin = localParams.merchantPreferenceMinScore ?? values.merchantPreferenceMinScore ?? 50
  const coverageEnabled = localParams.coverageFilterEnabled ?? values.coverageFilterEnabled ?? false
  const coverageThreshold = localParams.matchThreshold ?? values.matchThreshold ?? 30
  const covMin = coverageEnabled ? coverageThreshold : 0
  const includeSubthresholdTags = values.matchingIncludeSubthresholdTags === true
  const preset = values.rankPreset ?? 'matchFirst'
  const factors = values.rankFactors ?? []
  const direction = values.remainingTrafficDirection ?? 'moreFirst'
  const coldDims = values.newUserDimensions ?? ['distance', 'remainingTraffic']
  const scoringLabels = coldDims.filter(d => d !== 'qualityScore').map(d => d === 'remainingTraffic' ? '剩余流量包' : '距离')
  const coldRule = `${scoringLabels.length > 0 ? `${scoringLabels.join(' + ')} 等权综合、分高者先` : '无综合分维度'}${coldDims.includes('qualityScore') ? '，质量分软优选达线者先' : ''}`
  const tieRule = values.rankTieBreak ?? 'trafficDirection'
  const tieLabel = RANK_TIE_BREAK_OPTIONS.find(o => o.value === tieRule)?.label ?? '未配置'
  const presetLabel = preset === 'matchFirst' ? t('recommend.trafficCfg.matchFirst', { defaultValue: '匹配优先' }) : preset === 'consumeFirst' ? t('recommend.trafficCfg.consumeFirst', { defaultValue: '消耗优先' }) : `自定义因子（${(factors.length > 0 ? factors : ['match', 'quality', 'distance']).join('+')} 等权）`
  // 探索（协同补充）已移出投流：本试算只演直接匹配主路（用户标签×商家标签相似度），不再调用协同。
  const interest = evaluateInterestTrial(user, merchants, {
    userMinimum: uMin, merchantMinimum: mMin, coverageMinimum: covMin, metric,
    matchingIncludeSubthresholdTags: includeSubthresholdTags,
    qualityPreference: { enabled: (values.newUserDimensions ?? []).includes('qualityScore'), line: values.qualityScoreThreshold ?? 3.5 },
    coldStartDimensions: coldDims,
    preset, factors, tieRule, direction, maxDistance: DEMO_MAX_DISTANCE, randomSeed,
  })
  const { results, ranked, rejected } = interest
  const coldStart = results.some(r => r.match.coldStart)
  const selected = ranked.slice(0, availableSlots).map(r => ({ m: r.m, source: (r.match.coldStart ? 'coldStart' : 'direct') as 'coldStart' | 'direct', matchScore: r.match.coldStart ? null : r.sim.value, score: r.score ?? 0 }))
  const shortfall = Math.max(0, availableSlots - ranked.length)
  const loadExample = (example: string) => {
    const next = structuredClone(DEMO_MERCHANTS)
    let tags = structuredClone(DEMO_USER)
    if (example === 'weak') {
      tags = [{ label: '汉堡', score: 100 }, { label: '沙拉', score: 10 }]
      next[0].tags = [{ label: '汉堡', score: 50 }]
      next[1].tags = [{ label: '沙拉', score: 50 }]
      next[2].tags = [{ label: '甜品', score: 80 }]
    }
    if (example === 'balance' || example === 'tie') {
      tags = [{ label: '汉堡', score: 100 }, { label: '鸡翅', score: 50 }]
      next.forEach(m => { m.tags = [{ label: '汉堡', score: 100 }, { label: '鸡翅', score: 50 }] })
    }
    if (example === 'cold') tags.forEach(tag => { tag.score = 0 })
    setUser(tags)
    setMerchants(next)
  }
  let tiePair: { a: (typeof ranked)[number]; b: (typeof ranked)[number] } | null = null
  for (let i = 1; i < ranked.length; i++) {
    if (ranked[i - 1].score === ranked[i].score) { tiePair = { a: ranked[i - 1], b: ranked[i] }; break }
  }
  const tieOrder = tiePair ? tieBreakOrder(tiePair.a.m, tiePair.b.m, tieRule, 'moreFirst') : 0
  const tieText = tiePair
    ? (tieRule === 'random' || tieOrder === 0 ? `本例同分：${tiePair.a.m.name} vs ${tiePair.b.m.name} → ${tiePair.a.m.name} 胜出（随机探索）` : `本例同分：${tiePair.a.m.name} vs ${tiePair.b.m.name} → ${tieOrder < 0 ? tiePair.a.m.name : tiePair.b.m.name} 胜出`)
    : '本例未出现同分；最终得分相同时将自动按当前决胜规则排序。'
  const tieDesc = tieRule === 'quality' ? '最终得分相同时，质量分高者先展示；质量分也相同时随机探索。'
    : tieRule === 'distance' ? '最终得分相同时，距离近者先展示；距离也相同时随机探索。'
    : tieRule === 'trafficDirection' ? '最终得分相同时，剩余曝光次数多者先；不读取冷启动方向，仍同分时随机探索。'
    : tieRule === 'tagHeat' ? '最终得分相同时，匹配标签热度高者先展示；仍同分时随机探索。'
    : tieRule === 'match' ? '最终得分相同时，匹配分高者先展示；仍同分时随机探索。'
    : '最终得分相同时随机探索；本地试算使用本轮随机种子，可重新随机查看不同结果。'
  const handleLocalNumber = (name: 'userPreferenceMinScore' | 'merchantPreferenceMinScore' | 'matchThreshold', value: number) => {
    const field = TRAFFIC_FIELDS[name]
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < (field.min ?? 1) || value > (field.max ?? Infinity)) return
    setLocalParams(current => ({ ...current, [name]: value }))
  }
  const patchUser = (i: number, key: keyof TagScore, v: string | number) => setUser(us => us.map((t, j) => (j === i ? { ...t, [key]: v } : t)))
  const patchMerchant = (mi: number, patch: Partial<MerchantDemo>) => setMerchants(ms => ms.map((m, j) => (j === mi ? { ...m, ...patch } : m)))
  const patchTag = (mi: number, ti: number, key: keyof TagScore, v: string | number) =>
    setMerchants(ms => ms.map((m, j) => (j === mi ? { ...m, tags: m.tags.map((t, k) => (k === ti ? { ...t, [key]: v } : t)) } : m)))
  return (
    <>
      <TrialModal open={open} onClose={handleClose} title="兴趣匹配试算 · 标签与商家" width="min(1160px, calc(100vw - 48px))" maxHeight="calc(100vh - 140px)" doc={doc} sections={sections}>
        <Alert type="info" showIcon message="局部试算：当前用户 → 候选商家" description="直接匹配主路：用户标签×商家标签相似度；无用户标签走冷启动。本试算只演直接匹配，协同等其它来源由各自配置决定、不在本试算。全部输出只选已购本广告商家。" />
        <div className="traffic-trial__fields" role="group" aria-label={t('recommend.trafficCfg.trial.localGroup', { defaultValue: '試算參數調整' })}>
          <label className="traffic-trial__field"><span>{t('recommend.trafficCfg.trial.localMetric', { defaultValue: '試算相似度算法' })}</span>
            <Select size="small" aria-label={t('recommend.trafficCfg.trial.localMetric', { defaultValue: '試算相似度算法' })} value={metric} style={{ width: 180 }}
              options={TRAFFIC_FIELDS.similarityMetric.options?.map(option => ({ value: option.value,
                label: t(trafficOptionKey('similarityMetric', option.value), { defaultValue: option.label }) }))}
              onChange={value => setLocalParams(current => ({ ...current, similarityMetric: value }))} />
          </label>
          <Num label={t('recommend.trafficCfg.trial.localUserMin', { defaultValue: '試算用戶門檻' })} value={uMin} min={TRAFFIC_FIELDS.userPreferenceMinScore.min} max={TRAFFIC_FIELDS.userPreferenceMinScore.max}
            unit="分" onChange={value => handleLocalNumber('userPreferenceMinScore', value)} />
          <Num label={t('recommend.trafficCfg.trial.localMerchantMin', { defaultValue: '試算商家門檻' })} value={mMin} min={TRAFFIC_FIELDS.merchantPreferenceMinScore.min} max={TRAFFIC_FIELDS.merchantPreferenceMinScore.max}
            unit="分" onChange={value => handleLocalNumber('merchantPreferenceMinScore', value)} />
          <label className="traffic-trial__field"><span>{t('recommend.trafficCfg.trial.localCoverage', { defaultValue: '試算覆蓋率過濾' })}</span>
            <Switch size="small" aria-label={t('recommend.trafficCfg.trial.localCoverage', { defaultValue: '試算覆蓋率過濾' })} checked={coverageEnabled}
              onChange={checked => setLocalParams(current => ({ ...current, coverageFilterEnabled: checked }))} />
          </label>
          {coverageEnabled && <Num label={t('recommend.trafficCfg.trial.localCoverageMin', { defaultValue: '試算最低覆蓋比例' })} value={coverageThreshold} min={TRAFFIC_FIELDS.matchThreshold.min} max={TRAFFIC_FIELDS.matchThreshold.max}
            unit="%" onChange={value => handleLocalNumber('matchThreshold', value)} />}
          <Button size="small" onClick={() => setLocalParams({})}>{t('recommend.trafficCfg.trial.localReset', { defaultValue: '還原配置參數' })}</Button>
        </div>
        <p className="traffic-trial__note">{t('recommend.trafficCfg.trial.localNote', { defaultValue: '以上參數僅對本次試算有效；調整即時重算，關閉不保存，也不修改算法正式配置。' })}</p>
        <div className="traffic-trial__fields">
          <Button onClick={() => loadExample('default')}>重置示例</Button>
          <Button onClick={() => loadExample('weak')}>强弱偏好</Button>
          <Button onClick={() => loadExample('balance')}>余额与比例对照</Button>
          <Button onClick={() => loadExample('tie')}>匹配同分</Button>
          <Button onClick={() => loadExample('cold')}>无用户偏好</Button>
          <Num label="示例普通投流可用坑位" value={availableSlots} onChange={setAvailableSlots} min={0} max={1000} unit="个" />
          <Button onClick={() => setRandomSeed(newRandomSeed())}>重新随机</Button>
        </div>
        <p className="traffic-trial__note">直接匹配主路按本轮可用坑位取前 {availableSlots} 家；协同等其它来源由各自配置决定，不在本试算。展示数量不受点击后两家上限限制。</p>
        {coldStart && <Alert type="warning" showIcon message={`无有效偏好：本例按冷启动规则（${coldRule}）展示；未勾选维度不参与。`} />}
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
            <div className="traffic-trial__module-title">① 标签准入（用户 ≥ {uMin} 入选；商家 ≥ {mMin} 达标；重合者计覆盖）</div>
            <div className="traffic-trial__rows">
              {user.map((tag, i) => (
                <div className="traffic-trial__row" key={i}>
                  <Input size="small" value={tag.label} style={{ width: 70 }} aria-label={`用户标签${i + 1}`} onChange={e => patchUser(i, 'label', e.target.value)} />
                  <Num label={t('recommend.trafficCfg.trial.t27', { defaultValue: '用户分' })} value={tag.score} onChange={v => patchUser(i, 'score', v)} min={0} max={1000} />
                  <Tag color={tag.score >= uMin ? 'success' : 'default'}>{tag.score >= uMin ? t('recommend.trafficCfg.sel', { defaultValue: '入选' }) : t('recommend.trafficCfg.unsel', { defaultValue: '未入选' })}</Tag>
                  {includeSubthresholdTags && !coldStart && tag.score > 0 && tag.score < uMin && <Tag color="processing">{t('recommend.trafficCfg.truncation.similarityOnly', { defaultValue: '仅参与相似度' })}</Tag>}
                  <Button size="small" type="text" danger aria-label={`删除用户标签${i + 1}`} icon={<DeleteOutlined />} onClick={() => setUser(us => us.filter((_, j) => j !== i))} />
                </div>
              ))}
              {user.length < 8 && (
                <Button size="small" type="link" style={{ color: 'var(--brand)' }} icon={<PlusOutlined aria-hidden />} onClick={() => setUser(us => [...us, { label: `标签${us.length + 1}`, score: 0 }])}>{t('recommend.trafficCfg.addRow', { defaultValue: '加一行' })}</Button>
              )}
            </div>
            {results.map((r, mi) => (
              <div className="traffic-trial__merchant" key={r.m.name}>
                <div className="traffic-trial__row">
                  <strong>{r.m.name}</strong>
                  <span>{r.match.userSelCount === 0 ? '|B| = 0：按约定 coverage = 0，转冷启动' : `coverage = min(100, ${r.match.coveredCount} ÷ ${r.match.userSelCount} × 100) = ${r.match.coverage.toFixed(2)}%`}</span>
                  <Tag color={r.admitted ? 'success' : 'error'}>{r.admitted ? (coldStart ? '冷启动候选' : '满足直接匹配准入') : r.reason}</Tag>
                </div>
                <div className="traffic-trial__rows">
                  {r.m.tags.map((tag, ti) => {
                    const covered = r.match.coveredLabels.includes(tag.label.normalize('NFKC').trim())
                    return (
                      <div className="traffic-trial__row" key={ti}>
                        <Input size="small" value={tag.label} style={{ width: 70 }} aria-label={`${r.m.name}标签${ti + 1}`} onChange={e => patchTag(mi, ti, 'label', e.target.value)} />
                        <Num label={t('recommend.trafficCfg.trial.t28', { defaultValue: '商家分' })} value={tag.score} onChange={v => patchTag(mi, ti, 'score', v)} min={0} max={1000} />
                        <Tag color={tag.score >= mMin ? 'success' : 'default'}>{tag.score >= mMin ? t('recommend.trafficCfg.qual', { defaultValue: '达标' }) : t('recommend.trafficCfg.unqual', { defaultValue: '未达标' })}</Tag>
                        {covered && <Tag color="processing">{t('recommend.trafficCfg.counted', { defaultValue: '计入' })}</Tag>}
                        {includeSubthresholdTags && !coldStart && tag.score > 0 && tag.score < mMin && <Tag color="processing">{t('recommend.trafficCfg.truncation.similarityOnly', { defaultValue: '仅参与相似度' })}</Tag>}
                        <Button size="small" type="text" danger aria-label={`删除${r.m.name}标签${ti + 1}`} icon={<DeleteOutlined />} onClick={() => patchMerchant(mi, { tags: r.m.tags.filter((_, k) => k !== ti) })} />
                      </div>
                    )
                  })}
                  {r.m.tags.length < 8 && (
                    <Button size="small" type="link" style={{ color: 'var(--brand)' }} icon={<PlusOutlined aria-hidden />} onClick={() => patchMerchant(mi, { tags: [...r.m.tags, { label: `标签${r.m.tags.length + 1}`, score: 0 }] })}>{t('recommend.trafficCfg.addRow', { defaultValue: '加一行' })}</Button>
                  )}
                </div>
              </div>
            ))}
            </div>
            {/* 公式与口径集中在左栏，右栏只留逐商家代入计算与后续环节。 */}
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 相似度公式与口径（当前：{metricLabel}）</div>
              <p className="traffic-trial__note" aria-label={t('recommend.trafficCfg.truncation.modeAria', { defaultValue: '标签截断豁免状态' })}>
                {coldStart ? t('recommend.trafficCfg.truncation.coldMode', { defaultValue: '用户无达标标签：仍走冷启动，不使用低分标签相似度。' })
                  : includeSubthresholdTags ? t('recommend.trafficCfg.truncation.summaryOn', { defaultValue: '直接匹配：全部有效正分标签参与相似度' })
                    : t('recommend.trafficCfg.truncation.summaryOff', { defaultValue: '直接匹配：仅达标标签参与相似度' })}
              </p>
              {includeSubthresholdTags && !coldStart && <p className="traffic-trial__note">{t('recommend.trafficCfg.truncation.baselineNote')}</p>}
              <DocFormulaBlock specId={metric === 'weightedJaccard' ? 'jaccard' : 'cosine'} />
              <div className="traffic-trial__formula">
                <TrafficMath display={false} latex={'H = \\sum_{i \\in A \\cap B} a_i'} />
                <span> 仅累计双方均达标交集标签的商家有效分。</span>
              </div>
              <p className="traffic-trial__note">口径说明：点积／平方和等中间量会随标签绝对分值增大，但余弦已按 L2 模长（√Σa²·√Σb²）归一，最终相似度落在 0–1；整侧标签同比缩放结果不变。加权 Jaccard 以 Σmin/Σmax 归一，同理落在 0–1。存储层保留原始累计分（供审计与绝对准入线），归一只在消费层，故无需先把标签分压到 0–1 再乘。</p>
            </div>
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">③ 商家向量代入与相似度</div>
              {results.map(r => (
                <div className="traffic-trial__rows" key={r.m.name}>
                  <div className="traffic-trial__row">
                    <strong>{r.m.name}</strong>
                    <span aria-label={t('recommend.trafficCfg.truncation.vectorAria', { name: r.m.name, defaultValue: '{{name}}相似度向量' })}>维度：{r.similarityRows.map(x => `${x.label}(${x.a}, ${x.b})`).join('、') || '无'}（商家分，用户分）</span>
                  </div>
                  <div className="traffic-trial__formula">
                    <TrafficMath display={false} latex={`\\sum_{i=1}^{n} a_i b_i = ${r.sim.dot},\\quad \\sum_{i=1}^{n} a_i^{2} = ${r.sim.sumA2},\\quad \\sum_{i=1}^{n} b_i^{2} = ${r.sim.sumB2},\\quad \\sum_{i=1}^{n}\\min(a_i,b_i) = ${r.sim.sumMin},\\quad \\sum_{i=1}^{n}\\max(a_i,b_i) = ${r.sim.sumMax}`} />
                    <TrafficMath display={false} latex={metric === 'weightedJaccard'
                      ? `\\text{sim}_{\\text{wJ}} = ${r.sim.sumMin} \\div ${r.sim.sumMax} = ${r.sim.jaccard.toFixed(4)}`
                      : `\\text{sim}_{\\cos} = ${r.sim.dot} \\div \\left(\\sqrt{${r.sim.sumA2}} \\times \\sqrt{${r.sim.sumB2}}\\right) = ${r.sim.cosine.toFixed(4)}`} />
                  </div>
                  <div className="traffic-trial__result">
                    <Tag color={metric === 'cosine' ? 'processing' : 'default'}>余弦 {(r.sim.cosine * 100).toFixed(2)}%</Tag>
                    <Tag color={metric === 'weightedJaccard' ? 'processing' : 'default'}>加权 Jaccard {(r.sim.jaccard * 100).toFixed(2)}%</Tag>
                  </div>
                  <TagHeatEvidence name={r.m.name} rows={r.match.rows} />
                </div>
              ))}
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">④ 来源内同分决胜（当前：{tieLabel}）</div>
              <p className="traffic-trial__note">直接匹配主路排序；同分按当前决胜规则。协同等其它来源由各自配置决定，不在本试算。</p>
              <p className="traffic-trial__note">{tieDesc}</p>
              <div className="traffic-trial__result"><Tag color="processing">{coldStart ? `冷启动按 ${coldRule}，不用普通匹配得分。` : tieText}</Tag></div>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">⑤ 最终结果排序（当前策略：{presetLabel}；直接匹配＝{metricLabel}）</div>
              {results.map((r, mi) => (
                <div className="traffic-trial__row" key={r.m.name}>
                  <strong>{r.m.name}</strong>
                  <Num label="剩余曝光次数" value={r.m.remaining} onChange={v => patchMerchant(mi, { remaining: v })} min={0} max={1000000} />
                  <Num label="总曝光次数" value={r.m.total} onChange={v => patchMerchant(mi, { total: v })} min={1} max={1000000} />
                  {r.m.qualityKnown === false ? <Tag>暂无评分</Tag> : <Num label={t('recommend.trafficCfg.trial.t30', { defaultValue: '质量分' })} value={r.m.quality} onChange={v => patchMerchant(mi, { quality: v })} min={0} max={5} step={0.5} />}
                  <Num label={t('recommend.trafficCfg.trial.t31', { defaultValue: '距离' })} value={r.m.distance} onChange={v => patchMerchant(mi, { distance: v })} min={0} max={50} unit={t(trafficUnitKey('km'), { defaultValue: 'km' })} />
                </div>
              ))}
              <div className="traffic-trial__rows" aria-label="普通投流最终名单">
                {selected.map((r, i) => (
                  <div className="traffic-trial__row" key={r.m.id}>
                    <Tag color="processing">#{i + 1}</Tag><strong>{r.m.name}</strong>
                    <Tag>{r.source === 'coldStart' ? '冷启动' : '直接兴趣匹配'}</Tag>
                    <span>{coldStart ? t('recommend.trafficCfg.trial.composite', { defaultValue: '综合排序值' }) : '排序值'} {r.score.toFixed(4)}{!coldStart && preset === 'consumeFirst' ? ' 次' : ''}{r.matchScore === null ? '' : `；相似度 ${(r.matchScore * 100).toFixed(2)}%`}</span>
                  </div>
                ))}
                <p>本轮选中 {selected.length} 家；缺口 {shortfall} 家，交既有补齐规则处理，不在本地伪造自然结果。</p>
              </div>
              {rejected.filter(r => !selected.some(s => s.m.id === r.m.id)).map(r => (
                <div className="traffic-trial__row" key={r.m.id}>
                  <Tag color="error">未选入本轮</Tag><strong>{r.m.name}</strong><span>直接匹配：{r.reason}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <p className="traffic-trial__note">示例最大直线距离 {DEMO_MAX_DISTANCE}km；两侧标签分别达标后合并维度，缺失侧补 0。同名重复行取最高分；覆盖率门槛 {covMin === 0 ? '已关闭' : `${covMin}%`}。两种算法结果仅供对照，不等同真实曝光效果。</p>
      </TrialModal>
    </>
  )
}

const DEMO_NEIGHBORS: Neighbor[] = [
  { id: '邻居甲', tags: [{ label: '汉堡', score: 12 }, { label: '鸡翅', score: 10 }, { label: '甜品', score: 28 }], purchased: ['A', 'C', 'D'] },
  { id: '邻居乙', tags: [{ label: '汉堡', score: 11 }, { label: '甜品', score: 26 }], purchased: ['A', 'A', 'B', 'D'] },
  { id: '邻居丙', tags: [{ label: '沙拉', score: 40 }], purchased: ['B'] },
]

/** 两场景复用的匿名协同过程；只把已过订单有效性过滤的商家 ID 集合作为输入。 */
function CollaborativeEvidence({ cf, user, minimum, merchants }: { cf: ReturnType<typeof collaborativeScores>; user: TagScore[]; minimum: number; merchants: TrialMerchant[] }) {
  const storeName = (id: string) => DEMO_MERCHANTS.find(m => m.id === id)?.name ?? id
  const tags = (items: TagScore[]) => items.filter(x => x.score > 0 && x.score >= minimum).map(x => `${x.label}:${x.score}`).join('、') || '无'
  return <div className="traffic-trial__rows" aria-label="协同计算过程">
    <div className="traffic-trial__module-title">用户协同：标签找邻居，再推荐其成交店（邻居上限 K = 20，固定口径）</div>
    <p>当前用户入选标签（≥ {minimum} 分）：{tags(user)}</p>
    {cf.neighbors.map(x => <div className="traffic-trial__row" key={x.n.id}>
      <strong>{x.n.id}</strong><span>标签：{tags(x.n.tags)}</span>
      <span>用户相似度 {(x.sim * 100).toFixed(2)}%</span>
      <span>有效成交：{[...new Set(x.n.purchased)].map(storeName).join('、') || '无'}</span>
    </div>)}
    {cf.neighbors.length === 0 && <p>无有效邻居，协同返回空，不随机推荐。</p>}
    <div className="traffic-trial__formula"><TrafficMath display={false} latex={`\\sum_{v \\in N(u)} \\mathrm{sim}(u,v) = ${cf.denom.toFixed(4)}`} /></div>
    {cf.scores.map(s => <div className="traffic-trial__row" key={s.store}>
      <strong>{storeName(s.store)}</strong><span>支持邻居 {s.support} 人</span>
      <span><TrafficMath display={false} latex={`\\mathrm{CF}(u,m) = ${(s.cf * cf.denom).toFixed(4)} \\div ${cf.denom.toFixed(4)} = ${s.cf.toFixed(4)}`} />（{(s.cf * 100).toFixed(2)}%）</span>
      {/* 用户不投流、只有商家投流：邻居成交店须已购本广告才可被推荐，否则仅作行为输入。 */}
      <Tag color={merchants.some(m => m.id === s.store && m.paid === true) ? 'success' : 'error'}>
        {merchants.some(m => m.id === s.store && m.paid === true) ? '投流·可推荐' : '非投流·不推荐'}
      </Tag>
    </div>)}
    <p className="traffic-trial__note">同一邻居重复成交仅计一次支持；商家 D 未购，即使 CF 最高也只作行为输入，不进入投流名单。样例不含真实消费者信息。</p>
  </div>
}

/** 点击后推荐：来源内排序、业务可选来源顺序，实际选取最多两家付费商家。 */
export function ClickRecTrial({ values, doc, sections }: { values: Partial<TrafficAlgorithmValues>; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const label = useDocTrialLabel()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const metric = values.similarityMetric ?? 'cosine'
  const uMin = values.userPreferenceMinScore ?? 10
  const mMin = values.merchantPreferenceMinScore ?? 50
  const modes = values.similarRecModes ?? ['merchantSimilar']
  const [availableSlots, setAvailableSlots] = useState(2)
  const [randomSeed, setRandomSeed] = useState(newRandomSeed)
  if (!open) return <TrialTrigger aria="点击后推荐试算" label={label} onClick={() => setOpen(true)} />
  const anchor = DEMO_MERCHANTS[0]
  const prefix = values.similarRankMode === 'independent' ? 'similarRank' : 'rank'
  const { layers, selected, cf, limit, shortfall, rejected } = evaluateClickTrial({
    currentUserId: 'current-user', anchorMerchantId: anchor.id,
    anchorTags: anchor.tags, user: DEMO_USER, neighbors: DEMO_NEIGHBORS, merchants: DEMO_MERCHANTS,
    settings: { userMinimum: uMin, merchantMinimum: mMin, coverageMinimum: 0, metric,
      preset: values[rankField(prefix, 'Preset')] ?? 'matchFirst', factors: values[rankField(prefix, 'Factors')] ?? [],
      tieRule: values[rankField(prefix, 'TieBreak')] ?? 'quality', direction: 'moreFirst', maxDistance: DEMO_MAX_DISTANCE,
      similarityThreshold: values.similarityThreshold ?? Number.NaN, userSimilarThreshold: values.userSimilarThreshold ?? Number.NaN,
      modes, anchorCategory: anchor.category, enabled: values.generativeRecommendEnabled === true,
      requestedCount: values.generativeMerchantCount ?? 0, availableSlots, randomSeed,
      slot1Source: values.similarRecSlot1Source ?? 'merchantSimilar', slot2Source: values.similarRecSlot2Source ?? 'userSimilar' },
  })
  const sourceLabel: Record<string, string> = { merchantSimilar: '商家相似', userSimilar: '用户协同', sameCategory: '同类目' }
  return (
    <>
      <TrialModal open={open} onClose={() => setOpen(false)} title="点击后推荐试算 · 分层来源" width="min(1160px, calc(100vw - 48px))" maxHeight="calc(100vh - 140px)" doc={doc} sections={sections}>
        <Alert type="info" showIcon message="局部试算：被点击商家 → 付费推荐名单" description="读取业务为第 1/2 位选择的优先来源，按位取人、不足回补其余已启用来源。候选需已购本广告，排除被点击商家、按商家 ID 去重。仅模拟选取，不执行真实瀑布流插入、曝光或扣量。" />
        <div className="traffic-trial__fields">
          <Num label="示例点击后可用投流坑位" value={availableSlots} onChange={setAvailableSlots} min={0} max={5} unit="个" />
          <Button onClick={() => setRandomSeed(newRandomSeed())}>重新随机</Button>
          <span>配置数量 {values.generativeMerchantCount ?? '待配置'} 家；本轮最多 {limit} 家；{prefix === 'rank' ? '沿用匹配路径排序' : '独立排序'}；第 1 位优先 {sourceLabel[values.similarRecSlot1Source ?? 'merchantSimilar'] ?? '商家相似'}{limit >= 2 ? `，第 2 位优先 ${sourceLabel[values.similarRecSlot2Source ?? 'userSimilar'] ?? '用户协同'}` : ''}</span>
        </div>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__module">
            <div className="traffic-trial__module-title">当前算法：{t(trafficOptionKey('similarityMetric', metric), { defaultValue: '余弦' })}</div>
            {cf ? <CollaborativeEvidence cf={cf} user={DEMO_USER} minimum={uMin} merchants={DEMO_MERCHANTS} /> : <p>点击后用户协同未启用；不影响普通投流的协同开关。</p>}
            <div className="traffic-trial__module-title">资格排除</div>
            {rejected.map(x => <p key={x.m.id}>{x.m.name}：{x.reason}</p>)}
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">各来源候选（来源内排序，最终选取时去重）</div>
              {layers.map(l => (
                <div className="traffic-trial__rows" key={l.source}>
                  <div className="traffic-trial__module-title">{sourceLabel[l.source] ?? l.source}</div>
                  {l.items.map(x => (
                    <div className="traffic-trial__row" key={x.m.name}>
                      <strong>{x.m.name}</strong>
                      <span>{x.matchScore === null ? '类目补充，无相似度' : `${l.source === 'userSimilar' ? 'CF' : '商家相似度'} ${(x.matchScore * 100).toFixed(2)}%`}；排序值 {x.score.toFixed(4)}</span>
                    </div>
                  ))}
                  {l.items.length === 0 && <p className="traffic-trial__note">本层无合格候选。</p>}
                </div>
              ))}
              <div className="traffic-trial__rows" aria-label="点击后最终名单">
                <div className="traffic-trial__module-title">本轮最终选取（合计最多 2 家）</div>
                {selected.map((x, i) => <div className="traffic-trial__row" key={x.m.id}>
                  <Tag color="processing">#{i + 1}</Tag><strong>{x.m.name}</strong><Tag>{sourceLabel[x.source]}</Tag>
                </div>)}
                <p>本轮选中 {selected.length} 家；缺口 {shortfall} 家。不强行补位，自然兜底由瀑布流决定。</p>
                <p className="traffic-trial__note">同分且决胜仍同分时，按本轮随机探索结果展示；可点击“重新随机”查看不同结果。</p>
              </div>
            </div>
          </div>
        </div>
      </TrialModal>
    </>
  )
}

type RankRaw = RankInput
const DEMO_A: RankRaw = { match: 0.9, remaining: 900, total: 1000, quality: 4, distance: 4 }
const DEMO_B: RankRaw = { match: 0.3, remaining: 1900, total: 10000, quality: 4.5, distance: 1 }

type RankFactorKey = 'match' | 'traffic' | 'quality' | 'distance' | 'tagHeat'
type RankDisplayFactor = RankFactorKey | 'remaining'
const RANK_FACTOR_LABEL: Record<RankDisplayFactor, string> = {
  match: '匹配分', remaining: '剩余曝光次数', traffic: '剩余比例', quality: '质量分', distance: '距离', tagHeat: '匹配标签热度',
}
const RANK_FACTOR_SYMBOL: Record<RankFactorKey, string> = {
  match: 'match', traffic: 'traffic', quality: 'quality', distance: 'distance', tagHeat: 'heat',
}
const RANK_FACTOR_LATEX: Record<RankFactorKey, string> = {
  match: '\\hat{x}_{\\text{match}} = \\min(1,\\max(0,\\text{sim}))',
  traffic: '\\hat{x}_{\\text{traffic}} = R \\div T',
  quality: '\\hat{x}_{\\text{quality}} = q \\div 5',
  distance: '\\hat{x}_{\\text{distance}} = 1 - \\min(1,d \\div d_{\\max})',
  tagHeat: '\\hat{x}_{\\text{heat}} = H \\div H_{\\max}',
}
const rankFactorCalculationLatex = (factor: RankFactorKey, raw: RankRaw, norms: RankNorms, maxDistance: number, maxTagHeat: number) => {
  if (factor === 'match') return `\\hat{x}_{\\text{match}} = \\min(1,\\max(0,${raw.match})) = ${norms.match.toFixed(4)}`
  if (factor === 'traffic') return raw.total > 0
    ? `\\hat{x}_{\\text{traffic}} = ${raw.remaining} \\div ${raw.total} = ${norms.traffic.toFixed(4)}`
    : '\\hat{x}_{\\text{traffic}} = 0\\quad(T \\le 0)'
  if (factor === 'quality') return `\\hat{x}_{\\text{quality}} = ${raw.quality} \\div 5 = ${norms.quality.toFixed(4)}`
  if (factor === 'distance') return maxDistance > 0
    ? `\\hat{x}_{\\text{distance}} = 1 - \\min(1,${raw.distance} \\div ${maxDistance}) = ${norms.distance.toFixed(4)}`
    : '\\hat{x}_{\\text{distance}} = 0\\quad(d_{\\max} \\le 0)'
  return maxTagHeat > 0
    ? `\\hat{x}_{\\text{heat}} = ${raw.tagHeat ?? 0} \\div ${maxTagHeat} = ${norms.tagHeat.toFixed(4)}`
    : '\\hat{x}_{\\text{heat}} = 0\\quad(H_{\\max} = 0)'
}
const customScoreCalculationLatex = (factors: RankFactorKey[], norms: RankNorms, score: number | null) =>
  `S = \\frac{${factors.map(factor => norms[factor].toFixed(4)).join(' + ')}}{${factors.length}} = ${score === null ? '\\text{请选择有效因子}' : score.toFixed(4)}`
const RANK_TIE_LATEX: Record<string, string> = {
  quality: 'q_A > q_B \\Rightarrow A \\text{先}',
  distance: 'd_A < d_B \\Rightarrow A \\text{先}',
  trafficDirection: 'R_A > R_B \\Rightarrow A \\text{先}',
  tagHeat: 'H_A > H_B \\Rightarrow A \\text{先}',
  match: 'x_A > x_B \\Rightarrow A \\text{先}',
}
const RANK_TIE_DESC: Record<string, string> = {
  quality: '主排序同分时，质量分高者先展示；质量分也相同时随机探索。',
  distance: '主排序同分时，距离近者先展示；距离也相同时随机探索。',
  trafficDirection: '主排序同分时，剩余曝光次数多者先展示；仍同分时随机探索。',
  tagHeat: '主排序同分时，匹配标签热度高者先展示；仍同分时随机探索。',
  match: '主排序同分时，匹配分高者先展示；仍同分时随机探索。',
  random: '主排序同分时随机探索；可点击“重新随机”查看不同结果。',
}

/** 准空弱相关试算：公式仅在此展示（配置界面不摆公式）；标签名 Jaccard 不计分＋独立同分决胜。 */
export function QuasiEmptyTrial({ values, doc, sections }: { values: Partial<TrafficAlgorithmValues>; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const label = useDocTrialLabel()
  const [open, setOpen] = useState(false)
  const [userTags, setUserTags] = useState('汉堡,薯条')
  const [aTags, setATags] = useState('汉堡,薯条,可乐')
  const [bTags, setBTags] = useState('汉堡,薯条,可乐')
  const [a, setA] = useState<TieRaw>({ quality: 4, distance: 2, remaining: 900 })
  const [b, setB] = useState<TieRaw>({ quality: 4, distance: 2, remaining: 900 })
  const [randomSeed, setRandomSeed] = useState(newRandomSeed)
  const parse = (s: string) => s.split(/[,，]/).map(x => x.trim()).filter(Boolean)
  const userSet = [...new Set(parse(userTags))]
  const setCalc = (raw: string) => {
    const merchantSet = [...new Set(parse(raw))]
    const mSet = new Set(merchantSet)
    const inter = userSet.filter(x => mSet.has(x))
    const union = [...new Set([...userSet, ...merchantSet])]
    return { merchantSet, inter, union, value: tagSetJaccard(userSet, merchantSet) }
  }
  const ca = setCalc(aTags)
  const cb = setCalc(bTags)
  const jA = ca.value
  const jB = cb.value
  const tieRule = values.quasiEmptyTieBreak ?? 'random'
  const tieLabel = RANK_TIE_BREAK_OPTIONS.find(o => o.value === tieRule)?.label ?? '随机探索'
  const tieOrder = tieBreakOrder(a, b, tieRule, 'moreFirst')
  const explorationOrder = randomTieScore('A', randomSeed) - randomTieScore('B', randomSeed)
  const scoreOrder = jB - jA
  const finalOrder = scoreOrder || tieOrder || explorationOrder || 'A'.localeCompare('B')
  const winner = finalOrder < 0 ? 'A' : 'B'
  const calculation = (label: string, c: ReturnType<typeof setCalc>, symbol: 'J_A' | 'J_B') => (
    <div className="traffic-trial__module" aria-label={`${label}代入计算`}>
      <div className="traffic-trial__module-title">{label} · 重合度代入计算</div>
      <p className="traffic-trial__note">T_u = {'{' + userSet.join('、') + '}'}；T_m = {'{' + c.merchantSet.join('、') + '}'}</p>
      <p className="traffic-trial__note">交集 = {'{' + c.inter.join('、') + '}'}（{c.inter.length}）；并集 = {'{' + c.union.join('、') + '}'}（{c.union.length}）</p>
      <div className="traffic-trial__formula">
        <TrafficMath display={false} latex={c.union.length > 0 ? `${symbol} = \\frac{${c.inter.length}}{${c.union.length}} = ${c.value.toFixed(4)}` : `${symbol} = 0`} />
      </div>
    </div>
  )
  return (
    <>
      <TrialTrigger aria="准空弱相关试算" label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title="准空弱相关试算" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">① 准空重合度公式（不计标签分）</div>
              <DocFormulaBlock specId="quasiJaccard" />
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 同分决胜（当前：{tieLabel}）</div>
              <p className="traffic-trial__note">重合度不计分、易同分；同分按当前「准空同分决胜」配置打破，仍同分随机探索。</p>
            </div>
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">配置输入（标签名，逗号分隔）</div>
              <label className="traffic-trial__field"><span>用户达标标签</span><Input value={userTags} onChange={e => setUserTags(e.target.value)} /></label>
              <label className="traffic-trial__field"><span>准空商家 A 标签</span><Input value={aTags} onChange={e => setATags(e.target.value)} /></label>
              <label className="traffic-trial__field"><span>准空商家 B 标签</span><Input value={bTags} onChange={e => setBTags(e.target.value)} /></label>
            </div>
            <div className="traffic-trial__rows">
              {calculation('商家 A', ca, 'J_A')}
              {calculation('商家 B', cb, 'J_B')}
            </div>
            {jA === jB && tieRule !== 'random' && (
              <div className="traffic-trial__module">
                <div className="traffic-trial__module-title">同分决胜属性（当前：{tieLabel}）</div>
                <div className="traffic-trial__fields">
                  <Num label="A 质量分" value={a.quality} onChange={v => setA({ ...a, quality: v })} min={0} max={5} step={0.1} />
                  <Num label="B 质量分" value={b.quality} onChange={v => setB({ ...b, quality: v })} min={0} max={5} step={0.1} />
                  <Num label="A 距离" value={a.distance} onChange={v => setA({ ...a, distance: v })} min={0} max={50} unit="km" />
                  <Num label="B 距离" value={b.distance} onChange={v => setB({ ...b, distance: v })} min={0} max={50} unit="km" />
                  <Num label="A 剩余次数" value={a.remaining} onChange={v => setA({ ...a, remaining: v })} min={0} max={100000} />
                  <Num label="B 剩余次数" value={b.remaining} onChange={v => setB({ ...b, remaining: v })} min={0} max={100000} />
                </div>
              </div>
            )}
            <div className="traffic-trial__result">
              <Tag color="processing">J_A = {jA.toFixed(4)}；J_B = {jB.toFixed(4)} → {winner} 先展示</Tag>
              {jA === jB && tieOrder === 0 && (
                <Button size="small" icon={<ReloadOutlined />} onClick={() => setRandomSeed(newRandomSeed())}>重新随机</Button>
              )}
            </div>
            <p className="traffic-trial__note">{jA !== jB
              ? '重合度不同：直接按重合度排序，决胜属性不参与。'
              : tieRule === 'random'
                ? '重合度同分且决胜为随机探索：点「重新随机」查看不同结果。'
                : tieOrder === 0
                  ? '重合度同分且决胜仍同分：随机探索兜底，可「重新随机」。'
                  : `重合度同分：按当前同分决胜「${tieLabel}」排序；改属性即改结果。`}</p>
          </div>
        </div>
      </TrialModal>
    </>
  )
}

/** 坑位排序试算：只展示当前主排序策略与同分决胜实际使用的参数和公式。 */
export function RankTrial({ values, prefix, doc, sections }: { values: Partial<TrafficAlgorithmValues>; prefix: RankPrefix; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const label = useDocTrialLabel()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [a, setA] = useState<RankRaw>(DEMO_A)
  const [b, setB] = useState<RankRaw>(DEMO_B)
  const [maxDistance, setMaxDistance] = useState(5)
  const [randomSeed, setRandomSeed] = useState(newRandomSeed)
  // 商家频控模拟：窗口内已曝光次数（仅坑位排序适用；独立优先级走点击后推荐自己的频控）。
  const [shownA, setShownA] = useState(0)
  const [shownB, setShownB] = useState(0)
  // 时段与候补模拟：仅坑位排序适用；全时段为固定层，未命中可配层的商家一律落入全时段层（不会不进池）。
  const periodOn = prefix === 'rank' && values.mealPeriodPriorityEnabled !== false
  const fallbackLayers = values.mealPeriodFallbackLayers ?? []
  const layerLabelOf = (layer: string) => layer === MEAL_PERIOD_FIXED_LAYER.value
    ? MEAL_PERIOD_FIXED_LAYER.label
    : MEAL_PERIOD_LAYER_OPTIONS.find(option => option.value === layer)?.label ?? layer
  const fallbackLabel = [...fallbackLayers.map(layerLabelOf), MEAL_PERIOD_FIXED_LAYER.label].join(' → ')
  const [layerA, setLayerA] = useState<string>('current')
  const [layerB, setLayerB] = useState<string>('current')
  const layerOptions = [
    { label: '当前时段（优先层）', value: 'current' },
    ...fallbackLayers.map(layer => ({ label: `${layerLabelOf(layer)}（候补层）`, value: layer })),
    { label: `${MEAL_PERIOD_FIXED_LAYER.label}（固定层）`, value: MEAL_PERIOD_FIXED_LAYER.value },
  ]
  const preset = values[rankField(prefix, 'Preset')] ?? 'matchFirst'
  const factors = values[rankField(prefix, 'Factors')] ?? []
  const tieRule = values[rankField(prefix, 'TieBreak')] ?? 'quality'
  const primaryFactors: RankDisplayFactor[] = preset === 'matchFirst' ? ['match']
    : preset === 'consumeFirst' ? ['remaining']
      : [...new Set(factors.filter((factor): factor is RankFactorKey => Object.hasOwn(RANK_FACTOR_SYMBOL, factor)))]
  const mappedTieFactor = RANK_TIE_TO_FACTOR[tieRule]
  const tieFactor: RankDisplayFactor | null = tieRule === 'random' ? null
    : tieRule === 'trafficDirection' ? 'remaining'
      : mappedTieFactor && Object.hasOwn(RANK_FACTOR_SYMBOL, mappedTieFactor) ? mappedTieFactor as RankFactorKey : null
  const displayFactors = [...new Set([...primaryFactors, ...(tieFactor ? [tieFactor] : [])])]
  const showMatch = displayFactors.includes('match')
  const showRemaining = displayFactors.includes('remaining') || displayFactors.includes('traffic')
  const showTotal = displayFactors.includes('traffic')
  const showQuality = displayFactors.includes('quality')
  const showDistance = displayFactors.includes('distance')
  const showTagHeat = displayFactors.includes('tagHeat')
  const showMaxDistance = primaryFactors.includes('distance')
  const invalidSample = (showTotal && [a, b].some(row => row.total <= 0 || row.remaining > row.total))
    || (showRemaining && [a, b].some(row => row.remaining < 0))
  const invalidSampleText = showTotal ? '剩余次数必须在 0 与总次数之间' : '剩余曝光次数不能为负数'
  // 热度归一尺度取两商家中的较大值；两者都为 0 时 x̂_heat 记 0，与试算数学层口径一致。
  const maxTagHeat = Math.max(a.tagHeat ?? 0, b.tagHeat ?? 0)
  const na = normalizeRank(a, maxDistance, maxTagHeat)
  const nb = normalizeRank(b, maxDistance, maxTagHeat)
  const sa = rankScore(preset, factors, na)
  const sb = rankScore(preset, factors, nb)
  const name = prefix === 'rank' ? t('recommend.trafficCfg.slotRank', { defaultValue: '坑位排序' }) : t('recommend.trafficCfg.indepPriority', { defaultValue: '独立优先级' })
  const tieLabel = RANK_TIE_BREAK_OPTIONS.find(option => option.value === tieRule)?.label ?? '未配置'
  const presetLabel = preset === 'matchFirst' ? t('recommend.trafficCfg.matchFirst', { defaultValue: '匹配优先' })
    : preset === 'consumeFirst' ? t('recommend.trafficCfg.consumeFirst', { defaultValue: '消耗优先' })
      : `自定义因子（${primaryFactors.map(factor => RANK_FACTOR_LABEL[factor]).join(' + ') || '未选择'} 等权）`
  const primaryFormula = preset === 'matchFirst' ? 'S = \\hat{x}_{\\text{match}}'
    : preset === 'consumeFirst' ? 'S = R'
      : primaryFactors.length > 0
        ? `S = \\frac{1}{${primaryFactors.length}}\\left(${primaryFactors.map(factor => `\\hat{x}_{\\text{${RANK_FACTOR_SYMBOL[factor as RankFactorKey]}}}`).join(' + ')}\\right)`
        : ''
  const tieOrder = tieBreakOrder(a, b, tieRule, 'moreFirst')
  const explorationOrder = randomTieScore('A', randomSeed) - randomTieScore('B', randomSeed)
  const finalTieOrder = tieOrder || explorationOrder || 'A'.localeCompare('B')
  const tieResult = tieRule === 'random' || tieOrder === 0 ? `随机探索：${finalTieOrder < 0 ? 'A' : 'B'} 先`
    : tieOrder < 0 ? 'A 先' : 'B 先'
  const tieValues = tieRule === 'quality' ? `质量分：A ${a.quality}；B ${b.quality}`
    : tieRule === 'distance' ? `距离：A ${a.distance} km；B ${b.distance} km`
      : tieRule === 'trafficDirection' ? `剩余曝光次数：A ${a.remaining}；B ${b.remaining}`
        : tieRule === 'tagHeat' ? `匹配标签热度：A ${a.tagHeat ?? 0}；B ${b.tagHeat ?? 0}`
          : tieRule === 'match' ? `匹配分：A ${a.match}；B ${b.match}` : ''
  // 时段与候补：先比时段层（当前时段层整体先于各候补层，候补层之间按配置顺序），层内才比主排序分与同分决胜。
  const layerRank = (value: string) => ['current', ...fallbackLayers, MEAL_PERIOD_FIXED_LAYER.value].indexOf(value)
  const layerDecides = periodOn && layerRank(layerA) !== layerRank(layerB)
  const layerName = (value: string) => (value === 'current' ? '当前时段' : layerLabelOf(value))
  const baseFirst: 'A' | 'B' | null = invalidSample || sa === null || sb === null ? null
    : sa === sb ? (finalTieOrder < 0 ? 'A' : 'B') : (sa > sb ? 'A' : 'B')
  const first: 'A' | 'B' | null = layerDecides ? (layerRank(layerA) < layerRank(layerB) ? 'A' : 'B') : baseFirst
  const second: 'A' | 'B' | null = first ? (first === 'A' ? 'B' : 'A') : null
  const resultText = invalidSample ? invalidSampleText
    : sa === null || sb === null ? '请先选择有效排序因子'
      : layerDecides ? `时段层优先：A 属${layerName(layerA)}、B 属${layerName(layerB)} → ${first} 先展示（同分决胜只在同一时段层内生效）`
            : sa === sb ? `主排序同分（S_A = ${sa.toFixed(4)}；S_B = ${sb.toFixed(4)}）→ ${tieResult}`
              : `S_A = ${sa.toFixed(4)}；S_B = ${sb.toFixed(4)} → ${sa > sb ? 'A' : 'B'} 先展示`
  // 频控发生在排序之后：排第一的商家若窗口内已达上限则剔除，由下一名合格商家顶上；仍无合格商家由瀑布流自然流量兜底算法补位。
  const showFreq = prefix === 'rank'
  const freqHours = values.merchantFreqHours ?? 2
  const freqTimes = values.merchantFreqTimes ?? 1
  const shownCount: Record<'A' | 'B', number> = { A: shownA, B: shownB }
  const capped: Record<'A' | 'B', boolean> = { A: shownA >= freqTimes, B: shownB >= freqTimes }
  const finalShown = !first ? null : !capped[first] ? first : (second && !capped[second] ? second : null)
  const freqText = !first ? '排序结果无效，先修正输入'
    : !capped[first] ? `${first} 未达上限（${shownCount[first]} / ${freqTimes}）→ 正常展示`
      : second && !capped[second] ? `${first} 已达频控上限（${shownCount[first]} / ${freqTimes}）被剔除 → ${second} 顶上`
        : second ? `${first} 与 ${second} 均已达频控上限 → 本轮无合格商家，由瀑布流自然流量兜底算法补位`
          : `${first} 已达频控上限且本算法候选池无下一名 → 由瀑布流自然流量兜底算法补位`
  const row = (label: string, raw: RankRaw, set: (v: RankRaw) => void) => (
    <div className="traffic-trial__row">
      <strong>{label}</strong>
      {showMatch && <Num label={t('recommend.trafficCfg.trial.t32', { defaultValue: '匹配分' })} value={raw.match} onChange={v => set({ ...raw, match: v })} min={0} max={1} step={0.1} />}
      {showRemaining && <Num label="剩余曝光次数" value={raw.remaining} onChange={v => set({ ...raw, remaining: v })} min={0} max={1000000} />}
      {showTotal && <Num label="总曝光次数" value={raw.total} onChange={v => set({ ...raw, total: v })} min={1} max={1000000} />}
      {showQuality && <Num label={t('recommend.trafficCfg.trial.t34', { defaultValue: '质量分' })} value={raw.quality} onChange={v => set({ ...raw, quality: v })} min={0} max={5} step={0.5} />}
      {showDistance && <Num label={t('recommend.trafficCfg.trial.t35', { defaultValue: '距离' })} value={raw.distance} onChange={v => set({ ...raw, distance: v })} min={0} max={50} unit={t(trafficUnitKey('km'), { defaultValue: 'km' })} />}
      {showTagHeat && <Num label="匹配标签热度 H" value={raw.tagHeat ?? 0} onChange={v => set({ ...raw, tagHeat: v })} min={0} max={1000000} />}
    </div>
  )
  const customCalculation = (label: string, raw: RankRaw, norms: RankNorms, score: number | null) => (
    <div className="traffic-trial__module" aria-label={`${label}代入计算`}>
      <div className="traffic-trial__module-title">{label} · 自定义因子代入计算</div>
      {primaryFactors.map(factor => (
        <div className="traffic-trial__row" key={factor}>
          <span>{RANK_FACTOR_LABEL[factor]}</span>
          <TrafficMath display={false} latex={rankFactorCalculationLatex(factor as RankFactorKey, raw, norms, maxDistance, maxTagHeat)} />
        </div>
      ))}
      <div className="traffic-trial__formula">
        <TrafficMath display={false} latex={customScoreCalculationLatex(primaryFactors as RankFactorKey[], norms, score)} />
      </div>
    </div>
  )
  return (
    <>
      <TrialTrigger aria={`${name}试算`} label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title={`${name}试算`} width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">① 主排序规则（当前：{presetLabel}）</div>
              {primaryFormula && <div className="traffic-trial__formula"><TrafficMath display={false} latex={primaryFormula} /></div>}
              {preset !== 'consumeFirst' && primaryFactors.map(factor => (
                <div className="traffic-trial__row" key={factor}>
                  <span>{RANK_FACTOR_LABEL[factor]}</span>
                  <TrafficMath display={false} latex={RANK_FACTOR_LATEX[factor as RankFactorKey]} />
                </div>
              ))}
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 同分决胜（当前：{tieLabel}）</div>
              <p className="traffic-trial__note">{RANK_TIE_DESC[tieRule] ?? '按当前同分决胜选项排序。'}</p>
              {RANK_TIE_LATEX[tieRule] && <div className="traffic-trial__formula"><TrafficMath display={false} latex={RANK_TIE_LATEX[tieRule]} /></div>}
            </div>
            {periodOn && (
              <div className="traffic-trial__module">
                <div className="traffic-trial__module-title">③ 时段与候补分层（补齐层：{fallbackLabel}）</div>
                <p className="traffic-trial__note">先比时段层：当前时段层整体排在各候补层之前，候补层之间按配置顺序；层内才比主排序分与同分决胜，候补商家不会因同分决胜而排到当前时段商家前面。</p>
                <p className="traffic-trial__note">当前时段候选不足时，才按补齐层顺序逐层补入候选池；各层取完仍不足，由瀑布流自然流量兜底算法补位（终态，本算法不再补）。</p>
                {fallbackLayers.length === 0 && <p className="traffic-trial__note">未勾选辅营／相邻：仅当前时段层与全时段层生效。</p>}
              </div>
            )}
            {showFreq && (
              <div className="traffic-trial__module">
                <div className="traffic-trial__module-title">{periodOn ? '④' : '③'} 频控与递补</div>
                <p className="traffic-trial__note">排序完成后按商家频控过滤：窗口内已达上限的商家不展示，由下一名合格商家顶上；仍无合格商家由瀑布流自然流量兜底算法补位。</p>
                <p className="traffic-trial__note">频控不改变排序分，也不改变时段层与同分决胜；它只决定排序结果里谁最终被展示。</p>
              </div>
            )}
            {showTagHeat && (
              <div className="traffic-trial__module">
                <div className="traffic-trial__module-title">匹配标签热度来源</div>
                <p className="traffic-trial__note">流程：商家全部标签 → 商家达标标签 → 与用户达标标签交集 → 交集标签商家有效分求和。</p>
                <div className="traffic-trial__formula"><TrafficMath display={false} latex={'H = \\sum_{i \\in A \\cap B} a_i'} /></div>
                <p className="traffic-trial__note">例：100 个标签 → 50 个达标 → 15 个匹配 → H = 这 15 个匹配标签的商家分合计；100 和 50 只表示筛选过程，不直接参与求和。</p>
              </div>
            )}
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module" aria-label="坑位排序配置输入">
              <div className="traffic-trial__module-title">配置输入</div>
              <div className="traffic-trial__fields">
                {showMaxDistance && <Num
                  label="候选池实际最大直线距离"
                  labelHelp={<HelpPopover
                    title="候选池实际最大直线距离说明"
                    ariaLabel="候选池实际最大直线距离说明"
                    width={460}
                    maxHeight={360}
                    content={[
                      { label: '来源', body: '极马系统提供商家所属商圈方位与配送范围；用户所在位置先决定所属商圈，再用用户到商家的直线距离判断是否落在商家配送范围内。', tone: 'info' },
                      { label: '这个值是什么', body: '本轮参与排序的合格候选商家中，用户到商家直线距离的实际最大值，仅作为距离归一化的分母：x̂_distance = 1 − d ÷ d_max。', tone: 'neutral' },
                      { label: '与配送范围的区别', body: '配送范围是上游召回边界，已在进入排序前过滤完成；d_max 是过滤后候选池的实际统计值，不是人工配置的配送范围上限。', tone: 'warn' },
                    ]}
                  />}
                  value={maxDistance} onChange={setMaxDistance} min={1} max={50} unit={t(trafficUnitKey('km'), { defaultValue: 'km' })} />}
              </div>
              <p className="traffic-trial__note">当前策略：{presetLabel}；同分决胜：{tieLabel}{periodOn ? `；时段与候补：${fallbackLabel}` : ''}。仅展示当前策略与实际决胜所需的参数。</p>
              <div className="traffic-trial__rows">
                {row('商家 A', a, setA)}
                {row('商家 B', b, setB)}
              </div>
              {periodOn && (
                <div className="traffic-trial__fields">
                  <label className="traffic-trial__field"><span>商家 A 时段层</span>
                    <Select size="small" aria-label="商家 A 时段层" value={layerA} style={{ width: 200 }} options={layerOptions} onChange={setLayerA} />
                  </label>
                  <label className="traffic-trial__field"><span>商家 B 时段层</span>
                    <Select size="small" aria-label="商家 B 时段层" value={layerB} style={{ width: 200 }} options={layerOptions} onChange={setLayerB} />
                  </label>
                </div>
              )}
            </div>
            {preset === 'custom' && !invalidSample && primaryFactors.length > 0 && (
              <div className="traffic-trial__rows">
                {customCalculation('商家 A', a, na, sa)}
                {customCalculation('商家 B', b, nb, sb)}
              </div>
            )}
            {preset !== 'custom' && !invalidSample && sa !== null && sb !== null && (
              <div className="traffic-trial__module" aria-label="坑位排序代入计算">
                <div className="traffic-trial__module-title">③ 代入计算</div>
                <div className="traffic-trial__formula">
                  <TrafficMath display={false} latex={preset === 'matchFirst'
                    ? `S_A = ${sa.toFixed(4)},\\quad S_B = ${sb.toFixed(4)}`
                    : `S_A = R_A = ${a.remaining},\\quad S_B = R_B = ${b.remaining}`} />
                </div>
              </div>
            )}
            {tieValues && <p className="traffic-trial__note">{tieValues}</p>}
            {showTagHeat && <p className="traffic-trial__note">当前原始热度：A H = {a.tagHeat ?? 0}；B H = {b.tagHeat ?? 0}；H_max = {maxTagHeat}。</p>}
            <div className="traffic-trial__result">
              <Tag color="processing">{resultText}</Tag>
              {!invalidSample && sa !== null && sb !== null && sa === sb && tieOrder === 0 && !layerDecides && (
                <Button size="small" icon={<ReloadOutlined />} onClick={() => setRandomSeed(newRandomSeed())}>重新随机</Button>
              )}
            </div>
            {showFreq && (
              <div className="traffic-trial__module" aria-label="商家频控与递补">
                <div className="traffic-trial__module-title">④ 商家频控与递补（窗口 {freqHours} 小时 / 上限 {freqTimes} 次）</div>
                <div className="traffic-trial__fields">
                  <Num label="商家 A 窗口内已曝光" value={shownA} onChange={setShownA} min={0} max={1000} />
                  <Num label="商家 B 窗口内已曝光" value={shownB} onChange={setShownB} min={0} max={1000} />
                </div>
                <div className="traffic-trial__result">
                  <Tag color={finalShown ? 'success' : 'warning'}>{freqText}</Tag>
                </div>
                <p className="traffic-trial__note">次数是上限不是配额：达上限后轮转其他合格商家；全部达上限由自然流补位。窗口与上限取自「商家频控」配置。</p>
              </div>
            )}
            <p className="traffic-trial__note">{preset === 'matchFirst' ? '仅比较已合格候选；此处不模拟标签准入。'
              : preset === 'consumeFirst' ? '仅比较已合格候选：按剩余曝光次数降序，不受冷启动方向影响；此处不模拟标签准入。'
                : '仅比较已合格候选：所选因子先归一到 0–1 再等权平均；此处不模拟标签准入。'}</p>
          </div>
        </div>
      </TrialModal>
    </>
  )
}

/** 历史曝光比例试算：P(i)=剩余i÷Σ剩余（只读历史策略的公式演示）。 */
export function ExposureTrial() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [ra, setRa] = useState(100)
  const [rb, setRb] = useState(60)
  const [rc, setRc] = useState(40)
  const sum = ra + rb + rc
  const p = (v: number) => (sum > 0 ? ((v / sum) * 100).toFixed(1) : '0.0')
  return (
    <>
      <TrialTrigger aria="曝光比例试算" onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title="历史曝光比例试算">
        <div className="traffic-trial__fields">
          <Num label={t('recommend.trafficCfg.trial.t37', { defaultValue: 'A 剩余曝光量' })} value={ra} onChange={setRa} min={0} max={100000} />
          <Num label={t('recommend.trafficCfg.trial.t38', { defaultValue: 'B 剩余曝光量' })} value={rb} onChange={setRb} min={0} max={100000} />
          <Num label={t('recommend.trafficCfg.trial.t39', { defaultValue: 'C 剩余曝光量' })} value={rc} onChange={setRc} min={0} max={100000} />
        </div>
        <div className="traffic-trial__formula">Σ剩余 = {sum}；P(A)={p(ra)}%；P(B)={p(rb)}%；P(C)={p(rc)}%</div>
        <p className="traffic-trial__note">历史策略「剩余流量包比例分配」的公式演示；当前目标口径为兴趣匹配优先，本试算不改变保存策略。</p>
      </TrialModal>
    </>
  )
}

function parseNames(text: string): string[] {
  return [...new Set(text.split(/[,，]/).map(x => x.trim()).filter(Boolean))]
}

/** 偏好门槛试算：两侧独立门槛 → 达标集合、交集、覆盖率与准入判定；可模拟售罄或下架商品标签截断。 */
export function ThresholdTrial({ values, doc, sections }: { values: Partial<TrafficAlgorithmValues>; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const label = useDocTrialLabel()
  const [open, setOpen] = useState(false)
  const [userTags, setUserTags] = useState<TagScore[]>([{ label: '汉堡', score: 100 }, { label: '沙拉', score: 12 }, { label: '薯条', score: 8 }])
  const [merchantTags, setMerchantTags] = useState<TagScore[]>([{ label: '汉堡', score: 120 }, { label: '沙拉', score: 30 }, { label: '甜品', score: 20 }])
  const [unavailable, setUnavailable] = useState<string[]>([])
  const [uMin, setUMin] = useState(values.userPreferenceMinScore ?? 10)
  const [mMin, setMMin] = useState(values.merchantPreferenceMinScore ?? 50)
  const coverageThreshold = values.coverageFilterEnabled === true ? (values.matchThreshold ?? 30) : 0
  const availability = unavailable.length > 0 ? Object.fromEntries(unavailable.map(name => [name, false])) : undefined
  const result = matchOf(userTags, merchantTags, uMin, mMin, availability)
  const admitted = result.coveredCount > 0 && (coverageThreshold === 0 || result.coverage >= coverageThreshold)
  const patchUser = (index: number, patch: Partial<TagScore>) => setUserTags(prev => prev.map((tag, i) => (i === index ? { ...tag, ...patch } : tag)))
  const patchMerchant = (index: number, patch: Partial<TagScore>) => setMerchantTags(prev => prev.map((tag, i) => (i === index ? { ...tag, ...patch } : tag)))
  // 改名时同步迁移售罄下架截断名单，避免开关与标签名失配。
  const renameMerchant = (index: number, next: string) => {
    const previous = merchantTags[index]?.label
    patchMerchant(index, { label: next })
    if (previous) setUnavailable(prev => prev.map(name => (name === previous ? next : name)))
  }
  const toggleAvailable = (id: string, available: boolean) =>
    setUnavailable(prev => (available ? prev.filter(name => name !== id) : [...new Set([...prev, id])]))
  return (
    <>
      <TrialTrigger aria="偏好门槛试算" label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title="偏好门槛与达标集合试算" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">① 门槛与达标集合公式</div>
              <DocFormulaBlock specId="thresholdFilter" />
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 售罄或下架商品标签截断</div>
              <p className="traffic-trial__note">商家标签对应的商品全部售罄或下架时，该标签不计入 A_m，覆盖率分子与相似度维度一并剔除。执行端尚未接入，试算中为模拟输入。</p>
            </div>
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">用户标签（≥ {uMin} 入选）</div>
              <div className="traffic-trial__rows">
                {userTags.map((tag, i) => (
                  <div className="traffic-trial__row" key={i}>
                    <Input size="small" value={tag.label} style={{ width: 70 }} aria-label={`用户标签${i + 1}`} onChange={e => patchUser(i, { label: e.target.value })} />
                    <Num label="用户分" value={tag.score} onChange={v => patchUser(i, { score: v })} min={0} max={1000} />
                    <Tag color={tag.score >= uMin ? 'success' : 'default'}>{tag.score >= uMin ? '入选' : '未入选'}</Tag>
                    <Button size="small" type="text" danger aria-label={`删除用户标签${i + 1}`} icon={<DeleteOutlined />} onClick={() => setUserTags(prev => prev.filter((_, j) => j !== i))} />
                  </div>
                ))}
                {userTags.length < 8 && (
                  <Button size="small" type="link" style={{ color: 'var(--brand)' }} icon={<PlusOutlined aria-hidden />} onClick={() => setUserTags(prev => [...prev, { label: `标签${prev.length + 1}`, score: 0 }])}>加一行</Button>
                )}
              </div>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">商家标签（≥ {mMin} 达标；关闭「商品可购买」即模拟售罄或下架截断）</div>
              <div className="traffic-trial__rows">
                {merchantTags.map((tag, i) => {
                  const id = tag.label.normalize('NFKC').trim()
                  const covered = result.coveredLabels.includes(id)
                  const soldOut = unavailable.includes(id)
                  return (
                    <div className="traffic-trial__row" key={i}>
                      <Input size="small" value={tag.label} style={{ width: 70 }} aria-label={`商家标签${i + 1}`} onChange={e => renameMerchant(i, e.target.value)} />
                      <Num label="商家分" value={tag.score} onChange={v => patchMerchant(i, { score: v })} min={0} max={1000} />
                      <Tag color={tag.score >= mMin ? 'success' : 'default'}>{tag.score >= mMin ? '达标' : '未达标'}</Tag>
                      {covered && <Tag color="processing">计入</Tag>}
                      {soldOut && <Tag color="error">售罄下架截断</Tag>}
                      <Switch size="small" aria-label={`商家标签${i + 1} 商品可购买`} checked={!soldOut} onChange={v => toggleAvailable(id, v)} />
                      <Button size="small" type="text" danger aria-label={`删除商家标签${i + 1}`} icon={<DeleteOutlined />} onClick={() => setMerchantTags(prev => prev.filter((_, j) => j !== i))} />
                    </div>
                  )
                })}
                {merchantTags.length < 8 && (
                  <Button size="small" type="link" style={{ color: 'var(--brand)' }} icon={<PlusOutlined aria-hidden />} onClick={() => setMerchantTags(prev => [...prev, { label: `标签${prev.length + 1}`, score: 0 }])}>加一行</Button>
                )}
              </div>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">门槛与结果</div>
              <div className="traffic-trial__fields">
                <Num label="用户门槛 θ_u" value={uMin} onChange={setUMin} min={0} max={1000} />
                <Num label="商家门槛 θ_m" value={mMin} onChange={setMMin} min={0} max={1000} />
              </div>
              <div className="traffic-trial__row"><strong>用户达标 A_u</strong><span>{result.userSelCount > 0 ? `共 ${result.userSelCount} 个` : '空集 → 用户冷启动'}</span></div>
              <div className="traffic-trial__row"><strong>商家达标 A_m</strong><span>{result.merchantSelCount > 0 ? `共 ${result.merchantSelCount} 个` : '空集 → 商家冷启动／准空分支'}</span></div>
              {result.unavailableLabels.length > 0 && (
                <div className="traffic-trial__row"><strong>售罄下架截断</strong><span>{result.unavailableLabels.join('、')}（对应商品全部售罄或下架，不计入 A_m）</span></div>
              )}
              <div className="traffic-trial__row"><strong>交集</strong><span>{result.coveredLabels.length > 0 ? result.coveredLabels.join('、') : '无共同达标标签'}</span></div>
              <div className="traffic-trial__result">
                <span>覆盖率 = {result.coveredCount} ÷ {result.userSelCount} = {result.coverage.toFixed(1)}%</span>
                <span>{admitted ? '通过准入' : coverageThreshold > 0 ? `未达最低覆盖 ${coverageThreshold}%` : '无共同达标标签，不通过准入'}</span>
              </div>
              <p className="traffic-trial__note">门槛只做准入过滤、不参与排序；覆盖率分母是用户全部达标标签数，不按数量截断。</p>
            </div>
          </div>
        </div>
      </TrialModal>
    </>
  )
}

const RECALL_PERIODS = ['早餐', '午餐', '下午茶', '晚餐', '宵夜']
const adjacentPeriodsOf = (period: string) => {
  const index = RECALL_PERIODS.indexOf(period)
  if (index < 0) return []
  return [RECALL_PERIODS[index - 1], RECALL_PERIODS[index + 1]].filter((item): item is string => Boolean(item))
}

/** 预设候选对应公式算例：甲（全部满足）、乙（打烊不接收预定）、丙（汉堡商品下架）。 */
const RECALL_PRESETS: RecallCandidate[] = [
  { name: '甲', purchased: true, remaining: 900, displayable: true, inTradeArea: true, deliveryCovers: true, period: '午餐', tags: [{ label: '汉堡', score: 120 }, { label: '沙拉', score: 30 }], availability: {} },
  { name: '乙', purchased: true, remaining: 800, displayable: false, inTradeArea: true, deliveryCovers: true, period: '午餐', tags: [{ label: '汉堡', score: 200 }], availability: {} },
  { name: '丙', purchased: true, remaining: 700, displayable: true, inTradeArea: true, deliveryCovers: true, period: '晚餐', tags: [{ label: '汉堡', score: 90 }], availability: { 汉堡: false } },
]

/** 召回候选池试算：逐道过约束链并给出丢弃原因；含商家资格与售罄或下架商品标签截断两个场景。 */
export function RecallPoolTrial({ values, doc, sections }: { values: Partial<TrafficAlgorithmValues>; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const label = useDocTrialLabel()
  const [open, setOpen] = useState(false)
  const [currentPeriod, setCurrentPeriod] = useState('午餐')
  const [regionScope, setRegionScope] = useState(values.coldStartRegionScope ?? 'delivery')
  const [candidates, setCandidates] = useState<RecallCandidate[]>(RECALL_PRESETS)
  const update = (index: number, patch: Partial<RecallCandidate>) =>
    setCandidates(prev => prev.map((candidate, i) => (i === index ? { ...candidate, ...patch } : candidate)))
  const rows = evaluateRecallPool(candidates, {
    regionScope,
    mealPeriodPriorityEnabled: values.mealPeriodPriorityEnabled !== false,
    mealPeriodFallbackLayers: values.mealPeriodFallbackLayers ?? [],
    currentPeriod,
    adjacentPeriods: adjacentPeriodsOf(currentPeriod),
    merchantMinScore: values.merchantPreferenceMinScore ?? 50,
  })
  const layerLabel = (layer: string | null) => (layer === 'current' ? '当前时段' : layer === 'secondary' ? '辅营时段' : layer === 'adjacent' ? '相邻时段' : layer === 'rest' ? '全时段' : '不分层')
  return (
    <>
      <TrialTrigger aria="召回候选池试算" label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title="召回候选池约束链试算" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">① 候选池约束链公式</div>
              <DocFormulaBlock specId="recallPool" />
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 过滤顺序与售罄下架截断</div>
              <p className="traffic-trial__note">已购本广告 → 余量 → 商家资格 → 区域 → 时段分层；先命中先丢弃，被丢弃的商家其标签完全不参与覆盖率与相似度。</p>
              <p className="traffic-trial__note">进池商家的标签若对应商品全部售罄或下架，该标签不计入商家达标集合（售罄或下架商品标签截断）。执行端尚未接入，本面板仅演示目标规则。</p>
            </div>
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">用户与召回配置</div>
              <div className="traffic-trial__fields">
                <label className="traffic-trial__field"><span>用户当前时段</span>
                  <Select size="small" aria-label="用户当前时段" value={currentPeriod} style={{ width: 120 }} options={RECALL_PERIODS.map(p => ({ label: p, value: p }))} onChange={setCurrentPeriod} />
                </label>
                <label className="traffic-trial__field"><span>区域召回范围</span>
                  <Select size="small" aria-label="区域召回范围" value={regionScope} style={{ width: 150 }} onChange={setRegionScope} options={[
                    { label: '配送范围内', value: 'delivery' }, { label: '用户所在商圈', value: 'tradeArea' },
                  ]} />
                </label>
              </div>
            </div>
            {candidates.map((candidate, index) => (
              <div className="traffic-trial__module" key={candidate.name}>
                <div className="traffic-trial__module-title">候选 {candidate.name}（标签：{candidate.tags.map(tag => `${tag.label} ${tag.score}`).join('、')}）</div>
                <div className="traffic-trial__fields">
                  <label className="traffic-trial__field"><span>已购本广告</span>
                    <Switch size="small" aria-label={`${candidate.name} 已购本广告`} checked={candidate.purchased} onChange={v => update(index, { purchased: v })} />
                  </label>
                  <Num label={`${candidate.name} 余量`} value={candidate.remaining} onChange={v => update(index, { remaining: v })} min={0} max={100000} />
                  <label className="traffic-trial__field"><span>资格可展示</span>
                    <Switch size="small" aria-label={`${candidate.name} 资格可展示`} checked={candidate.displayable} onChange={v => update(index, { displayable: v })} />
                  </label>
                  <label className="traffic-trial__field"><span>配送覆盖用户</span>
                    <Switch size="small" aria-label={`${candidate.name} 配送覆盖用户`} checked={candidate.deliveryCovers} onChange={v => update(index, { deliveryCovers: v })} />
                  </label>
                  <label className="traffic-trial__field"><span>在用户商圈</span>
                    <Switch size="small" aria-label={`${candidate.name} 在用户商圈`} checked={candidate.inTradeArea} onChange={v => update(index, { inTradeArea: v })} />
                  </label>
                  <label className="traffic-trial__field"><span>主营时段</span>
                    <Select size="small" aria-label={`${candidate.name} 主营时段`} value={candidate.period} style={{ width: 110 }} options={RECALL_PERIODS.map(p => ({ label: p, value: p }))} onChange={v => update(index, { period: v })} />
                  </label>
                  <label className="traffic-trial__field"><span>辅营时段</span>
                    <Select size="small" mode="multiple" aria-label={`${candidate.name} 辅营时段`} value={candidate.secondaryPeriods ?? []} style={{ width: 180 }} options={RECALL_PERIODS.map(p => ({ label: p, value: p }))} onChange={v => update(index, { secondaryPeriods: v })} />
                  </label>
                  <label className="traffic-trial__field"><span>售罄或下架商品标签截断</span>
                    <Input size="small" aria-label={`${candidate.name} 售罄或下架标签`} style={{ width: 140 }} placeholder="如：汉堡"
                      value={Object.keys(candidate.availability ?? {}).filter(name => candidate.availability?.[name] === false).join(', ')}
                      onChange={e => update(index, { availability: Object.fromEntries(parseNames(e.target.value).map(name => [name, false])) })} />
                  </label>
                </div>
              </div>
            ))}
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">判定结果</div>
              <div className="traffic-quota-table-wrap">
                <table className="traffic-quota-table">
                  <thead><tr><th>候选</th><th>结果</th><th>原因</th><th>时段层</th><th>达标标签</th><th>售罄下架截断</th><th>未达门槛</th></tr></thead>
                  <tbody>{rows.map(row => (
                    <tr key={row.name}>
                      <th>{row.name}</th>
                      <td>{row.pass ? '进池' : '丢弃'}</td>
                      <td>{row.reason}</td>
                      <td>{layerLabel(row.periodLayer)}</td>
                      <td>{row.pass ? row.qualified.join('、') || '—' : '不参与计算'}</td>
                      <td>{row.pass ? row.unavailable.join('、') || '—' : '—'}</td>
                      <td>{row.pass ? row.belowThreshold.join('、') || '—' : '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </TrialModal>
    </>
  )
}

/** 标签截断豁免试算：对比关闭/开启时的相似度输入向量，直观列出「开启多纳入」与「关闭舍弃」的标签。 */
export function TruncationTrial({ values, doc, sections }: { values: Partial<TrafficAlgorithmValues>; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const label = useDocTrialLabel()
  const [open, setOpen] = useState(false)
  const [userTags, setUserTags] = useState<TagScore[]>([{ label: '汉堡', score: 100 }, { label: '沙拉', score: 12 }, { label: '薯条', score: 8 }])
  const [merchantTags, setMerchantTags] = useState<TagScore[]>([{ label: '汉堡', score: 120 }, { label: '沙拉', score: 30 }, { label: '甜品', score: 20 }])
  const [uMin, setUMin] = useState(values.userPreferenceMinScore ?? 10)
  const [mMin, setMMin] = useState(values.merchantPreferenceMinScore ?? 50)
  const metric = values.similarityMetric ?? 'cosine'
  const metricLabel = TRAFFIC_FIELDS.similarityMetric.options?.find(o => o.value === metric)?.label ?? metric
  // 关闭＝达标并集（matchOf 已按两侧门槛过滤）；开启＝全部有效正分（门槛传 0）。
  const base = matchOf(userTags, merchantTags, uMin, mMin)
  const offRows = base.rows
  const onRows = buildAllPositiveRows(userTags, merchantTags)
  const offMap = new Map(offRows.map(row => [row.label, row]))
  const added = onRows.filter(row => !offMap.has(row.label))
  const changed = onRows.filter(row => { const prev = offMap.get(row.label); return prev !== undefined && (prev.a !== row.a || prev.b !== row.b) })
  const offSim = computeSimilarity(offRows, metric).value
  const onSim = computeSimilarity(onRows, metric).value
  const vectorText = (rows: SimRow[]) => rows.map(row => `${row.label}(${row.a}, ${row.b})`).join('、') || '无维度'
  const patchUser = (index: number, patch: Partial<TagScore>) => setUserTags(prev => prev.map((tag, i) => (i === index ? { ...tag, ...patch } : tag)))
  const patchMerchant = (index: number, patch: Partial<TagScore>) => setMerchantTags(prev => prev.map((tag, i) => (i === index ? { ...tag, ...patch } : tag)))
  return (
    <>
      <TrialTrigger aria="标签截断豁免试算" label={label} onClick={() => setOpen(true)} />
      <TrialModal open={open} onClose={() => setOpen(false)} title="标签截断豁免试算" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
        <div className="traffic-trial__grid">
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">① 豁免公式（相似度输入范围）</div>
              <DocFormulaBlock specId="truncationExemption" />
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">② 作用边界</div>
              <p className="traffic-trial__note">豁免只改变相似度的输入维度：开启时未达门槛但仍有正分的标签也进入向量。覆盖率、共同达标标签准入、冷启动判定与匹配标签热度均不变。</p>
              <p className="traffic-trial__note">不恢复历史累计分：已被衰减清零或闲置清理的标签不会因开启豁免而回来。</p>
            </div>
          </div>
          <div className="traffic-trial__col">
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">用户标签（≥ {uMin} 入选）</div>
              <div className="traffic-trial__rows">
                {userTags.map((tag, i) => (
                  <div className="traffic-trial__row" key={i}>
                    <Input size="small" value={tag.label} style={{ width: 70 }} aria-label={`豁免用户标签${i + 1}`} onChange={e => patchUser(i, { label: e.target.value })} />
                    <Num label="用户分" value={tag.score} onChange={v => patchUser(i, { score: v })} min={0} max={1000} />
                    <Tag color={tag.score >= uMin ? 'success' : 'default'}>{tag.score >= uMin ? '入选' : '未入选'}</Tag>
                    <Button size="small" type="text" danger aria-label={`删除豁免用户标签${i + 1}`} icon={<DeleteOutlined />} onClick={() => setUserTags(prev => prev.filter((_, j) => j !== i))} />
                  </div>
                ))}
                {userTags.length < 8 && (
                  <Button size="small" type="link" style={{ color: 'var(--brand)' }} icon={<PlusOutlined aria-hidden />} onClick={() => setUserTags(prev => [...prev, { label: `标签${prev.length + 1}`, score: 0 }])}>加一行</Button>
                )}
              </div>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">商家标签（≥ {mMin} 达标）</div>
              <div className="traffic-trial__rows">
                {merchantTags.map((tag, i) => (
                  <div className="traffic-trial__row" key={i}>
                    <Input size="small" value={tag.label} style={{ width: 70 }} aria-label={`豁免商家标签${i + 1}`} onChange={e => patchMerchant(i, { label: e.target.value })} />
                    <Num label="商家分" value={tag.score} onChange={v => patchMerchant(i, { score: v })} min={0} max={1000} />
                    <Tag color={tag.score >= mMin ? 'success' : 'default'}>{tag.score >= mMin ? '达标' : '未达标'}</Tag>
                    {base.coveredLabels.includes(tag.label.normalize('NFKC').trim()) && <Tag color="processing">计入</Tag>}
                    <Button size="small" type="text" danger aria-label={`删除豁免商家标签${i + 1}`} icon={<DeleteOutlined />} onClick={() => setMerchantTags(prev => prev.filter((_, j) => j !== i))} />
                  </div>
                ))}
                {merchantTags.length < 8 && (
                  <Button size="small" type="link" style={{ color: 'var(--brand)' }} icon={<PlusOutlined aria-hidden />} onClick={() => setMerchantTags(prev => [...prev, { label: `标签${prev.length + 1}`, score: 0 }])}>加一行</Button>
                )}
              </div>
            </div>
            <div className="traffic-trial__module">
              <div className="traffic-trial__module-title">门槛与两种模式的向量对比</div>
              <div className="traffic-trial__fields">
                <Num label="用户门槛 θ_u" value={uMin} onChange={setUMin} min={0} max={1000} />
                <Num label="商家门槛 θ_m" value={mMin} onChange={setMMin} min={0} max={1000} />
              </div>
              <div className="traffic-trial__row"><strong>关闭时向量</strong><span>{vectorText(offRows)}</span></div>
              <div className="traffic-trial__row"><strong>开启时向量</strong><span>{vectorText(onRows)}</span></div>
              <div className="traffic-trial__row"><strong>开启多纳入的维度</strong><span>{added.length > 0 ? added.map(row => `${row.label}(${row.a}, ${row.b})`).join('、') : '无'}</span></div>
              <div className="traffic-trial__row"><strong>关闭时被舍弃的分值</strong><span>{changed.length > 0 ? changed.map(row => { const prev = offMap.get(row.label)!; return `${row.label}：(${prev.a}, ${prev.b}) → (${row.a}, ${row.b})` }).join('、') : '无'}</span></div>
              <div className="traffic-trial__result">
                <span>覆盖率（两模式相同）= {base.coveredCount} ÷ {base.userSelCount} = {base.coverage.toFixed(1)}%</span>
                <span>{metricLabel}：关闭 {(offSim * 100).toFixed(2)}% → 开启 {(onSim * 100).toFixed(2)}%</span>
              </div>
              <p className="traffic-trial__note">括号内为（商家分, 用户分）；缺失侧补 0。覆盖率不变说明豁免不改准入，只改相似度输入。</p>
            </div>
          </div>
        </div>
      </TrialModal>
    </>
  )
}
