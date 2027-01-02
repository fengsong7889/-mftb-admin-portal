import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Button, Checkbox, Form, Input, InputNumber, Select, Switch, message, type FormInstance } from 'antd'
import { CheckCircleOutlined, EnvironmentOutlined, FireOutlined, LockOutlined, StarOutlined, WalletOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import MerchantStatusFields from '../AlgorithmForm/MerchantStatusFields'
import HelpPopover, { type HelpSection } from '@/components/HelpPopover'
import { FormulaTopicContent, SimilarityFormulaContent } from '../AlgorithmForm/FormulaExamples'
import { PanelSlotContext } from '../AlgorithmForm/panelSlot'
import { CoverageTrial, SimilarityTrial, RankTrial, ClickRecTrial, QuasiEmptyTrial, ExplorationQuotaTrial, ThresholdTrial, RecallPoolTrial, TruncationTrial } from './trialCalc'
import { TagDecayReference } from '../TagDecaySettings'
import { getTrafficFieldError, isTrafficFieldActive, MEAL_PERIOD_LAYER_OPTIONS, RANK_CUSTOM_DEFAULT_FACTORS, RANK_TIE_BREAK_OPTIONS, RANK_TIE_TO_FACTOR, deadTieBreaks, rankField, TRAFFIC_FIELDS, trafficFieldKey, trafficOptionKey, trafficUnitKey, V1_DIMENSIONS, type RankPrefix, type TrafficAlgorithmValues, type TrafficFieldName } from './config'
import { DocFormulaBlock } from './TrafficMath'

export interface TrafficSectionProps {
  values: Partial<TrafficAlgorithmValues>
  readOnly: boolean
  /** 共用排序规则的预设切换需回写权重，故透传 form；只读详情态不写。 */
  form?: FormInstance
  /** 业务线：决定可引用的标签计分策略频道；缺省按外卖到家处理（不依赖路由，便于独立渲染）。 */
  businessTab?: 'delivery' | 'groupBuy'
  /** 推广对象：仅团购分支用于区分门店/商品资格界面；缺省按门店，保持旧链接兼容。 */
  target?: 'store' | 'product'
}

/** 字段保持挂载，功能关闭只隐藏并停止该字段校验，不丢失历史值。
 * compact 模式用逐项 horizontal 布局把「标签+控件」收进行内，多个参数共用一行，避免每项独占一大行。
 * disabledWhen 供「预设锁权重」这类联动禁用；onChangeExtra 在表单值更新后回调（rc-field-form 保留原 trigger）。 */
function Fields({ names, values, readOnly, compact = false, disabledWhen, onChangeExtra, optionsFor, labelsFor }: TrafficSectionProps & {
  names: TrafficFieldName[]
  compact?: boolean
  disabledWhen?: (name: TrafficFieldName) => boolean
  onChangeExtra?: (name: TrafficFieldName, value: unknown) => void
  optionsFor?: (name: TrafficFieldName) => { label: string; value: string }[] | undefined
  labelsFor?: (name: TrafficFieldName) => string | undefined
}) {
  const { t } = useTranslation()
  return (
    <div className={compact ? 'traffic-fields-inline' : 'algorithm-fields'}>
      {names.map(name => {
        const field = TRAFFIC_FIELDS[name]
        const active = isTrafficFieldActive(name, values)
        const disabled = readOnly || field.disabled || disabledWhen?.(name) || undefined
        const extra = onChangeExtra ? { onChange: (value: unknown) => onChangeExtra(name, value) } : {}
        // 选项文案统一走语言包（2026-11-23 已补齐 opt.* 双语译文并摘除 translateOptions 绕过）。
        const opts = (optionsFor?.(name) ?? field.options)?.map(o => ({ value: o.value, label: t(trafficOptionKey(name, o.value), { defaultValue: o.label }) }))
        return (
          <Form.Item
            key={name}
            name={name}
            layout={compact ? 'horizontal' : undefined}
            label={field.kind === 'hidden' ? undefined : labelsFor?.(name) ?? t(trafficFieldKey(name), { defaultValue: field.label })}
            hidden={!active || field.kind === 'hidden'}
            valuePropName={field.kind === 'boolean' ? 'checked' : 'value'}
            dependencies={field.dependencies}
            required={active && ['number', 'select', 'multiple'].includes(field.kind) && !['merchantTagIdleClearDays', 'userTagIdleClearDays'].includes(name)}
            rules={[({ getFieldsValue }) => ({
              validator: (_, value: unknown) => {
                const error = getTrafficFieldError(name, value, getFieldsValue(true))
                return error ? Promise.reject(new Error(error)) : Promise.resolve()
              },
            })]}
          >
            {field.kind === 'number' ? (
              <InputNumber min={field.min} max={field.max} precision={field.precision}
                step={field.precision === 1 ? 0.5 : 1} suffix={<span className="traffic-config__unit">{field.unit ? t(trafficUnitKey(field.unit), { defaultValue: field.unit }) : null}</span>} disabled={disabled} {...extra} />
            ) : field.kind === 'boolean' ? (
              <Switch checkedChildren={t('recommend.trafficCfg.on', { defaultValue: '开启' })} unCheckedChildren={t('recommend.trafficCfg.off', { defaultValue: '关闭' })} disabled={disabled} {...extra} />
            ) : field.kind === 'select' ? (
              <Select options={opts} disabled={disabled} {...extra} />
            ) : field.kind === 'multiple' ? (
              <Checkbox.Group options={opts} disabled={disabled} {...extra} />
            ) : <Input />}
          </Form.Item>
        )
      })}
    </div>
  )
}

/** 统一配置面板：所有模块内分组共用同一描边、圆角、内距与 12 列跨度，避免临时分栏造成视觉碎片。
 * 导出供全域相似策略（SimilarRecommendationConfig）复用，保证两页面板外观同源不漂移。 */
export function ConfigPanel({ caption, help, children, span = 12 }: {
  caption: ReactNode
  help?: ReactNode
  children: ReactNode
  span?: 4 | 6 | 8 | 12
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <div className={`traffic-config__panel traffic-config__panel--${span}`}>
      <span className="traffic-field-group__caption">{caption}{help}<span className="traffic-config__panel-slot" ref={setSlot} /></span>
      <PanelSlotContext.Provider value={slot}>{children}</PanelSlotContext.Provider>
    </div>
  )
}

/** 团购到店投流召回区域多选（批次 6）：澳门/氹仔两项默认都勾选，不再提供“全选”按钮。
 * 方案 §3.6：API 始终提交显式数组，两项都选等于全选而非空数组/星号；珠海不在候选。
 * 作为 antd Form.Item 的直接子组件，由 Form 注入 value/onChange；空数组交给外层 rules 拦截。 */
const GROUPBUY_REGION_OPTIONS = [
  { label: 'recommend.trafficCfg.opt.regionMacau', fallback: '澳門區域', value: 'macau' },
  { label: 'recommend.trafficCfg.opt.regionTaipa', fallback: '氹仔區域', value: 'taipa' },
] as const
function GroupBuyRegionField({ value = [], onChange, disabled }: { value?: string[]; onChange?: (value: string[]) => void; disabled?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="traffic-region-select">
      <Checkbox.Group
        value={value}
        disabled={disabled}
        onChange={next => onChange?.(next as string[])}
        options={GROUPBUY_REGION_OPTIONS.map(o => ({ label: t(o.label, { defaultValue: o.fallback }), value: o.value }))}
      />
    </div>
  )
}

/** 商品投流资格硬规则：只读展示，状态校验先于标签匹配/评分，不允许运营用标签分覆盖。 */
const PRODUCT_ELIGIBILITY_RULES = [
  { key: 'delisted', label: '商品已下架', effect: '不进入候选、不展示、不可购买或投放' },
  { key: 'soldOut', label: '商品已售罄', effect: '不进入候选、不展示、不可购买或投放' },
  { key: 'saleWindow', label: '不在销售时间窗', effect: '不进入候选、不展示、不可购买或投放' },
] as const

/** 门店投流排除状态：与商品同款卡片，两侧样式一致（团购不区分外卖餐段，仅营业中可投放）。 */
const STORE_ELIGIBILITY_RULES = [
  { key: 'resting', label: '休息 / 打烊', effect: '不展示、不可投放' },
  { key: 'delisted', label: '門店已下架', effect: '不展示、不可投放' },
  { key: 'contract', label: '合同無效或未生效', effect: '不展示、不可投放' },
] as const

/** 资格排除态卡片：商品与门店共用同一实现，保证两侧视觉与结构完全一致。 */
function EligibilityRuleCards({ rules }: { rules: readonly { key: string; label: string; effect: string }[] }) {
  return (
    <div className="traffic-config__grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
      {rules.map(rule => (
        <div key={rule.key} className="traffic-config__hint" style={{ margin: 0, padding: '8px 10px', border: '1px solid var(--border-2)', borderRadius: 8 }}>
          <strong>{rule.label}</strong><br />{rule.effect}
        </div>
      ))}
    </div>
  )
}

export function AvailabilitySection(props: TrafficSectionProps) {
  const { t } = useTranslation()
  const isGroupBuy = props.businessTab === 'groupBuy'
  const isProduct = isGroupBuy && props.target === 'product'
  return (
    <>
      <p className="traffic-config__hint">
        {isProduct
          ? '僅「正常銷售」的商品可進入候選；下列狀態不展示、不可投放。'
          : isGroupBuy
            ? '僅「營業中」的門店可投放；下列狀態不展示、不可投放。'
            : '配送、接单与商品可购买由推荐执行服务校验。'}
      </p>
      <div className="traffic-config__grid">
        <ConfigPanel span={8} caption={isProduct ? '商品与适用门店资格' : t('recommend.merchantQualificationTitle', { defaultValue: '商家资格与展示状态' })}>
          {isProduct ? (
            <>
              {/* 与门店“營業中”同款锁定开关：商品“正常銷售”状态只展示、固定开启不可操作（平台统一裁决）；
                  下方三张卡列出会被排除的三种异常状态。 */}
              <div className="merchant-status" data-testid="algorithm-product-status">
                <Form.Item layout="horizontal" colon={false} label={t('recommend.trafficCfg.productNormalSale', { defaultValue: '正常銷售' })}>
                  <Switch aria-label={t('recommend.trafficCfg.productNormalSale', { defaultValue: '正常銷售' })} checked disabled checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} />
                </Form.Item>
                <p className="traffic-config__hint">{t('recommend.trafficCfg.productNormalSaleLocked', { defaultValue: '此開關由平台統一裁決，固定開啟不可操作。' })}</p>
              </div>
              <EligibilityRuleCards rules={PRODUCT_ELIGIBILITY_RULES} />
              <p className="traffic-config__hint">状态硬校验先于标签匹配/评分；标签分只决定进入候选后的排序与准入门槛，不能覆盖商品状态。</p>
              <p className="traffic-config__hint">至少一家适用门店通过资格，商品才进入候选；APP 购买时当前门店必须绑定该商品且通过资格。</p>
              {/* 门店状态字段保留挂载：商品候选仍受适用门店资格约束，但界面不伪装单店校验结果。 */}
              <div hidden><Fields compact {...props} names={['statusOpen', 'statusRest', 'statusOverwhelmed', 'statusClosed', 'statusClosedReservation']} /></div>
            </>
          ) : isGroupBuy ? (
            <>
              {/* 门店投流与商品同款：锁定“營業中”开关只展示不可操作，下方三张卡列出会被排除的状态；
                  四个开关字段仍隐藏挂载不卸载（回到外卖入口不丢历史），serialize 里强制 false。 */}
              <div className="merchant-status" data-testid="algorithm-merchant-status">
                <Form.Item layout="horizontal" colon={false} label={t('recommend.statusOpen', { defaultValue: '營業中' })}>
                  <Switch aria-label={t('recommend.statusOpen', { defaultValue: '營業中' })} checked disabled checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} />
                </Form.Item>
                <p className="traffic-config__hint">{t('recommend.trafficCfg.groupBuyOpenLocked', { defaultValue: '此開關由平台統一裁決，固定開啟不可操作。' })}</p>
              </div>
              <EligibilityRuleCards rules={STORE_ELIGIBILITY_RULES} />
              <div hidden><Fields compact {...props} names={['statusOpen', 'statusRest', 'statusOverwhelmed', 'statusClosed', 'statusClosedReservation']} /></div>
            </>
          ) : (
            <MerchantStatusFields readOnly={props.readOnly} rulesForField={name => [{ validator: (_, value: unknown) => {
              const error = getTrafficFieldError(name, value, props.values)
              return error ? Promise.reject(new Error(error)) : Promise.resolve()
            } }]} />
          )}
        </ConfigPanel>
        <ConfigPanel span={4} caption="投放资格与商品检查">
          {isProduct ? (
            <>
              {/* 商品状态是硬准入：开关保留挂载但强制开启，运营不能关闭；检查周期仍可配置。 */}
              <div hidden><Fields compact {...props} names={['soldOutFilterEnabled']} /></div>
              <p className="traffic-config__hint"><strong>售罄与下架过滤：强制开启</strong>（商品状态硬准入，不允许关闭）</p>
              <Fields compact {...props} names={['productCheckInterval']} />
              <Fields compact {...props} names={['consistencyCheckInterval']} />
              <p className="traffic-config__hint">商品检查周期用于及时剔除状态变化商品；购买与投放时服务端仍会实时重验。</p>
            </>
          ) : (
            <>
              {/* 售罄开关与商品检查周期同行；数据一致性周期独立一排（面板 flex 列自动分排）。 */}
              <Fields compact {...props} names={['soldOutFilterEnabled', 'productCheckInterval']} />
              <Fields compact {...props} names={['consistencyCheckInterval']} />
              <p className="traffic-config__hint">仅已购且流量包有余量的商家可投放；评分仅用于冷启动软优选。</p>
              <p className="traffic-config__hint">商品检查周期仅校验已匹配推荐商品的可购买状态，非实时库存。</p>
              {!props.values.soldOutFilterEnabled && <p className="traffic-config__hint">售罄过滤已关闭，商品检查周期暂不生效。</p>}
            </>
          )}
        </ConfigPanel>
      </div>
    </>
  )
}

/** 统计范围已固定为全部历史，不再提供选择器，仅以只读口径卡展示。 */
function FixedStatsCard({ staleCustom, isProduct = false }: { staleCustom: boolean; isProduct?: boolean }) {
  const { t } = useTranslation()
  const items = [
    { key: 'merchant', label: isProduct ? '商品标签统计范围' : '商家标签统计范围' },
    { key: 'user', label: '用户标签统计范围' },
  ]
  return (
    <div className="traffic-config__fixed-stats" role="note" aria-label="标签统计范围固定口径">
      <div className="traffic-config__fixed-stats-items">
        {items.map(item => (
          <div key={item.key} className="traffic-config__fixed-stats-item">
            <span>{t(trafficFieldKey(item.key === 'merchant' ? 'merchantKeywordStatsMode' : 'userKeywordStatsMode'), { defaultValue: item.label })}</span>
            <strong>{t('recommend.trafficCfg.allHistory', { defaultValue: '全部历史' })} <LockOutlined aria-hidden /> {t('recommend.trafficCfg.fixed', { defaultValue: '固定口径' })}</strong>
          </div>
        ))}
      </div>
      {staleCustom && (
        <p className="traffic-config__warning">历史记录中保存的自定义周期已不再生效，保存后统一按全部历史口径执行。</p>
      )}
    </div>
  )
}

/** 独立注册实例级开关；仅改变直接匹配的排序输入，不改准入字段或全局画像。 */
function TagTruncationExemption({ readOnly, values }: TrafficSectionProps) {
  const { t } = useTranslation()
  const switchId = useId()

  return (
    <ConfigPanel
      span={6}
      caption={t('recommend.trafficCfg.truncation.caption', { defaultValue: '直接匹配标签范围' })}
      help={<HelpPopover
        title={t(trafficFieldKey('matchingIncludeSubthresholdTags'), { defaultValue: '标签截断豁免' })}
        ariaLabel={t('recommend.trafficCfg.truncation.helpAria', { defaultValue: '标签截断豁免说明' })}
        width={560}
        maxHeight={420}
        content={[
          { label: t('recommend.trafficCfg.truncation.offTitle', { defaultValue: '关闭（默认）' }), body: t('recommend.trafficCfg.truncation.offBody', { defaultValue: '仅达标标签参与直接匹配，未达门槛或缺失记 0。' }), tone: 'neutral' },
          { label: t('recommend.trafficCfg.on', { defaultValue: '开启' }), body: t('recommend.trafficCfg.truncation.onBody', { defaultValue: '全部有效正分标签参与直接匹配相似度；覆盖率、冷启动与热度不变。' }), tone: 'info' },
          { label: t('recommend.trafficCfg.truncation.boundaryTitle', { defaultValue: '作用边界' }), body: t('recommend.trafficCfg.truncation.boundaryBody', { defaultValue: '仅影响本算法直接匹配，不恢复历史累计分；真实执行端仍需接入。' }), tone: 'warn' },
        ]}
      />}
    >
      <div className="traffic-fields-inline">
        <Form.Item name="matchingIncludeSubthresholdTags" valuePropName="checked"
          label={t(trafficFieldKey('matchingIncludeSubthresholdTags'), { defaultValue: '标签截断豁免' })}
          htmlFor={switchId} layout="horizontal"
          rules={[{ validator: (_, value: unknown) => {
            const error = getTrafficFieldError('matchingIncludeSubthresholdTags', value, values)
            return error ? Promise.reject(new Error(error)) : Promise.resolve()
          } }]}>
          <Switch
            id={switchId}
            aria-label={t(trafficFieldKey('matchingIncludeSubthresholdTags'), { defaultValue: '标签截断豁免' })}
            disabled={readOnly || undefined}
            checkedChildren={t('recommend.trafficCfg.on', { defaultValue: '開啟' })}
            unCheckedChildren={t('recommend.trafficCfg.off', { defaultValue: '關閉' })}
          />
        </Form.Item>
      </div>
      {/* 公式与试算双入口：试算直接对比关闭/开启的向量，列出「开启多纳入」与「关闭舍弃」的标签。 */}
      <TruncationTrial values={values} />
    </ConfigPanel>
  )
}

/** 商品模式只引用独立商品标签策略，明确禁止回退门店聚合分。 */
function ProductTagPolicyReference() {
  const { t } = useTranslation()
  return <div className="traffic-config__formula-row" role="note" aria-label={t('recommend.productTagPolicy.referenceAria', { defaultValue: '商品标签计分策略引用' })}>
    <span>{t('recommend.productTagPolicy.referenceTitle', { defaultValue: '商品标签计分策略引用' })}</span>
    <span className="traffic-config__formula-hint">商品模式只读取商品自身标签分，不回退门店聚合分；策略独立维护。</span>
    <HelpPopover title={t('recommend.productTagPolicy.referenceHelpTitle', { defaultValue: '商品标签计分策略引用口径' })} ariaLabel={t('recommend.productTagPolicy.referenceHelpAria', { defaultValue: '商品标签计分策略引用说明' })} width={520} maxHeight={360} content={[
      { label: t('recommend.productTagPolicy.referenceIndependent', { defaultValue: '实体独立' }), body: t('recommend.productTagPolicy.referenceIndependentBody', { defaultValue: '门店投流继续使用门店聚合标签分；商品投流只使用商品自身标签分。' }), tone: 'info' },
      { label: t('recommend.productTagPolicy.referenceWindow', { defaultValue: '計分窗口' }), body: t('recommend.productTagPolicy.referenceWindowBody', { defaultValue: '商品策略開啟計分窗口後，有效分只算近 W 天已完成訂單加分之和（按單標籤上限截斷），線性衰減與無新增清理被旁路；留空＝現行口徑。' }), tone: 'info' },
      { label: t('recommend.productTagPolicy.referenceBoundary', { defaultValue: '接入边界' }), body: t('recommend.productTagPolicy.referenceBoundaryBody', { defaultValue: '当前先统一策略来源；订单累计与推荐执行在后续批次接入。' }), tone: 'warn' },
    ]} />
    <Button type="link" size="small" href="#/promotion-algorithm?settings=tag-decay&scope=3&object=product">{t('recommend.productTagPolicy.referenceLink', { defaultValue: '查看商品标签计分策略' })}</Button>
  </div>
}

export function MatchingSection(props: TrafficSectionProps) {
  const { t } = useTranslation()
  const staleCustom = props.values.merchantKeywordStatsMode === 'custom' || props.values.userKeywordStatsMode === 'custom'
  const isProduct = props.businessTab === 'groupBuy' && props.target === 'product'
  // 业务线决定可引用的标签计分策略频道：外卖到家＝美食外卖＋超市百货；团购到店＝团购到店。
  const decayChannels = props.businessTab === 'groupBuy' ? ([3] as const) : ([1, 2] as const)
  return (
    <div>
      <p className="traffic-config__hint">{isProduct
        ? '商品按自身完成订单件数累计标签分；用户按不同商品类型计分，仅统计已完成订单。商品状态硬校验先于本模块。'
        : '商家按完成订单件数累计；用户按不同商品类型计分，仅统计已完成订单。'}</p>
      <h4 className="traffic-config__subtitle">① 標籤數據口徑</h4>
      <FixedStatsCard staleCustom={staleCustom} isProduct={isProduct} />
      {/* 计分策略引用是匹配计算的数据前置：商品模式引用独立商品策略，门店/外卖引用原业务策略。 */}
      {isProduct ? <ProductTagPolicyReference /> : <TagDecayReference channels={decayChannels} />}

      <h4 className="traffic-config__subtitle">② 准入門檻</h4>
      <div className="traffic-config__grid">
        <ConfigPanel span={6} caption={t('recommend.trafficCfg.cap.c1', { defaultValue: '偏好门槛' })}>
          <Fields compact {...props} names={['userPreferenceMinScore', 'merchantPreferenceMinScore']} labelsFor={name => isProduct && name === 'merchantPreferenceMinScore'
            ? t('recommend.productTagPolicy.productThresholdLabel', { defaultValue: '商品标签识别最低分' }) : undefined} />
          <p className="traffic-config__hint">{isProduct
            ? '商品读取自身标签分，用户仅读取本人偏好分；两者门槛独立，商品不得回退门店分。'
            : '商家聚合全体买家订单，用户仅本人订单，门槛需分别配置。'}</p>
          <ThresholdTrial values={props.values} />
        </ConfigPanel>
        <ConfigPanel span={6} caption={t('recommend.trafficCfg.cap.c19', { defaultValue: '最低覆盖比例（可选）' })}>
          {/* 门槛值保持挂载透传：开关关闭仅隐藏不卸载，历史值不丢、字段注册不缺。 */}
          <Fields compact {...props} names={['coverageFilterEnabled', 'matchThreshold']} />
          <p className="traffic-config__hint">{props.values.coverageFilterEnabled
            ? '开启后，直接匹配须达到该覆盖比例；仅约束直接匹配主路。'
            : '关闭后仍须至少命中一个双方达标标签。'}</p>
          <CoverageTrial values={props.values} sections={[
              { label: '计入条件', body: '用户侧标签得分达用户门槛、商家侧达商家门槛，才计入覆盖（两侧门槛独立配置）。', tone: 'info' },
              { label: '口径含义', body: '分母＝用户全部达标偏好标签数 |B|（不截断）；该比例是数量覆盖，不代表兴趣强弱。\n例：用户鸡翅 100 分、沙拉 12 分（均达门槛），两家各只覆盖一种，覆盖率同为 50%。', tone: 'neutral' },
              { label: '准入与排序', body: '「启用最低覆盖比例」开关控制是否过滤；关闭时仍须至少一个共同达标标签。即使只覆盖较少标签，专营商家仍可能高度相关，不能把 30% 当作统一最优值。匹配分使用完整标签向量计算的相似度。', tone: 'info' },
              { label: '与加权 Jaccard 区别', body: 'coverage＝|A ∩ B| ÷ |B| × 100（召回视角，不罚商家多余标签）；sim_wJ＝Σ min ÷ Σ max（按有效分加权的对称视角，罚双方不重合）。同属集合重叠族但分母不同、语义不同，故 coverage 不作排序分。', tone: 'neutral' },
              { label: '零分母', body: '|B| = 0 时不做除法，coverage 记 0 并转冷启动。', tone: 'warn' },
              { label: '遍历口径', body: '覆盖率与相似度在同一次全量遍历中算出，不提前终止：门槛只做准入过滤，计分遍历全部参与标签，保证不同商家的排序分可比。', tone: 'info' },
              { label: '召回通道', body: '直接标签匹配为主路；覆盖率只约束直接匹配。探索（协同／冷启动预留／准空）已移出投流，见通用能力›推荐能力探索能力。', tone: 'neutral' },
              { label: '文档公式与标准算例', body: <DocFormulaBlock specId="coverage" />, tone: 'neutral' }
          ]} />
        </ConfigPanel>
      </div>

      <h4 className="traffic-config__subtitle">③ 直接匹配規則（主路）</h4>
      <div className="traffic-config__grid">
        <ConfigPanel span={6} caption={t('recommend.trafficCfg.cap.c3', { defaultValue: '相似度算法（算法级）' })}>
          <Fields compact {...props} names={['similarityMetric']} />
          <SimilarityTrial values={props.values} sections={[
            { label: '度量與開關範圍', body: '相似度算法選擇為算法級：直接匹配比較用戶×商家。標籤截斷豁免僅作用於直接匹配。探索（協同）已移出投流，見通用能力›推薦能力探索能力。', tone: 'info' },
            { label: '獨立對照', body: '每條投流算法配置可獨立選擇度量，由不同瀑布流引用；比較時保持其餘篩選、時段與排序條件一致，不把不同場景或不同度量的門檻直接互換。', tone: 'neutral' },
            { label: '准入與排序', body: t('recommend.trafficCfg.truncation.boundaryBody'), tone: 'info' },
            { label: '標籤一致性', body: '正式資料按標準標籤 ID 對齊；空名稱、非有限分值或非正分不參與。同側重複標籤取最高有效分，不重複累計覆蓋數，也不截取前 N 個標籤。', tone: 'neutral' },
          ]} doc={<SimilarityFormulaContent metric={props.values.similarityMetric} includeSubthresholdTags={props.values.matchingIncludeSubthresholdTags} />} />
        </ConfigPanel>
        <TagTruncationExemption {...props} />
      </div>

      {/* 曝光策略/标签上限为只读历史或退役口径：保持挂载透传但移出可见分组，历史值不丢。 */}
      <div hidden>
        <Fields compact {...props} names={['merchantExposureStrategy', 'maxUserTags', 'explorationSlots', 'merchantRetainedTagCount', 'userRetainedTagCount', 'qualityFilterEnabled']} />
      </div>
      {/* 新标签加速一期退役：保持挂载透传存量，历史值不丢。 */}
      <div hidden>
        <Fields {...props} names={['newTagBoostMultiplier', 'maxBoostTagCount']} />
      </div>
    </div>
  )
}

export function FrequencySection(props: TrafficSectionProps) {
  const { t } = useTranslation()
  const isProduct = props.businessTab === 'groupBuy' && props.target === 'product'
  return (
    <ConfigPanel
      span={12}
      caption={isProduct ? '同商品曝光频控' : t('recommend.trafficCfg.cap.c6', { defaultValue: '同商家曝光频控' })}
      help={<HelpPopover
        title={isProduct ? '同商品曝光频控口径' : '同商家曝光频控口径'}
        ariaLabel={isProduct ? '同商品曝光频控说明' : '同商家曝光频控说明'}
        width={560}
        maxHeight={420}
        content={[
          { label: '窗口与次数', body: isProduct ? '窗口内同商品最多曝光 N 次；次数是上限，不是配额。' : '窗口内同商家最多曝光 N 次；次数是上限，不是配额。', tone: 'info' },
          { label: '轮转与补位', body: isProduct ? '达上限后轮转其他合格商品；全部达上限由自然流补位。' : '达上限后轮转其他合格商家；全部达上限由自然流补位。', tone: 'neutral' },
          { label: '计数范围', body: '按算法实例独立计数；跨广告同屏去重由瀑布流负责。', tone: 'warn' },
        ]}
      />}
    >
      <p className="traffic-config__hint">{isProduct ? '限制同一商品在本广告内对同一用户的曝光次数。' : '限制同一商家在本广告内对同一用户的曝光次数。'}</p>
      <Fields compact {...props} names={['merchantFreqHours', 'merchantFreqTimes']} labelsFor={name => isProduct
        ? name === 'merchantFreqHours' ? '同商品统计窗口' : '同商品最多展示'
        : undefined} />
      {/* 一期退役：同标签上限与跨时段频控保持挂载但不渲染，历史值不丢、契约可读。 */}
      <div hidden>
        <Fields {...props} names={['maxMerchantsPerKeyword', 'keywordFreqHours', 'keywordFreqTimes']} />
      </div>
    </ConfigPanel>
  )
}

// 一期维度真源在 config.ts（V1_DIMENSIONS）：三维度自由勾选、至少一项，集合语义无优先级；
// 距离/流量归一等权综合分，质量分软优选；区域热门度一期暂不开放、完单率并入质量分、类目打散并入展示频控的同标签上限。

/** 冷启动各排序维度的展示元数据：图标 + 一句话口径 + 该维度专属配置字段。
 * 选项顺序与取值仍以 config.ts 的 newUserDimensions.options 为唯一真源，这里只补 UI 说明。 */
const DIMENSION_META: Record<string, { icon: ReactNode; desc: string; fields: TrafficFieldName[]; hintKey?: string; fixedNote?: string }> = {
  remainingTraffic: { icon: <WalletOutlined />, desc: '剩余次数归一后参与综合分（方向可配：剩余多优先／剩余少优先）', fields: ['remainingTrafficDirection'] },
  distance: { icon: <EnvironmentOutlined />, desc: '按直线距离近远归一后参与综合分，不硬排除远商家', fields: [] },
  qualityScore: { icon: <StarOutlined />, desc: '软优选：勾选后达线者先，未评分/未达线仍保留资格（不参与综合分）', fields: ['qualityScoreThreshold'] },
  regionPopular: { icon: <FireOutlined />, desc: '区域内热度分排名前 N% 的商家视为热门商家', fields: ['regionPopularTopPercent'], hintKey: 'recommend.trafficRegionPopularCalc', fixedNote: '统计周期固定 30 天 · 热度指标固定为下单数' },
  completionRate: { icon: <CheckCircleOutlined />, desc: '完单率达标且订单样本充足的商家优先展示', fields: ['completionRateThreshold', 'completionMinOrderCount'], hintKey: 'recommend.trafficCompletionMinSampleHint' },
}
/** 商家冷启动维度的专属配置字段（与用户侧独立，避免两子模块耦合）；图标/口径说明复用 DIMENSION_META。 */
const MERCHANT_DIMENSION_FIELDS: Record<string, TrafficFieldName[]> = {
  remainingTraffic: ['merchantColdStartDirection'],
  qualityScore: ['merchantColdStartQualityThreshold'],
  distance: [],
}

/** 冷启动排序维度紧凑选择：一排勾选＋选中维度的行内子配置。
 * 作为 newUserDimensions / merchantColdStartDimensions 的受控控件；子配置仍走 Fields 保持挂载，取消勾选不丢历史值。 */
function ColdStartDimensionCards({ value, onChange, values, readOnly, dimensionField = 'newUserDimensions' }: {
  value?: string[]
  onChange?: (value: string[]) => void
  values: Partial<TrafficAlgorithmValues>
  readOnly: boolean
  dimensionField?: TrafficFieldName
}) {
  const { t } = useTranslation()
  const selected = value ?? []
  // 一期仅暴露三个因子；热门度与完单率退役。
  const options = (TRAFFIC_FIELDS[dimensionField].options ?? []).filter(option => (V1_DIMENSIONS as readonly string[]).includes(option.value))
  const selectOptions = options.map(o => ({ value: o.value, label: t(trafficOptionKey(dimensionField, o.value), { defaultValue: o.label }) }))
  const handleChange = (next: string[]) => {
    // 末项拦截：至少保留一个排序维度，不写空值。
    if (next.length === 0) {
      message.warning('冷启动排序维度至少保留一项；未勾选的维度不参与排序。')
      return
    }
    onChange?.(next)
  }
  const subFields = (dimension: string) => dimensionField === 'merchantColdStartDimensions' ? (MERCHANT_DIMENSION_FIELDS[dimension] ?? []) : (DIMENSION_META[dimension]?.fields ?? [])
  return (
    <div className="traffic-dim-compact">
      <Checkbox.Group value={selected} onChange={handleChange} disabled={readOnly} className="traffic-dim-choices">
        {selectOptions.map(o => <Checkbox key={o.value} value={o.value} className="traffic-dim-choice">{o.label}</Checkbox>)}
      </Checkbox.Group>
      {/* 全部维度的子配置保持挂载：未勾选者以裸 div hidden 隐藏（带 flex 类的元素会被 [hidden] 盖掉），
          取消勾选不丢历史值、字段注册不缺，与模块「隐藏挂载而非卸载」不变量一致。 */}
      {options.map(option => {
        const fields = subFields(option.value)
        if (!fields.length) return null
        return (
          <div key={option.value} hidden={!selected.includes(option.value)}>
            <Fields compact names={fields} values={values} readOnly={readOnly} />
          </div>
        )
      })}
      <p className="traffic-config__hint">距离/剩余流量包等权综合；质量分软优选。</p>
    </div>
  )
}

/** 相似推荐子配置的轻量分组标题，把零散字段按语义聚拢；help 传入问号弹层，紧随标题显示。 */
export function FieldGroup({ caption, help, children }: { caption: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="traffic-field-group">
      <span className="traffic-field-group__caption">{caption}{help}</span>
      {children}
    </div>
  )
}

/** 排序因子元数据：展示色 + 归一口径。勾选式参与（等权平均），不再手填权重。 */
const RANK_FACTORS: { value: string; label: string; color: string; norm: string }[] = [
  { value: 'match', label: '匹配分', color: 'var(--brand)', norm: 'x̂_match = min(1, max(0, sim))：相关性轴，用户偏好与商家标签分布的对齐度（sim 为 sim_cos 或 sim_wJ，余弦对绝对量级不敏感）；直接匹配/商家相似用 sim、协同用 CF、同类目记 0、冷启动用独立维度综合分' },
  { value: 'traffic', label: '剩余比例', color: 'var(--info)', norm: 'x̂_traffic = R ÷ T（T > 0）：自定义因子使用剩余曝光次数 ÷ 总曝光次数；消耗优先预设直接比较剩余曝光次数 R，不使用比例，也不受冷启动方向影响' },
  { value: 'quality', label: '质量分', color: 'var(--success)', norm: 'x̂_quality = q ÷ 5' },
  { value: 'distance', label: '距离', color: 'var(--purple)', norm: 'x̂_distance = 1 − min(1, d ÷ d_max)' },
  { value: 'tagHeat', label: '匹配标签热度', color: 'var(--warning)', norm: 'x̂_heat = H ÷ H_max：供给强度轴。H 只累计双方均达标交集标签的商家有效分，流程为「商家全部标签 → 商家达标标签 → 与用户达标标签交集 → 交集标签商家分求和」；全部标签数与达标标签数只用于说明筛选过程，H 实际求和的就是最终交集标签；H_max 为候选最大值（0~1），答“对味的标签里谁卖得更强”（牛肉面 A=2000 优于 B=1210）；与匹配分不同轴、不重复计分，仅在匹配达标者内部起次级排序作用' },
]

/** 读当前所选因子（预设/自定义都已归一写入 Factors 字段）。 */
function rankFactorsOf(values: Partial<TrafficAlgorithmValues>, prefix: RankPrefix) {
  const selected = values[rankField(prefix, 'Factors')] ?? []
  return RANK_FACTORS.filter(f => selected.includes(f.value))
}

/** 候选打分规则组件：坑位排序与相似独立优先级复用同一实现，仅字段前缀/文案不同。
 * 预设＝单轴排序（匹配得分 / 流量包剩余量），不展示因子勾选；自定义因子＝勾选子集归一后等权相加。 */
function RankingRule(props: TrafficSectionProps & { prefix: RankPrefix; caption: string; scenario: string; extraHelp?: HelpSection[] }) {
  const { prefix, caption, scenario, extraHelp } = props
  const presetField = rankField(prefix, 'Preset')
  const factorsField = rankField(prefix, 'Factors')
  const tieField = rankField(prefix, 'TieBreak')
  const preset = props.values[presetField] ?? 'matchFirst'
  const isCustom = preset === 'custom'
  const factors = useMemo(() => props.values[factorsField] ?? [], [props.values, factorsField])
  // 死选项：决胜维度≡主排序单一轴时永远打不平同分（匹配优先×匹配分、消耗优先×余量方向、自定义单因子×同轴）。
  const dead = useMemo(() => deadTieBreaks(preset, factors), [preset, factors])
  // 自定义：同分决胜仅可从已勾选因子（映射决胜语义）或随机/热度中选；预设：全词表；两模式均剔除死选项。
  const tieOptions = isCustom
    ? RANK_TIE_BREAK_OPTIONS.filter(o => (o.value === 'random' || o.value === 'tagHeat' || factors.includes(RANK_TIE_TO_FACTOR[o.value] ?? '')) && !dead.includes(o.value))
    : RANK_TIE_BREAK_OPTIONS.filter(o => !dead.includes(o.value))
  // 存量/切换后若当前决胜不在允许集合（如自定义未勾质量却存 quality、匹配优先存 match），自动迁移到首个允许项。
  useEffect(() => {
    const allowed = tieOptions
    const cur = props.values[tieField]
    if (cur && !allowed.some(o => o.value === cur)) props.form?.setFieldsValue({ [tieField]: allowed[0]?.value ?? 'random' })
  }, [tieOptions, tieField, props.form, props.values])
  const desc = preset === 'matchFirst' ? '按匹配分降序；同分走同分决胜。'
    : preset === 'consumeFirst' ? '匹配达标者内按剩余次数降序；同分走同分决胜。'
    : '所选因子归一后等权平均；综合分高者先。'
  return (
    <ConfigPanel
      span={12}
      caption={caption}
      help={<HelpPopover
        title={`${caption}口径`}
        ariaLabel={`${caption}说明`}
        width={560}
        maxHeight={420}
        content={[
          { label: '当前策略', body: desc, tone: 'info' },
          { label: '同分决胜', body: `${isCustom ? '自定义：决胜仅从已勾选因子或随机探索中选择；同轴选项已剔除。' : '预设：决胜使用主排序未用的维度；同轴选项已剔除。'}仍同分则随机探索。`, tone: 'warn' },
          { label: '执行边界', body: scenario, tone: 'neutral' },
          { label: '规划中', body: '剩余少优先方向的决胜反转尚未实现；当前仍同分时随机探索。', tone: 'warn' },
          ...(extraHelp ?? []),
        ]}
      />}
    >
      <Fields compact {...props} names={[presetField]} onChangeExtra={(name, value) => {
        if (name !== presetField || props.readOnly) return
        const next = value as string
        const nextFactors = next === 'custom' ? (factors.length > 0 ? factors : [...RANK_CUSTOM_DEFAULT_FACTORS]) : []
        const patch: Record<string, unknown> = { [factorsField]: nextFactors }
        const nextDead = deadTieBreaks(next, nextFactors)
        if (nextDead.includes(String(props.values[tieField]))) {
          patch[tieField] = RANK_TIE_BREAK_OPTIONS.find(o => !nextDead.includes(o.value))?.value ?? 'quality'
        }
        props.form?.setFieldsValue(patch)
      }} />
      <p className="traffic-config__hint">{desc}</p>
      {/* 因子勾选仅自定义时展示；预设不展示（保持挂载以透传/校验）。 */}
      <div hidden={!isCustom}>
        <Fields compact {...props} names={[factorsField]} />
      </div>
      <Fields compact {...props} names={[tieField]} optionsFor={n => (n === tieField ? tieOptions : undefined)} />
      <p className="traffic-config__hint">{isCustom ? '自定义：决胜仅从已勾选因子或随机探索中选择；预设：同轴选项已剔除。仍同分则随机探索。' : '预设：同分决胜使用主排序未用的维度；同轴选项已剔除。仍同分则随机探索。'}</p>
      <RankTrial values={props.values} prefix={prefix} sections={[
        { label: '因子', body: RANK_FACTORS.map(f => `${f.label}：${f.norm}`).join('\n'), tone: 'info' },
        { label: '匹配标签热度计算流程', body: <DocFormulaBlock specId="rankTagHeat" />, tone: 'info' },
        { label: '冷启动路径', body: '用户 0 标签走用户冷启动；商家 0 标签走商家冷启动；准空走独立弱相关分支。匹配策略只排序有匹配依据的候选。', tone: 'warn' },
      ]} doc={<FormulaTopicContent topic="ranking" rankPreset={preset} />} />
    </ConfigPanel>
  )
}

/** 只读引用另一套排序规则（相似推荐沿用坑位排序时展示），避免重复配置。 */
function SharedRankSummary({ values, prefix, title, ariaLabel }: {
  values: Partial<TrafficAlgorithmValues>; prefix: RankPrefix; title: string; ariaLabel: string
}) {
  const presetLabel = TRAFFIC_FIELDS[rankField(prefix, 'Preset')].options?.find(o => o.value === (values[rankField(prefix, 'Preset')] ?? 'matchFirst'))?.label ?? '匹配优先'
  const preset = values[rankField(prefix, 'Preset')] ?? 'matchFirst'
  const factors = rankFactorsOf(values, prefix)
  return (
    <div className="traffic-rank-summary" role="note" aria-label={ariaLabel}>
      <span className="traffic-rank-summary__title"><LockOutlined aria-hidden /> {title}</span>
      <span className="traffic-rank-summary__preset">{presetLabel}</span>
      {preset === 'custom' ? factors.map(f => (
        <span key={f.value} className="traffic-rank-summary__chip">
          <i className="traffic-rank-bar__dot" style={{ background: f.color }} aria-hidden />{f.label}
        </span>
      )) : (
        <span className="traffic-rank-summary__chip">{preset === 'matchFirst' ? '按匹配得分' : '按剩余量'}</span>
      )}
    </div>
  )
}

/** 补齐层：当前时段层固定首位；辅营／相邻可勾选并互换顺序；全时段为固定层（包含辅营与相邻），瀑布流兜底为固定终态。
 * 导出供全域相似策略复用：两页的时段与候补语义必须同源，不允许各写一套层级口径。 */
export function MealPeriodLayerPicker({ values, readOnly, form }: TrafficSectionProps) {
  const { t } = useTranslation()
  const layers = values.mealPeriodFallbackLayers ?? []
  // 选项文案走语言包；键一律写字面量（动态拼接的 key 不在 check:i18n 的引用解析射程内）。
  const labelOf = (layer: string) => layer === 'secondary'
    ? t('recommend.trafficCfg.opt.mealPeriodFallback.secondary', { defaultValue: '辅营时段投流商家' })
    : layer === 'adjacent'
      ? t('recommend.trafficCfg.opt.mealPeriodFallback.adjacent', { defaultValue: '相邻时段投流商家' })
      : layer === 'any'
        ? t('recommend.trafficCfg.opt.mealPeriodFallback.any', { defaultValue: '全时段投流商家' })
        : layer
  // 顺序必须以表单值为准（业务可调整）；早前按固定选项顺序过滤会把排好的顺序丢掉，导致上移/下移看起来没反应。
  const ordered = layers.filter(layer => MEAL_PERIOD_LAYER_OPTIONS.some(option => option.value === layer))
  // 已勾选的层按实际顺序在前，未勾选的按固定顺序排在后面。
  const displayOrder = [...ordered, ...MEAL_PERIOD_LAYER_OPTIONS.map(option => option.value).filter(layer => !ordered.includes(layer))]
  const setLayers = (next: string[]) => form?.setFieldsValue({ mealPeriodFallbackLayers: next })
  const toggle = (layer: string, checked: boolean) => {
    if (readOnly) return
    // 勾选时追加到末尾，保持业务已排好的相对顺序。
    setLayers(checked ? [...ordered, layer] : ordered.filter(item => item !== layer))
  }
  const move = (layer: string, delta: number) => {
    if (readOnly) return
    const index = ordered.indexOf(layer)
    const target = index + delta
    if (index < 0 || target < 0 || target >= ordered.length) return
    const next = [...ordered]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    setLayers(next)
  }
  return (
    <div className="traffic-period-layers">
      <div className="traffic-period-layers__row">
        <span className="traffic-period-layers__index">1</span>
        <span className="traffic-period-layers__fixed">{t('recommend.trafficCfg.field.period.currentFixed', { defaultValue: '当前时段（固定首位）' })}</span>
      </div>
      {displayOrder.map(layer => {
        const checked = ordered.includes(layer)
        const index = ordered.indexOf(layer)
        return (
          <div className="traffic-period-layers__row" key={layer}>
            <span className="traffic-period-layers__index">{checked ? index + 2 : '—'}</span>
            <Checkbox checked={checked} disabled={readOnly} onChange={event => toggle(layer, event.target.checked)}>{labelOf(layer)}</Checkbox>
            <Button size="small" type="text" disabled={readOnly || !checked || index <= 0} aria-label={`${labelOf(layer)}${t('recommend.trafficCfg.field.period.moveUp', { defaultValue: '上移' })}`} onClick={() => move(layer, -1)}>{t('recommend.trafficCfg.field.period.moveUp', { defaultValue: '上移' })}</Button>
            <Button size="small" type="text" disabled={readOnly || !checked || index >= ordered.length - 1} aria-label={`${labelOf(layer)}${t('recommend.trafficCfg.field.period.moveDown', { defaultValue: '下移' })}`} onClick={() => move(layer, 1)}>{t('recommend.trafficCfg.field.period.moveDown', { defaultValue: '下移' })}</Button>
          </div>
        )
      })}
      <div className="traffic-period-layers__row">
        <span className="traffic-period-layers__index">{ordered.length + 2}</span>
        <span className="traffic-period-layers__fixed">{t('recommend.trafficCfg.field.period.fixedAny', { defaultValue: '全时段投流商家（固定层：包含辅营与相邻，不可取消、不可移动）' })}</span>
      </div>
      <div className="traffic-period-layers__row">
        <span className="traffic-period-layers__index">{ordered.length + 3}</span>
        <span className="traffic-period-layers__fixed">{t('recommend.trafficCfg.field.period.finalFallback', { defaultValue: '交由瀑布流自然流量兜底算法补位（终态，不可取消、不可前移）' })}</span>
      </div>
      {ordered.length === 0 && <p className="traffic-config__hint">{t('recommend.trafficCfg.field.period.emptyHint', { defaultValue: '未勾选辅营／相邻：仅当前时段层与全时段层生效。' })}</p>}
    </div>
  )
}

/** 召回范围模块：决定投流商家抓取范围，对匹配/冷启动两路候选池同时生效；
 * 付费资格、营业状态与商品可购买等准入见「基础与可用性」。
 * 团购到店无配送范围/无餐段语义，区域/时段面板在团购分支下替换为说明卡片，旧字段保持挂载不卸载，
 * 避免旧记录因面板隐藏丢字段；归一见 config.ts 的 serializeTrafficParams groupBuy 分支。 */
export function RecallSection(props: TrafficSectionProps) {
  const { t } = useTranslation()
  const isGroupBuy = props.businessTab === 'groupBuy'
  const isProduct = isGroupBuy && props.target === 'product'
  return (
    <div className="traffic-config__grid">
      {/* 候选池约束链：商品模式先过商品状态与适用门店资格，再进入标签计算。 */}
      <ConfigPanel span={12} caption="候选池约束链">
        <p className="traffic-config__hint">{isProduct
          ? '已购 → 余量 → 商品可售（上架/库存/销售时间窗）→ 至少一家适用门店合格 → 区域（澳门/氹仔）；被丢弃的商品不进入标签匹配、覆盖率与相似度计算。'
          : isGroupBuy
            ? '已購 → 餘量 → 商家上架/合同/營業 → 商品可售 → 區域（澳門/氹仔）；被丟棄的商家/商品其標籤完全不參與覆蓋率與相似度。'
            : '已购 → 余量 → 商家资格 → 区域 → 时段分层；被丢弃的商家其标签完全不参与覆盖率与相似度。'}</p>
        {isProduct
          ? <p className="traffic-config__hint">商品候选池由统一资格服务过滤；标签试算待商品计分口径确认后接入。</p>
          : <RecallPoolTrial values={props.values} />}
      </ConfigPanel>
      <ConfigPanel
        span={4}
        caption={isProduct ? '商品召回范围' : t('recommend.trafficCfg.cap.c18', { defaultValue: '商家召回范围' })}
        help={<HelpPopover
          title={isProduct ? '商品召回范围口径' : '商家召回范围口径'}
          ariaLabel={isProduct ? '商品召回范围说明' : '商家召回范围说明'}
          content={[
            { label: '当前口径', body: isProduct ? '仅召回已购本广告且流量包有余量的商品。' : '仅召回已购本广告且流量包有余量的商家。', tone: 'info' },
            { label: '未开放', body: isProduct ? '「全量商品」尚未接入；未购商品由自然流承担。' : '「全量商家」尚未接入；未购商家由自然流承担。', tone: 'warn' },
          ]}
        />}
      >
        <Fields compact {...props} names={['recallMerchantScope']} disabledWhen={() => true} />
        <p className="traffic-config__hint">{isProduct ? '固定为仅召回已购投流的商品。' : '固定为仅召回已购投流的商家。'}</p>
      </ConfigPanel>
      {isGroupBuy ? (
        <ConfigPanel
          span={4}
          caption={t('recommend.trafficCfg.cap.c10', { defaultValue: '区域召回范围' })}
          help={<HelpPopover
            title="团购区域口径"
            ariaLabel="团购区域口径说明"
            content={[
              { label: '固定域', body: '本期召回候选仅澳门区域（Region 1~5）与氹仔区域（Region 6~11）。', tone: 'neutral' },
            ]}
          />}
        >
          {/* 旧 delivery 区域字段保持挂载不卸载（团购分支在 serialize 里强制 tradeArea），避免旧记录丢字段。 */}
          <div hidden><Fields compact {...props} names={['coldStartRegionScope']} /></div>
          {/* 团购真多选：提交显式数组，空数组拦截；不依赖 isTrafficFieldActive，仅团购分支渲染。 */}
          <Form.Item
            name="groupBuyRegionAreas"
            label={t('recommend.trafficCfg.field.groupBuyRegionAreas', { defaultValue: '召回区域' })}
            rules={[{ validator: (_r: unknown, value: unknown) => {
              if (Array.isArray(value) && value.length > 0) return Promise.resolve()
              return Promise.reject(new Error(t('recommend.trafficCfg.field.groupBuyRegionRequired', { defaultValue: '至少选择一个召回区域' })))
            } }]} >
            <GroupBuyRegionField disabled={props.readOnly} />
          </Form.Item>
          <p className="traffic-config__hint">召回僅覆蓋已選區域；距離只參與排序，不作硬邊界。</p>
        </ConfigPanel>
      ) : (
      <ConfigPanel
        span={4}
        caption={t('recommend.trafficCfg.cap.c10', { defaultValue: '区域召回范围' })}
        help={<HelpPopover
          title="区域召回范围口径"
          ariaLabel="区域召回范围说明"
          content={[
            { label: '配送范围', body: '以调度配送范围为召回边界；缩圈会减少候选。', tone: 'info' },
            { label: '用户商圈', body: '取用户所在商圈与可配送范围的交集；不绕过配送限制。', tone: 'neutral' },
          ]}
        />}
      >
        <Fields compact {...props} names={['coldStartRegionScope']} />
      </ConfigPanel>
      )}
      {isGroupBuy ? (
        <div hidden><Fields compact {...props} names={['mealPeriodPriorityEnabled', 'mealPeriodFallback', 'mealPeriodFallbackLayers']} /></div>
      ) : (
      <ConfigPanel
        span={4}
        caption={t('recommend.trafficCfg.cap.c8', { defaultValue: '时段与候补' })}
        help={<HelpPopover
          title="时段与候补口径"
          ariaLabel="时段与候补说明"
          width={560}
          maxHeight={420}
          content={[
            { label: t('recommend.trafficCfg.field.period.helpDefaultTitle', { defaultValue: '默认规则' }), body: t('recommend.trafficCfg.field.period.helpDefaultBody', { defaultValue: '当前时段优先默认开启：先取当前主营时段的投流商家，不足才按补齐层顺序逐层补。' }), tone: 'info' },
            { label: t('recommend.trafficCfg.field.period.helpLayersTitle', { defaultValue: '补齐层' }), body: t('recommend.trafficCfg.field.period.helpLayersBody', { defaultValue: '辅营时段（商家辅营时段含当前时段）／相邻时段可勾选并调整顺序；全时段包含辅营与相邻，固定在可配层之后，不可取消、不可移动。' }), tone: 'neutral' },
            { label: t('recommend.trafficCfg.field.period.helpOrderTitle', { defaultValue: '排序与兜底' }), body: t('recommend.trafficCfg.field.period.helpOrderBody', { defaultValue: '各候补层整体排在当前时段层之后，层内才比排序分与同分决胜；各层取完仍不足由瀑布流自然流量兜底算法补位（终态，不可取消、不可前移）。' }), tone: 'warn' },
            { label: t('recommend.trafficCfg.field.period.helpOffTitle', { defaultValue: '关闭时' }), body: t('recommend.trafficCfg.field.period.helpOffBody', { defaultValue: '不做时段分层，全部时段投流商家同层排序；召回范围不变（仍为已购投流商家＋区域等），不足由瀑布流兜底。补齐层设置保留，重新开启后恢复。' }), tone: 'neutral' },
            { label: t('recommend.trafficCfg.field.period.helpScopeTitle', { defaultValue: '适用范围' }), body: t('recommend.trafficCfg.field.period.helpScopeBody', { defaultValue: '仅对已配置主营时段的商家生效；超市百货／团购到店商家未配置主营时段，本配置在这些频道不生效。' }), tone: 'warn' },
          ]}
        />}
      >
        <Fields compact {...props} names={['mealPeriodPriorityEnabled']} />
        {/* 旧单值字段与补齐层字段隐藏挂载：保留存量值与字段注册，界面只由下面的勾选排序面板读写。 */}
        <div hidden><Fields compact {...props} names={['mealPeriodFallback', 'mealPeriodFallbackLayers']} /></div>
        <MealPeriodLayerPicker {...props} readOnly={props.readOnly || props.values.mealPeriodPriorityEnabled !== true} />
        {props.values.mealPeriodPriorityEnabled !== true && <p className="traffic-config__hint">{t('recommend.trafficCfg.field.period.offHint', { defaultValue: '已关闭：不做时段分层，全部时段投流商家同层排序；召回范围不变，不足由瀑布流自然流量兜底算法补位。补齐层设置已保留，重新开启后恢复。' })}</p>}
      </ConfigPanel>
      )}
    </div>
  )
}

/** 排序规则模块：① 匹配路径排序（双方有达标标签）② 冷启动排序（用户 0 标签 / 商家 0 标签）。
 * 只决定本广告占用坑位内的商家先后；跨广告类型（无敌星星/新店广告等）的坑位顺序由瀑布流策略的坑位序号决定。 */
export function RankingSection(props: TrafficSectionProps) {
  const { t } = useTranslation()
  return (
    <>
      <p className="traffic-config__hint">匹配路径与用户冷启动独立排序；候选范围见「召回范围」，探索配额见「探索与坑位填充」。</p>
      <h4 className="traffic-config__subtitle">① 匹配路径排序（用户有标签 × 商家有标签）</h4>
      <RankingRule
        {...props}
        prefix="rank"
        caption={t('recommend.trafficCfg.cap.c9', { defaultValue: '坑位内打分与填充' })}
        scenario="同分按同分决胜；瀑布流按坑位数取前 L，频控达上限后自然轮转，仍不足由自然流补位。"
        extraHelp={[
          { label: '作用边界', body: '仅决定本广告坑位内顺序；瀑布流坑位编排由策略层决定。', tone: 'info' },
          { label: '预算与消耗', body: '预算来自流量包购买量，由执行服务扣量；本模块不设日预算或出价。', tone: 'warn' },
        ]}
      />
      <h4 className="traffic-config__subtitle">② 用户冷启动排序（用户 0 标签）</h4>
      <div className="traffic-config__grid">
        <UserColdStartPanel {...props} />
      </div>
      {/* 一期退役维度/新商家扶持字段保持挂载但不渲染，历史值不丢；商家冷启动预留为新增独立字段（merchantColdStart*），不复用退役键。 */}
      <div hidden>
        <Fields compact {...props} names={['regionPopularStatsDays', 'popularityMetrics', 'regionPopularTopPercent', 'completionRateThreshold', 'completionMinOrderCount', 'newMerchantBoostEnabled', 'newMerchantDays', 'newMerchantExplorationSlots']} />
      </div>
      {/* 权重数值/候选池上限已退役：保持挂载透传存量，历史值不丢。 */}
      <div hidden>
        <Fields compact {...props} names={['rankWeightMatch', 'rankWeightTraffic', 'rankWeightQuality', 'rankWeightDistance', 'rankPoolSize']} />
      </div>
    </>
  )
}

/** 用户冷启动面板：候选池与匹配路径相同（召回内已购商家），仅换排序信号，不参与探索配额，故留在排序规则模块。 */
function UserColdStartPanel(props: TrafficSectionProps) {
  const { t } = useTranslation()
  const dims = props.values.newUserDimensions ?? []
  const qualityOnly = dims.length === 1 && dims[0] === 'qualityScore'
  return (
    <ConfigPanel
        span={12}
        caption="用户冷启动（用户 0 标签）"
        help={<HelpPopover
          title="冷启动排序维度规则"
          ariaLabel="冷启动排序维度规则"
          width={560}
          maxHeight={420}
          content={[
            { label: '触发条件', body: '用户无达标偏好标签时，对召回内已购商家独立排序。', tone: 'info' },
            { label: '排序口径', body: '距离/剩余流量包归一等权综合；质量分软优选，不作硬准入。', tone: 'neutral' },
            { label: '同分与校验', body: '至少保留一个维度；同分暂按候选顺序处理。', tone: 'warn' },
            { label: '公式与算例', body: <><DocFormulaBlock specId="coldScore" /><DocFormulaBlock specId="coldDistance" showExample={false} /><DocFormulaBlock specId="coldTraffic" showExample={false} /></>, tone: 'neutral' },
          ]}
        />}
      >
        <p className="traffic-config__hint">用户无达标偏好标签时，对召回内已购商家按所选维度排序。</p>
        <Form.Item
          name="newUserDimensions"
          label={t(trafficFieldKey('newUserDimensions'), { defaultValue: TRAFFIC_FIELDS.newUserDimensions.label })}
          required
          className="traffic-dimensions-item"
          rules={[({ getFieldsValue }) => ({
            validator: (_, value: unknown) => {
              const error = getTrafficFieldError('newUserDimensions', value, getFieldsValue(true))
              return error ? Promise.reject(new Error(error)) : Promise.resolve()
            },
          })]}
        >
          <ColdStartDimensionCards values={props.values} readOnly={props.readOnly} />
        </Form.Item>
        {qualityOnly && (
          <p className="traffic-config__warning" role="status">仅勾质量分：无综合分信号，建议加勾距离或剩余流量包。</p>
        )}
    </ConfigPanel>
  )
}

/** 商家冷启动面板（0 标签供给）：有独立预留配额与坑位内排序，属探索与坑位填充模块。 */
function MerchantColdStartPanel(props: TrafficSectionProps) {
  const { t } = useTranslation()
  const merchantDims = props.values.merchantColdStartDimensions ?? []
  const merchantQualityOnly = merchantDims.length === 1 && merchantDims[0] === 'qualityScore'
  return (
    <ConfigPanel
        span={6}
        caption="商家冷启动（商家 0 标签）"
        help={<HelpPopover
          title="商家冷启动预留规则"
          ariaLabel="商家冷启动预留规则"
          width={560}
          maxHeight={420}
          content={[
            { label: '触发条件', body: '商家 0 标签（新店未积累或老标签清零）。', tone: 'info' },
            { label: '开关语义', body: '关闭走匹配准入；开启按比例或固定坑位请求预留。', tone: 'info' },
            { label: '独立排序', body: '不用匹配分；按勾选维度综合分＋质量软优选，同分按同分决胜。', tone: 'neutral' },
            { label: '候选不足', body: '先让后续探索来源，仍不足回补匹配。', tone: 'neutral' },
          ]}
        />}
      >
        <Fields compact {...props} names={['merchantColdStartEnabled', 'merchantColdStartReserveMode', 'merchantColdStartRatio', 'merchantColdStartSlots', 'merchantColdStartTieBreak']} />
        <div hidden={!props.values.merchantColdStartEnabled}>
            <Form.Item
              name="merchantColdStartDimensions"
              label={t(trafficFieldKey('merchantColdStartDimensions'), { defaultValue: TRAFFIC_FIELDS.merchantColdStartDimensions.label })}
              required
              className="traffic-dimensions-item"
              rules={[({ getFieldsValue }) => ({
                validator: (_, value: unknown) => {
                  const error = getTrafficFieldError('merchantColdStartDimensions', value, getFieldsValue(true))
                  return error ? Promise.reject(new Error(error)) : Promise.resolve()
                },
              })]}
            >
              <ColdStartDimensionCards dimensionField="merchantColdStartDimensions" values={props.values} readOnly={props.readOnly} />
            </Form.Item>
            {merchantQualityOnly && (
              <p className="traffic-config__warning" role="status">仅勾质量分：无综合分信号，建议加勾距离或剩余流量包。</p>
            )}
        </div>
        <p className="traffic-config__hint">{props.values.merchantColdStartEnabled
          ? (props.values.merchantColdStartReserveMode === 'fixed'
            ? `固定坑位：请求 ${props.values.merchantColdStartSlots ?? 1} 个（运行时 min(X,L)）；受共享上限与优先级裁剪，不足回补后续/匹配。`
            : `按比例：请求「坑位 × ${props.values.merchantColdStartRatio ?? 10}%」（向下取整）；受共享上限与优先级约束，不足回补后续/匹配。`)
          : '默认关闭：0 标签走匹配准入。'}</p>
        {/* 排序口径与用户冷启动同源，复用同一组公式规格；试算复用共享配额试算（本面板可变项就是预留配额与优先级）。 */}
        <ExplorationQuotaTrial values={props.values} triggerAria="商家冷启动试算" doc={<><DocFormulaBlock specId="coldScore" /><DocFormulaBlock specId="coldDistance" showExample={false} /><DocFormulaBlock specId="coldTraffic" showExample={false} /></>} />
    </ConfigPanel>
  )
}

/** 准空弱相关面板：有标签但达标集为空，独立配额＋标签名 Jaccard 排序，属探索与坑位填充模块。 */
function QuasiEmptyPanel(props: TrafficSectionProps) {
  return (
    <ConfigPanel
        span={6}
        caption="准空弱相关（有标签但全不过门槛）"
        help={<HelpPopover
          title="准空弱相关规则"
          ariaLabel="准空弱相关规则"
          width={560}
          maxHeight={420}
          content={[
            { label: '触发条件', body: '商家有标签但全部低于商家门槛（达标集为空）。', tone: 'info' },
            { label: '排序与同分', body: '按标签名 Jaccard 重合度排序，不计有效分；同分按本组同分决胜，仍同分随机探索。', tone: 'neutral' },
            { label: '配额与补位', body: '独立按比例/固定坑位请求；受共享上限与优先级裁剪，不足回补后续探索或匹配。', tone: 'neutral' },
          ]}
        />}
      >
        <Fields compact {...props} names={['quasiEmptyEnabled', 'quasiEmptyReserveMode', 'quasiEmptyRatio', 'quasiEmptySlots', 'quasiEmptyTieBreak']} />
        <p className="traffic-config__hint">{props.values.quasiEmptyEnabled
          ? (props.values.quasiEmptyReserveMode === 'fixed'
            ? `固定坑位：请求 ${props.values.quasiEmptySlots ?? 1} 个（运行时 min(X,L)）；受共享上限与优先级裁剪，不足回补后续/匹配。`
            : `按比例：请求「坑位 × ${props.values.quasiEmptyRatio ?? 10}%」（向下取整）；受共享上限与优先级约束，不足回补后续/匹配。`)
          : '默认关闭：准空商家走匹配准入。'}</p>
        {/* 与其他模块同形态：公式与算例＋试算并列在行内容器里，避免裸按钮被面板 flex 拉伸后文字居中。 */}
        <QuasiEmptyTrial values={props.values} />
    </ConfigPanel>
  )
}

/** 探索已移出投流（迁「通用能力›推荐能力」独立探索能力，瀑布流引用）：探索键退役，
 *  仅隐藏挂载透传存量，不渲染可见分组与试算。存量草稿/已保存算法的探索参数不丢、保存值不变。 */
export function RetiredExplorationFields(props: TrafficSectionProps) {
  return (
    <div hidden>
      <Fields compact {...props} names={[
        'explorationCapPercent',
        'matchingUserSimilarEnabled', 'matchingUserSimilarThreshold', 'matchingUserSimilarMode', 'matchingUserSimilarRatio', 'matchingUserSimilarSlots',
        'merchantColdStartEnabled', 'merchantColdStartReserveMode', 'merchantColdStartRatio', 'merchantColdStartSlots',
        'merchantColdStartDimensions', 'merchantColdStartQualityThreshold', 'merchantColdStartDirection', 'merchantColdStartTieBreak',
        'quasiEmptyEnabled', 'quasiEmptyReserveMode', 'quasiEmptyRatio', 'quasiEmptySlots', 'quasiEmptyTieBreak',
      ]} />
    </div>
  )
}

/** 探索与坑位填充（已移出投流页面，保留供组件级测试与探索能力复用）：共享配额规则＋三类探索来源（协同/商家冷启动/准空）。
 * 配额作用于排序后的坑位分配（分母为坑位 L，非召回数量）；各探索源独立排序，不与匹配榜混排。 */
export function ExplorationSection(props: TrafficSectionProps) {
  const { t } = useTranslation()
  return (
    <>
      <p className="traffic-config__hint">三类探索来源独立排序、仅占用本广告预留坑位；共享上限与优先级见「探索预留共享规则」的试算。</p>
      <div className="traffic-config__grid">
        <ConfigPanel span={6} caption="探索预留共享规则" help={<HelpPopover
          title="探索预留共享规则" ariaLabel="探索预留共享规则说明" width={460} maxHeight={260}
          content="三类探索来源共享此上限，匹配主路优先保留；具体分配与取整见本面板「试算」。"
        />}>
          <Fields compact {...props} names={['explorationCapPercent']} />
          {/* 同上：配额公式与试算双入口并列左对齐；公式仍仅在弹层展示，配置页不内联摆公式。 */}
          <ExplorationQuotaTrial values={props.values} doc={<DocFormulaBlock specId="quota" />} />
        </ConfigPanel>
        <ConfigPanel span={6} caption={t('recommend.trafficCfg.cap.c20', { defaultValue: '用户协同补充（普通投流）' })} help={<HelpPopover
          title="普通投流协同补充" ariaLabel="普通投流协同补充说明"
          content={[
            { label: '补充方式', body: '不足时补充只补直接匹配缺口；比例/固定为探索请求，受共享上限约束。', tone: 'info' },
            { label: '候选边界', body: '仅已购本广告、余量充足且业务可用的商家；无有效用户标签不计算协同。', tone: 'warn' },
            { label: '排序', body: '协同分为 CF 投票值，不与直接相似度混排；邻居取相似度达标前 20 名。', tone: 'neutral' },
            { label: '配额', body: '取整、共享上限与优先级见「探索预留共享规则」的试算；候选不足回补后续探索或匹配。', tone: 'neutral' },
          ]}
        />}>
          <Fields compact {...props} names={['matchingUserSimilarEnabled', 'matchingUserSimilarThreshold', 'matchingUserSimilarMode', 'matchingUserSimilarRatio', 'matchingUserSimilarSlots']} />
          <p className="traffic-config__hint">{props.values.matchingUserSimilarEnabled
            ? (props.values.matchingUserSimilarMode === 'ratio'
              ? `按比例预留 ${props.values.matchingUserSimilarRatio ?? 10}%（向下取整）；受共享上限约束，不足回补。`
              : props.values.matchingUserSimilarMode === 'fixed'
                ? `固定坑位：请求 ${props.values.matchingUserSimilarSlots ?? 1} 个（运行时 min(X,L)）；受共享上限与优先级裁剪，不足回补后续/匹配。`
                : '不足时补充：仅补直接匹配缺口。')
            : '关闭；开启仅影响本广告坑位。'}</p>
          <SimilarityTrial values={props.values} triggerAria="协同补充试算" doc={<><DocFormulaBlock specId="cf" /><DocFormulaBlock specId="quota" /></>} />
        </ConfigPanel>
        <MerchantColdStartPanel {...props} />
        <QuasiEmptyPanel {...props} />
      </div>
    </>
  )
}

/** 相似推荐模块：模式/相似度/锚点/触发/数量/插入优先级（可独立配置）。 */
export function SimilarRecSection(props: TrafficSectionProps) {
  const { t } = useTranslation()
  const generativeEnabled = props.values.generativeRecommendEnabled === true
  const modes = props.values.similarRecModes ?? []
  const showSimilar = modes.includes('merchantSimilar')
  const showUserSimilar = modes.includes('userSimilar')
  const showCategory = modes.includes('sameCategory')
  const metric = props.values.similarityMetric ?? 'cosine'
  const independent = props.values.similarRankMode === 'independent'
  // 按坑位来源的可选项只列已勾选模式，避免选到未启用来源。
  const enabledModeOptions = (TRAFFIC_FIELDS.similarRecModes.options ?? []).filter(o => modes.includes(o.value))
  const slotOptionsFor = (name: TrafficFieldName) =>
    (name === 'similarRecSlot1Source' || name === 'similarRecSlot2Source') ? enabledModeOptions : undefined
  const sourceLabelOf = (v?: string) => (TRAFFIC_FIELDS.similarRecModes.options ?? []).find(o => o.value === v)?.label ?? '未配置'
  return (
    <>
      <p className="traffic-config__hint">点击后推荐仅产出已购本广告且业务可用的商家；第 1/2 位各选一个优先来源，跨位去重，最多 2 家。</p>
      <Fields {...props} names={['generativeRecommendEnabled']} />
      {!generativeEnabled && <p className="traffic-config__hint">功能已关闭，子配置保留。</p>}
      {/* 关闭时整组隐藏但字段保持挂载，历史值不丢失。 */}
      <div className="traffic-generative-groups" hidden={!generativeEnabled}>
        <FieldGroup
          caption={t('recommend.trafficCfg.cap.c11', { defaultValue: '推荐模式' })}
          help={<HelpPopover
            title="推荐模式说明与叠加顺序"
            ariaLabel="推荐模式说明"
            content={[
              { label: '商家相似', body: '以被点击商家标签向量找相似投流商家。', tone: 'info' },
              { label: '用户协同', body: '找相似用户并汇总其成交商家（CF）；无有效用户标签不可用。', tone: 'info' },
              { label: '同类目', body: '按业务类目推荐，个性化较弱。', tone: 'info' },
              { label: '按坑位选来源', body: '第 1/2 位各选一个已启用来源；不足回补其余来源，跨位去重。', tone: 'warn' }
            ]}
          />}
        >
          <Fields compact {...props} names={['similarRecModes']} />
          <ClickRecTrial values={props.values} doc={<FormulaTopicContent topic="sources" />} />
        </FieldGroup>
        {/* 模式配置紧邻勾选行：商家/用户相似共用相似度计算（含锚点），同类目单独配类目层级，不与其他组穿插。 */}
        <div hidden={!showSimilar}>
          <FieldGroup
            caption="商家相似度准入"
            help={<HelpPopover
              title="相似度锚点口径"
              ariaLabel="相似度锚点说明"
              content="以被点击商家为锚点，双方使用商家标签门槛。"
            />}
          >
            <Fields compact {...props} names={['similarityThreshold']} />
          </FieldGroup>
          <p className="traffic-config__hint">沿用本配置相似度算法：{t(trafficOptionKey('similarityMetric', metric), { defaultValue: TRAFFIC_FIELDS.similarityMetric.options?.find(o => o.value === metric)?.label })}；门槛仅用于点击后推荐。</p>
        </div>
        <div hidden={!showUserSimilar}>
          <FieldGroup
            caption="用户协同准入"
            help={<HelpPopover
              title="用户协同口径"
              ariaLabel="用户协同说明"
              content={[
                { label: '找邻居', body: '取达标标签找相似用户，排除本人及未达门槛者，最多 20 人。', tone: 'info' },
                { label: '候选边界', body: '仅推荐合格投流商家；无有效邻居返回空，不随机凑单。', tone: 'warn' },
              ]}
            />}
          >
            <Fields compact {...props} names={['userSimilarThreshold']} />
            <p className="traffic-config__hint">门槛仅用于点击后协同，与普通投流协同独立；真实协同数据未接入。</p>
          </FieldGroup>
        </div>
        <div hidden={!showCategory}>
          <FieldGroup caption={t('recommend.trafficCfg.cap.c13', { defaultValue: '同类目推荐（同类目商家推荐）' })}>
            <Fields compact {...props} names={['categoryMatchLevel']} />
          </FieldGroup>
        </div>
        <FieldGroup
          caption={t('recommend.trafficCfg.cap.c14', { defaultValue: '触发条件' })}
          help={<HelpPopover
            title="触发条件与触发边界"
            ariaLabel="触发条件说明"
            content={[
              { label: '触发方式', body: '点击即触发；停留时长触发用于过滤误点。', tone: 'info' },
              { label: '触发边界', body: '仅本广告坑位点击触发；其他广告类型不触发。', tone: 'warn' },
            ]}
          />}
        >
          <Fields compact {...props} names={['generativeTriggerMode', 'dwellTimeThreshold']} />
        </FieldGroup>
        <FieldGroup
          caption={t('recommend.trafficCfg.cap.c15', { defaultValue: '推荐数量' })}
          help={<HelpPopover
            title="每次推荐商家数量说明"
            ariaLabel="推荐数量说明"
            content={[
              { label: '数量', body: '一次最多 2 家；选 2 家时分别配置第 1/2 位优先来源。', tone: 'info' },
              { label: '不足回补', body: '来源不足回补其他已启用来源；不为凑数放宽付费、配送或频控。', tone: 'warn' },
            ]}
          />}
        >
          <Fields compact {...props} names={['generativeMerchantCount', 'similarRecSlot1Source', 'similarRecSlot2Source']} optionsFor={slotOptionsFor} />
          <p className="traffic-config__hint">优先来源仅可选已启用模式；不足回补其他已启用来源。</p>
        </FieldGroup>
        <FieldGroup
          caption={t('recommend.trafficCfg.cap.c16', { defaultValue: '插入优先级' })}
          help={<HelpPopover
            title="插入优先级口径"
            ariaLabel="插入优先级说明"
            content={[
              { label: '沿用匹配路径', body: '各来源内部使用匹配路径排序及同分决胜；来源间不混排分数。', tone: 'info' },
              { label: '独立配置', body: '独立配置只影响点击后插入候选，不改变坑位数量。', tone: 'warn' },
            ]}
          />}
        >
          <Fields compact {...props} names={['similarRankMode']} />
        </FieldGroup>
        <div hidden={independent}>
          <SharedRankSummary values={props.values} prefix="rank" title="匹配路径排序" ariaLabel="共用排序规则摘要" />
          <p className="traffic-config__hint">当前沿用匹配路径排序。</p>
        </div>
        <div hidden={!independent}>
          <p className="traffic-config__hint">独立配置仅影响点击后推荐。</p>
          <RankingRule
            {...props}
            prefix="similarRank"
            caption={t('recommend.trafficCfg.cap.c17', { defaultValue: '独立优先级打分' })}
            scenario="独立优先级只作用于点击后插入候选，不影响本广告坑位排序。"
          />
        </div>
      </div>
      {/* 权重数值已退役（改勾选因子）：保持挂载透传存量，历史值不丢。 */}
      <div hidden>
        <Fields compact {...props} names={['similarRankWeightMatch', 'similarRankWeightTraffic', 'similarRankWeightQuality', 'similarRankWeightDistance']} />
      </div>
      {/* 历史优先级/触发范围/跳过点击/排序范围/链式触发已退役：隐藏但保持挂载，历史值不丢。 */}
      <div hidden>
        <Fields compact {...props} names={['generativePriorityMode', 'generativePriorityMode2', 'generativeTriggerScope', 'generativeSkipMerchantCount', 'similarRecPriority', 'similarRankScope', 'similarChainEnabled', 'similarChainDepth', 'similarAnchor', 'similarBlendRatio']} />
      </div>
      {generativeEnabled && props.values.generativeMerchantCount === 2 && (
        <div className="traffic-config__note">第 1 位：{sourceLabelOf(props.values.similarRecSlot1Source)}；第 2 位：{sourceLabelOf(props.values.similarRecSlot2Source)}。仅已购商家，按 ID 去重。</div>
      )}
    </>
  )
}
