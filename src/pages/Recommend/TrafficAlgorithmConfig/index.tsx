import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Button, Form, Tag, type FormInstance } from 'antd'
import { useTranslation } from 'react-i18next'
import i18n from '@/i18n'
import { AimOutlined, ApartmentOutlined, EnvironmentOutlined, ExperimentOutlined, FieldTimeOutlined, ShopOutlined, SortDescendingOutlined } from '@ant-design/icons'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import { AvailabilitySection, RecallSection, MatchingSection, FrequencySection, RankingSection, ExplorationSection } from './sections'
import { getTrafficGroup, TRAFFIC_FIELDS, TRAFFIC_GROUPS, trafficGroupKey, trafficOptionKey, type TrafficAlgorithmValues, type TrafficFormIssue, type TrafficGroup } from './config'
import './index.css'

interface Props {
  form: FormInstance
  readOnly?: boolean
  errors: TrafficFormIssue[]
  onPanorama?: (values: Partial<TrafficAlgorithmValues>) => void
  /** 业务线：决定可引用的标签计分策略频道与概览 Tag；缺省按外卖到家处理。 */
  businessTab?: 'delivery' | 'groupBuy'
  /**
   * 推广对象：仅 businessTab=groupBuy 时参与概览 Tag 与资格界面分派，旧链接不传默认门店。
   * 商品模式展示商品状态硬准入并强制售罄/下架过滤；标签计分口径待确认后单独接入。
   */
  target?: 'store' | 'product'
}

// 返回推荐已上移瀑布流，历史参数仅留在表单数据中兼容，绝不挂载其编辑控件。
const VISIBLE_GROUPS = TRAFFIC_GROUPS.filter(group => group.key !== 'similarRec')
const GROUP_ICONS: Partial<Record<TrafficGroup, ReactNode>> = {
  availability: <ShopOutlined />, recall: <EnvironmentOutlined />, matching: <AimOutlined />, ranking: <SortDescendingOutlined />, exploration: <ExperimentOutlined />, frequency: <FieldTimeOutlined />,
}
const amount = (value: number | null | undefined) => value == null ? i18n.t('recommend.trafficCfg.pending', { defaultValue: '待配置' }) : String(value)
/** 本轮改名的组标题旧译文会覆盖新文案：translateTitle=false 时直接用源标题，第二阶段 i18n 同步后恢复 t()。 */
const groupTitleOf = (group: { key: TrafficGroup; title: string; translateTitle?: boolean }, t: (key: string, opts: { defaultValue: string }) => string) =>
  group.translateTitle === false ? group.title : t(trafficGroupKey(group.key), { defaultValue: group.title })
/** 旧记录可能仍存有已废弃的自定义周期值，展示口径统一为全部历史。 */
const hasLegacyCustomStats = (values: Partial<TrafficAlgorithmValues>) =>
  values.merchantKeywordStatsMode === 'custom' || values.userKeywordStatsMode === 'custom'

/** 仅负责配置展示，不模拟推荐结果，也不将目标规则标记为已上线。 */
export default function TrafficAlgorithmConfig({ form, readOnly = false, errors, onPanorama, businessTab, target }: Props) {
  const { t } = useTranslation()
  const values: Partial<TrafficAlgorithmValues> = Form.useWatch([], { form, preserve: true }) ?? form.getFieldsValue(true)
  const [expanded, setExpanded] = useState<Record<TrafficGroup, boolean>>({
    availability: true, recall: true, matching: true, ranking: true, exploration: true, similarRec: true, frequency: false,
  })

  const handleLocateField = (name: string) => {
    const group = getTrafficGroup(name)
    if (group) setExpanded(prev => ({ ...prev, [group]: true }))
    requestAnimationFrame(() => {
      form.scrollToField(name, { behavior: 'smooth', block: 'center' })
      form.getFieldInstance(name)?.focus?.()
    })
  }

  useEffect(() => {
    if (errors.length === 0) return
    setExpanded(prev => {
      const next = { ...prev }
      errors.forEach(error => {
        const group = getTrafficGroup(error.name)
        if (group) next[group] = true
      })
      return next
    })
    const frame = requestAnimationFrame(() => {
      form.scrollToField(errors[0].name, { behavior: 'smooth', block: 'center' })
      form.getFieldInstance(errors[0].name)?.focus?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [errors, form])

  const handleNavigate = (group: TrafficGroup) => {
    setExpanded(prev => ({ ...prev, [group]: true }))
    requestAnimationFrame(() => {
      const heading = document.getElementById(`traffic-heading-${group}`)
      heading?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
      heading?.focus({ preventScroll: true })
    })
  }

  const sectionProps = { values, readOnly, form, businessTab, target }
  const isProduct = businessTab === 'groupBuy' && target === 'product'
  /**
   * 概览 Tag 按业务线 + 推广对象动态展示。外卖旧行为保持「外卖到家」，团购到店拆为
   * 「团购到店·門店投流 / 团购到店·商品投流」，与销售定价页子页签同层同维度。
   */
  const overviewTag = businessTab === 'groupBuy'
    ? t(target === 'product' ? 'recommend.trafficCfg.groupBuyProductTag' : 'recommend.trafficCfg.groupBuyStoreTag',
      { defaultValue: target === 'product' ? '團購到店·商品投流' : '團購到店·門店投流' })
    : t('recommend.trafficCfg.delivery', { defaultValue: '外卖到家' })
  const sections: Partial<Record<TrafficGroup, ReactNode>> = {
    availability: <AvailabilitySection {...sectionProps} />,
    recall: <RecallSection {...sectionProps} />,
    matching: <MatchingSection {...sectionProps} />,
    ranking: <RankingSection {...sectionProps} />,
    exploration: <ExplorationSection {...sectionProps} />,
    frequency: <FrequencySection {...sectionProps} />,
  }

  return (
    <div className="traffic-config">
      <div className="traffic-config__overview" aria-label="投流配置概览">
        <div className="traffic-config__overview-title">
          <strong>{t('recommend.trafficCfg.overview', { defaultValue: '投流配置概览' })}</strong><Tag color={businessTab === 'groupBuy' ? 'volcano' : 'orange'}>{overviewTag}</Tag><span>当前为管理端配置，推荐执行待接入</span>
        </div>
        <dl className="traffic-config__summary">
          <div><dt>{t('recommend.trafficCfg.dt.17', { defaultValue: '标签统计' })}</dt><dd>{isProduct ? '商品与用户' : '商家与用户'}均为：全部历史（固定口径）{hasLegacyCustomStats(values) && <span className="traffic-config__secondary">· 旧自定义周期已失效</span>}</dd></div>
          <div><dt>{t('recommend.trafficCfg.dt.18', { defaultValue: '兴趣门槛' })}</dt><dd>用户 ≥ {amount(values.userPreferenceMinScore)} 分 / {isProduct ? '商品' : '商家'} ≥ {amount(values.merchantPreferenceMinScore)} 分；{values.coverageFilterEnabled ? `最低覆盖 ${amount(values.matchThreshold)}%` : '覆盖过滤关闭（仍须共同标签）'}</dd></div>
          <div><dt>{t('recommend.trafficCfg.dt.19', { defaultValue: '单用户频控' })}</dt><dd>{isProduct ? '同商品' : '同店'} {amount(values.merchantFreqHours)} 小时 / {amount(values.merchantFreqTimes)} 次</dd></div>
          <div><dt>排序规则</dt><dd>匹配：{t(trafficOptionKey('rankPreset', values.rankPreset ?? 'matchFirst'), { defaultValue: TRAFFIC_FIELDS.rankPreset.options?.find(o => o.value === (values.rankPreset ?? 'matchFirst'))?.label })} · 用户冷启动 {(values.newUserDimensions ?? []).length} 维综合</dd></div>
          <div><dt>探索与填充</dt><dd>{values.matchingUserSimilarEnabled ? (values.matchingUserSimilarMode === 'ratio' ? `协同预留 ${amount(values.matchingUserSimilarRatio)}% 坑位` : values.matchingUserSimilarMode === 'fixed' ? `协同固定 ${amount(values.matchingUserSimilarSlots)} 坑` : '不足时协同补充投流商家') : '普通协同补充关闭'} · {isProduct ? '商品冷启动' : '商家冷启动'} {values.merchantColdStartEnabled ? `${values.merchantColdStartReserveMode === 'fixed' ? `固定 ${amount(values.merchantColdStartSlots)} 坑` : `预留 ${amount(values.merchantColdStartRatio)}%`} · ${(values.merchantColdStartDimensions ?? []).length} 维` : '关闭'} · 准空 {values.quasiEmptyEnabled ? (values.quasiEmptyReserveMode === 'fixed' ? `固定 ${amount(values.quasiEmptySlots)} 坑` : `预留 ${amount(values.quasiEmptyRatio)}%`) : '关闭'} · 共享上限 {amount(values.explorationCapPercent)}%</dd></div>
          <div><dt>{t('recommend.trafficCfg.field.matchingIncludeSubthresholdTags', { defaultValue: '标签截断豁免' })}</dt><dd>{values.matchingIncludeSubthresholdTags === true
            ? t('recommend.trafficCfg.truncation.summaryOn', { defaultValue: '直接匹配：全部有效正分标签参与相似度' })
            : t('recommend.trafficCfg.truncation.summaryOff', { defaultValue: '直接匹配：仅达标标签参与相似度' })}</dd></div>
        </dl>
        <nav className="traffic-config__navigation" aria-label="投流配置分组导航">
          {VISIBLE_GROUPS.map(group => <Button key={group.key} size="small" disabled={false} onClick={() => handleNavigate(group.key)}>{groupTitleOf(group, t)}</Button>)}
          <Button size="small" icon={<ApartmentOutlined />} disabled={!onPanorama} onClick={() => onPanorama?.(values)}>算法全景</Button>
        </nav>
      </div>

      {errors.length > 0 && (
        <Alert type="error" showIcon className="traffic-config__errors"
          message={`有 ${errors.length} 项配置需要修正，点击可定位`}
          description={<ul>{errors.map(error => <li key={error.name}><Button type="link" danger onClick={() => handleLocateField(error.name)}>{error.message}</Button></li>)}</ul>}
        />
      )}

      {VISIBLE_GROUPS.map(group => {
        const errorCount = errors.filter(error => getTrafficGroup(error.name) === group.key).length
        return (
          <AlgorithmSection key={group.key} title={groupTitleOf(group, t)} icon={GROUP_ICONS[group.key]}
            tone={group.key === 'availability' ? 'info' : 'strategy'}
            readOnly={readOnly} expanded={expanded[group.key]}
            headingId={`traffic-heading-${group.key}`} bodyId={`traffic-body-${group.key}`}
            onExpandedChange={open => setExpanded(prev => ({ ...prev, [group.key]: open }))}
            extra={<>
              {errorCount > 0 && <span className="traffic-config__error-count">{errorCount} 项待修正</span>}
            </>}>
            {sections[group.key]}
          </AlgorithmSection>
        )
      })}
    </div>
  )
}
