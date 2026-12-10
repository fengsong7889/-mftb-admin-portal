/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button, ConfigProvider, Modal } from 'antd'
import { ArrowDownOutlined, ArrowLeftOutlined, ClockCircleOutlined, FileTextOutlined, InfoCircleOutlined, ReadOutlined, SyncOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { TRAFFIC_DEFAULTS, trafficFieldLabel, type TrafficAlgorithmValues } from './config'
import { buildPanoramaLayers, buildPanoramaModules, layerNumber, panoramaValue, type PanoramaLayer, type PanoramaModule, type PanoramaModuleId } from './panoramaModel'
import { buildPanoramaLessons, type PanoramaLesson } from './panoramaLessons'
import { DocFormulaBlock } from './TrafficMath'
import { DOC_SOURCE } from './trafficFormulaSpec'
import './TrafficPanorama.css'

interface Props {
  values?: Partial<TrafficAlgorithmValues>
  sourceLabel?: string
  onBack: () => void
}

/** 各模块的公式、步骤和算例均超过短说明容量，统一放入只读弹窗，避免撑高整层。 */
function RuleCard({ module, onDetails }: { module: PanoramaModule; onDetails: () => void }) {
  const { t } = useTranslation()
  // 规则卡没有文档公式，入口文案与可访问名同步改为「規則與算例」，避免读者误以为内含投流文档公式。
  const isRuleCard = Boolean(module.detailLabel)
  return (
    <article className="traffic-rule">
      <div className="traffic-rule__heading">
        <div className="traffic-rule__identity">
          <h3 className="traffic-rule__title">{module.title}</h3>
          {module.badge && <span className={`traffic-rule__badge${module.badgeTone === 'selected' ? ' traffic-rule__badge--selected' : ''}`}>{module.badge}</span>}
        </div>
        <Button type="text" size="small" className="traffic-rule__detail-button" icon={<FileTextOutlined />}
          aria-label={isRuleCard ? t('recommend.trafficPanorama.ui.detailRulesAria', { module: module.title }) : t('recommend.trafficPanorama.ui.detailFormulaAria', { module: module.title })}
          aria-haspopup="dialog" onClick={onDetails}>{module.detailLabel ?? t('recommend.trafficPanorama.ui.detailFormula')}</Button>
      </div>
      <p className="traffic-rule__summary">{module.summary}</p>
    </article>
  )
}

/** 文档公式直接复用共享公式块；文档没有对应公式的业务说明显式标为「扩展说明」，标签计分策略的口径标为「既有规则」，两者都不冒充文档公式。 */
function LessonBlock({ lesson }: { lesson: PanoramaLesson }) {
  const { t } = useTranslation()
  if (lesson.origin === 'doc') return <DocFormulaBlock specId={lesson.specId} />
  const isPolicy = lesson.origin === 'tagPolicy'
  return (
    <section className={`traffic-formula__lesson ${isPolicy ? 'traffic-formula__lesson--policy' : 'traffic-formula__lesson--exploration'}`}>
      <div className="traffic-formula__lesson-head"><span className="traffic-formula__origin">{isPolicy ? t('recommend.trafficPanorama.ui.originPolicy') : t('recommend.trafficPanorama.ui.originExploration')}</span><h3>{lesson.title}</h3></div>
      <p className="traffic-formula__lesson-summary">{lesson.summary}</p>
      <h4>{t('recommend.trafficPanorama.ui.stepsTitle')}</h4>
      <ol className="traffic-formula__steps">{lesson.steps.map(step => <li key={step}>{step}</li>)}</ol>
      {lesson.example && <section className="traffic-formula__example" aria-label={t('recommend.trafficPanorama.ui.exampleAria', { title: lesson.title })}>
        <h4>{t('recommend.trafficPanorama.ui.exampleTitle')} <span>{t('recommend.trafficPanorama.ui.exampleTag')}</span></h4>
        <div className="traffic-formula__input"><b>{t('recommend.trafficPanorama.ui.inputLabel')}</b><p>{lesson.example.input}</p></div>
        <div className="traffic-formula__calculation"><b>{t('recommend.trafficPanorama.ui.calcLabel')}</b><ol className="traffic-formula__steps">{lesson.example.steps.map(step => <li key={step}>{step}</li>)}</ol></div>
        <div className="traffic-formula__result"><b>{t('recommend.trafficPanorama.ui.resultLabel')}</b><strong>{lesson.example.result}</strong></div>
      </section>}
      {lesson.note && <p className="traffic-formula__boundary"><InfoCircleOutlined aria-hidden />{lesson.note}</p>}
    </section>
  )
}

function FormulaDetails({ module, lessons, values, sourceLabel }: {
  module: PanoramaModule; lessons: PanoramaLesson[]; values: Partial<TrafficAlgorithmValues>; sourceLabel: string
}) {
  const { t } = useTranslation()
  return (
    <div className="traffic-formula">
      <div className="traffic-formula__notice" role="note"><InfoCircleOutlined aria-hidden /><span>{t('recommend.trafficPanorama.ui.formulaNoticeLead', { title: DOC_SOURCE.title, version: DOC_SOURCE.version, status: DOC_SOURCE.status })}<strong>{t('recommend.trafficPanorama.ui.formulaNoticeStrong')}</strong>{t('recommend.trafficPanorama.ui.formulaNoticeTail')}</span></div>
      {values.matchingIncludeSubthresholdTags === true && <div className="traffic-formula__notice" role="note">
        <InfoCircleOutlined /><span>{t('recommend.trafficCfg.truncation.baselineNote')} {t('recommend.trafficCfg.truncation.boundaryBody')}</span>
      </div>}
      {lessons.map(lesson => <LessonBlock key={lesson.origin === 'doc' ? lesson.specId : lesson.title} lesson={lesson} />)}
      {module.matrix && <section className="traffic-formula__matrix">
        <h3>{module.matrix.caption}</h3>
        <table>
          <thead><tr>{module.matrix.headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
          <tbody>{module.matrix.rows.map((row, rowIndex) => <tr key={`matrix-row-${rowIndex}`}>
            {row.map((cell, cellIndex) => cellIndex === 0
              ? <th key={`matrix-head-${rowIndex}`} scope="row">{cell}</th>
              : <td key={`matrix-cell-${rowIndex}-${cellIndex}`}>{cell}</td>)}
          </tr>)}</tbody>
        </table>
      </section>}
      <section className="traffic-formula__config">
        <h3>{t('recommend.trafficPanorama.ui.configTitle')}</h3>
        <p className="traffic-formula__source">{t('recommend.trafficPanorama.ui.configSource', { source: sourceLabel })}</p>
        <p>{module.params}</p>
        {module.fields.length > 0 ? <dl className="traffic-formula__fields">{module.fields.map(field => <div key={field}>
          <dt>{trafficFieldLabel(field)}<small>{field}</small></dt><dd>{panoramaValue(values, field)}</dd>
        </div>)}</dl> : <p className="traffic-formula__source">{module.policyRefs?.length
          ? t('recommend.trafficPanorama.ui.noFieldsPolicy')
          : t('recommend.trafficPanorama.ui.noFields')}</p>}
        {module.policyRefs && module.policyRefs.length > 0 && <dl className="traffic-formula__policy">
          {module.policyRefs.map(ref => <div key={ref.field}><dt>{ref.symbol}<small>{ref.field}</small></dt><dd>{ref.meaning}</dd></div>)}
        </dl>}
      </section>
      <section className="traffic-formula__rules">
        <h3>{t('recommend.trafficPanorama.ui.rulesTitle')}</h3>
        <p className="traffic-formula__condition">{module.condition}</p>
        {module.details.map(detail => <section key={detail.title}><h4>{detail.title}</h4><p>{detail.text}</p></section>)}
      </section>
    </div>
  )
}

function LayeredPanorama({ values = TRAFFIC_DEFAULTS, sourceLabel, onBack }: Props) {
  const { t, i18n: i18nInstance } = useTranslation()
  const [detailId, setDetailId] = useState<PanoramaModuleId | null>(null)
  const [flashLayerId, setFlashLayerId] = useState<PanoramaLayer['id'] | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const headingRefs = useRef<Partial<Record<PanoramaLayer['id'], HTMLHeadingElement | null>>>({})
  const flashTimer = useRef<number | null>(null)
  const pageId = useId()
  // 规则数据按当前语言生成：i18n.t 在模块内取词，语言切换后必须重算，否则界面仍停在旧语言。
  const layers = useMemo(() => buildPanoramaLayers(i18nInstance.language), [i18nInstance.language])
  const modules = useMemo(() => buildPanoramaModules(values, i18nInstance.language), [values, i18nInstance.language])
  const lessons = useMemo(() => buildPanoramaLessons(i18nInstance.language), [i18nInstance.language])
  const moduleMap = useMemo(() => new Map(modules.map(module => [module.id, module])), [modules])
  const detailModule = detailId ? moduleMap.get(detailId) : undefined
  const detailLayer = detailId ? layers.find(layer => layer.modules.includes(detailId)) : undefined
  const resolvedSource = sourceLabel ?? t('recommend.trafficPanorama.ui.sourceDefault')

  useEffect(() => { rootRef.current?.scrollIntoView?.({ block: 'start' }) }, [])
  useEffect(() => () => { if (flashTimer.current !== null) window.clearTimeout(flashTimer.current) }, [])

  const handleCloseDetails = () => setDetailId(null)
  // 只靠 scrollIntoView + 程序化 focus 在目标已在视口内时没有任何反馈：位移极小，且鼠标点击后的程序化聚焦不触发 :focus-visible。
  // 因此跳转后给目标层标题一个限时高亮，确保「点了有反应」。
  const handleJump = (id: PanoramaLayer['id']) => {
    const heading = headingRefs.current[id]
    if (!heading) return
    heading.scrollIntoView?.({ block: 'start' })
    heading.focus({ preventScroll: true })
    setFlashLayerId(id)
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlashLayerId(null), 1200)
  }

  return (
    <div className="content-area traffic-panorama" ref={rootRef}>
      <header className="traffic-panorama__header">
        <div className="traffic-panorama__accent" />
        <div className="traffic-panorama__heading-row">
          <Button type="primary" icon={<ArrowLeftOutlined />} onClick={onBack}>{t('recommend.trafficPanorama.ui.back')}</Button>
          <div className="traffic-panorama__heading"><span>{t('recommend.trafficPanorama.ui.breadcrumb')}</span><h1>{t('recommend.trafficPanorama.ui.title')}</h1></div>
          <div className="traffic-panorama__source"><ReadOutlined />{resolvedSource}<small>{t('recommend.trafficPanorama.ui.readOnlyScope')}</small></div>
        </div>
      </header>

      <div className="traffic-panorama__shell">
        <div className="traffic-panorama__intro">
          <div><span className="traffic-panorama__eyebrow">ALGORITHM ARCHITECTURE</span><h2>{t('recommend.trafficPanorama.ui.introTitle', { count: layers.length })}</h2><p>{t('recommend.trafficPanorama.ui.introBody')}</p></div>
          <span className="traffic-panorama__scope">{t('recommend.trafficPanorama.ui.scope', { layers: layers.length, modules: modules.length })}</span>
        </div>

        <div className="traffic-panorama__toolbar">
          <nav className="traffic-panorama__navigation" aria-label={t('recommend.trafficPanorama.ui.navAria')}>
            {layers.map(layer => <button type="button" key={layer.id} onClick={() => handleJump(layer.id)}><b>{layer.number}</b>{layer.title}</button>)}
          </nav>
          <span className="traffic-panorama__detail-hint"><FileTextOutlined aria-hidden />{t('recommend.trafficPanorama.ui.detailHint')}</span>
        </div>

        <div className="traffic-panorama__notice" role="note"><InfoCircleOutlined />
          <span>{t('recommend.trafficPanorama.ui.noticeLead')}<strong>{t('recommend.trafficPanorama.ui.noticeColdStart', { tags: layerNumber('tags'), matching: layerNumber('matching'), ranking: layerNumber('ranking') })}</strong>{t('recommend.trafficPanorama.ui.noticeTail')}</span>
        </div>

        <div className="traffic-panorama__notice" role="note" aria-label="商圈与配送范围过滤约束链">
          <InfoCircleOutlined /><span><strong>可展示候选池</strong>＝商家商圈归属 ∩ 用户所在位置所属商圈 ∩ 配送范围覆盖用户位置。先按用户所属商圈召回投流商家，再按直线距离是否落在商家配送范围内过滤；两道都通过才进入标签匹配、排序与频控。</span>
        </div>

        <div className="traffic-panorama__notice" role="note" aria-label={t('recommend.trafficCfg.truncation.modeAria')}>
          <InfoCircleOutlined /><span>{values.matchingIncludeSubthresholdTags === true ? t('recommend.trafficCfg.truncation.summaryOn') : t('recommend.trafficCfg.truncation.summaryOff')} {t('recommend.trafficCfg.truncation.scopeHint')}</span>
        </div>
        <div className="traffic-panorama__layers" aria-label={t('recommend.trafficPanorama.ui.layersAria')}>
          {layers.map((layer, index) => {
            const headingId = `${pageId}-${layer.id}`
            return <Fragment key={layer.id}>
              <section className={`traffic-layer traffic-layer--${layer.id}`} aria-labelledby={headingId}>
                <div className="traffic-layer__header">
                  <div className="traffic-layer__index" aria-hidden="true"><small>LAYER</small><b>{layer.number}</b></div>
                  <div className="traffic-layer__heading">
                    <h2 id={headingId} tabIndex={-1} className={flashLayerId === layer.id ? 'traffic-layer__heading-flash' : undefined}
                      ref={element => { headingRefs.current[layer.id] = element }}>{layer.title}<span>{layer.english}</span></h2>
                    <p>{layer.summary}</p>
                  </div>
                  <span className="traffic-layer__count">{t('recommend.trafficPanorama.ui.layerCount', { count: layer.modules.length })}</span>
                </div>
                <div className="traffic-layer__modules">
                  {layer.modules.map(id => {
                    const module = moduleMap.get(id)
                    return module && <RuleCard key={id} module={module} onDetails={() => setDetailId(id)} />
                  })}
                </div>
              </section>
              {/* 輸出契約固定挂在輸出層：不得按数组最后一层推断，否则新增生命周期层后契约会跑到回环上。 */}
              {layer.id === 'output' && <div className="traffic-panorama__result"><b>{t('recommend.trafficPanorama.ui.outputContract')}</b><span>{layer.flow}</span><small>{t('recommend.trafficPanorama.ui.outputContractNote')}</small></div>}
              {index < layers.length - 1 && <div className="traffic-panorama__transfer"><ArrowDownOutlined aria-hidden /><span>{layer.handoff ?? layer.flow}</span></div>}
            </Fragment>
          })}
        </div>
        <div className="traffic-panorama__loop" role="note">
          <div className="traffic-panorama__loop-head"><SyncOutlined aria-hidden /><b>{t('recommend.trafficPanorama.ui.loopTitle')}</b><span>{t('recommend.trafficPanorama.ui.loopFlow', { layer: layerNumber('admission') })}</span></div>
          <p>{t('recommend.trafficPanorama.ui.loopBody')}</p>
          <Button size="small" onClick={() => handleJump('admission')}>{t('recommend.trafficPanorama.ui.loopButton')}</Button>
        </div>
        <div className="traffic-panorama__time-branch" role="note">
          <div className="traffic-panorama__loop-head"><ClockCircleOutlined aria-hidden /><b>{t('recommend.trafficPanorama.ui.timeTitle')}</b><span>{t('recommend.trafficPanorama.ui.timeFlow')}</span></div>
          <p>{values.matchingIncludeSubthresholdTags === true
            ? `${t('recommend.trafficCfg.truncation.sourceBody')} ${t('recommend.trafficCfg.truncation.onBody')}`
            : t('recommend.trafficPanorama.ui.timeBody')}</p>
          {/* 文案是「查看」，且目标层就在本块正上方：直接开详情弹窗，不依赖滚动位移才能感知。 */}
          <Button size="small" aria-haspopup="dialog" onClick={() => setDetailId('lifecycleDecay')}>{t('recommend.trafficPanorama.ui.timeButton')}</Button>
        </div>
        <footer className="traffic-panorama__foot">{t('recommend.trafficPanorama.ui.foot')}</footer>
      </div>
      <Modal className="traffic-formula-modal" open={Boolean(detailModule && detailLayer)} width={940}
        title={detailModule && detailLayer ? t('recommend.trafficPanorama.ui.modalTitle', { number: detailLayer.number, layer: detailLayer.title, module: detailModule.title }) : t('recommend.trafficPanorama.ui.modalFallbackTitle')}
        onCancel={handleCloseDetails} destroyOnClose
        footer={<Button type="primary" onClick={handleCloseDetails}>{t('recommend.trafficPanorama.ui.modalClose')}</Button>}>
        {detailModule && <FormulaDetails key={detailModule.id} module={detailModule} lessons={lessons[detailModule.id]} values={values} sourceLabel={resolvedSource} />}
      </Modal>
    </div>
  )
}

export default function TrafficPanorama(props: Props) {
  // 只读表单继承的禁用态不应阻止架构浏览；此处没有可编辑的配置控件。
  return <ConfigProvider componentDisabled={false}><LayeredPanorama {...props} /></ConfigProvider>
}
