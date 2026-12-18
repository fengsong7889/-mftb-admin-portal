/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Button, Form, InputNumber, Segmented, Tag, message, type FormInstance } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import ScoreRow from '../AlgorithmForm/ScoreRow'
import { REGION_KEYS, REGION_LABELS, type RegionKey } from '../organicTrafficConfig'
import {
  PRODUCT_SCORE_LIMIT, PRODUCT_SALES_LIMIT, PRODUCT_SALES_MAX_TIERS,
  type ProductSalesBand, type ProductSalesBalanceConfig, type NewProductSupportConfig, type ProductAfterSalesConfig,
} from './productScoreConfig'

interface PanelProps<T> {
  config: T
  readOnly?: boolean
  onSave: (next: T) => void | Promise<void>
}

interface PanelState<T> {
  form: FormInstance<T>
  isEditing: boolean
  saving: boolean
  handleEdit: () => void
  handleCancel: () => void
  handleSave: () => Promise<void>
}

/** 编辑与保存只操作页面草稿；前端校验负责 UX，正式计分与安全校验由服务端完成。 */
function useProductPanel<T extends object>({ config, readOnly = false, onSave }: PanelProps<T>): PanelState<T> {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<T>()
  const handleEdit = () => {
    form.resetFields()
    // setFieldsValue 接收递归部分类型，setFieldValue 按字段回填保持完整配置类型。
    form.setFieldsValue(structuredClone(config) as Parameters<FormInstance<T>['setFieldsValue']>[0])
    setEditing(true)
  }
  const handleCancel = () => { form.resetFields(); setEditing(false) }
  const handleSave = async () => {
    if (readOnly || saving) return
    let next: T
    try { next = await form.validateFields() } catch {
      const errors = form.getFieldsError().flatMap(field => field.errors)
      message.warning(errors.join('；') || '請補齊配置後再保存')
      return
    }
    setSaving(true)
    try { await onSave(next); setEditing(false) } catch {
      // 父级负责保存错误提示，本面板不重复弹出。
    } finally { setSaving(false) }
  }
  return { form, isEditing: editing && !readOnly, saving, handleEdit, handleCancel, handleSave }
}

/** 三种商品面板复用门店计分的工具条、模块卡片和底部操作样式。 */
function ProductPanelFrame<T extends object>({ config, state, readOnly, title, tag, children }: {
  config: T
  state: PanelState<T>
  readOnly?: boolean
  title: string
  tag: string
  children: ReactNode
}) {
  return <section aria-label={title}>
    <div className="organic-score-toolbar">
      <Tag color="purple">{tag}</Tag>
      {!state.isEditing && !readOnly && <span style={{ marginLeft: 'auto', display: 'inline-flex' }}>
        <Button aria-label={`編輯${title}`} size="small" icon={<EditOutlined />} onClick={state.handleEdit}
          style={{ borderRadius: 6, borderColor: 'var(--brand)', color: 'var(--brand)', fontSize: 12, height: 28 }}>編輯</Button>
      </span>}
    </div>
    {/* 父页面已有 Form，禁止生成嵌套的 HTML form。 */}
    <Form form={state.form} component={false} layout="vertical" initialValues={config} disabled={!state.isEditing}>
      {children}
    </Form>
    {state.isEditing && <div className="organic-score-toolbar" style={{ paddingTop: 12, borderTop: '1px dashed var(--border-3)', marginBottom: 0, justifyContent: 'center' }}>
      <div className="organic-score-edit-actions">
        <Button size="small" onClick={state.handleCancel}>取消</Button>
        <Button size="small" type="primary" icon={<SaveOutlined />} loading={state.saving} onClick={() => { void state.handleSave() }}>保存</Button>
      </div>
    </div>}
  </section>
}

/** 严格小于门槛；门槛递增、分值不递增，命中一个档位即停止。 */
function validateSalesBands(region: RegionKey, bands?: ProductSalesBand[]): Promise<void> {
  const label = REGION_LABELS[region]
  const invalid = (text: string) => Promise.reject(new Error(`${label}：${text}`))
  if (!bands?.length || bands.length > PRODUCT_SALES_MAX_TIERS) return invalid(`需配置 1～${PRODUCT_SALES_MAX_TIERS} 個銷量檔位`)
  for (const [index, band] of bands.entries()) {
    if (band.maxSales == null || !Number.isInteger(band.maxSales) || band.maxSales < 1 || band.maxSales > PRODUCT_SALES_LIMIT) {
      return invalid(`第 ${index + 1} 檔銷量門檻需為 1～${PRODUCT_SALES_LIMIT} 的整數`)
    }
    if (band.score == null || !Number.isInteger(band.score) || band.score < 0 || band.score > PRODUCT_SCORE_LIMIT) {
      return invalid(`第 ${index + 1} 檔加分需為 0～${PRODUCT_SCORE_LIMIT} 的整數`)
    }
    const previous = bands[index - 1]
    if (previous && previous.maxSales != null && band.maxSales <= previous.maxSales) return invalid(`第 ${index + 1} 檔銷量門檻必須大於前一檔`)
    if (previous && previous.score != null && band.score > previous.score) return invalid(`第 ${index + 1} 檔加分不得高於前一檔，銷量越高加分越少或持平`)
  }
  return Promise.resolve()
}

export function ProductSalesBalancePanel(props: PanelProps<ProductSalesBalanceConfig>) {
  const { config, readOnly } = props
  const state = useProductPanel(props)
  const [region, setRegion] = useState<RegionKey>('MACAU')
  const draft: ProductSalesBalanceConfig['regions'] | undefined = Form.useWatch('regions', state.form)
  return <ProductPanelFrame config={config} state={state} readOnly={readOnly} title="商品流量均衡" tag="銷量口徑 · 梯度固定加分">
    <AlgorithmSection title="統計口徑" tone="info" readOnly={readOnly}
      extra={<HelpPopover title="商品銷量統計口徑" ariaLabel="商品銷量統計口徑" content={[
        { tone: 'info', body: '按商品統計過去 N 天的有效銷售份數，不按門店核銷份數，不把同一商品銷量分攤到適用門店。' },
        { tone: 'warn', body: '未支付、已取消、已退款、測試及已識別異常交易不計入；數據未回傳不能當作真實 0 銷量領取最高檔加分。' },
      ]} />}>
      {state.isEditing ? <div className="algorithm-form__row" style={{ flexWrap: 'wrap' }}>
        <span style={{ minWidth: 96, textAlign: 'right' }}>統計週期</span>
        <Form.Item name="statDays" style={{ marginBottom: 0 }} rules={[{ required: true, type: 'integer', min: 1, max: 365, message: '統計週期需為 1～365 天的整數' }]}>
          <InputNumber aria-label="商品銷量統計天數" min={1} max={365} precision={0} suffix="天" style={{ width: 130 }} />
        </Form.Item>
        <span style={{ minWidth: 96, textAlign: 'right' }}>更新間隔</span>
        <Form.Item name="refreshMinutes" style={{ marginBottom: 0 }} rules={[{ required: true, type: 'integer', min: 1, max: 1440, message: '更新間隔需為 1～1440 分鐘的整數' }]}>
          <InputNumber aria-label="商品銷量更新間隔" min={1} max={1440} precision={0} suffix="分鐘" style={{ width: 130 }} />
        </Form.Item>
      </div> : <div className="organic-score-panel algorithm-form__row">
        <span>統計週期：過去 {config.statDays} 天</span><span>更新間隔：每 {config.refreshMinutes} 分鐘</span>
      </div>}
      <div className="organic-score-note">按商品有效銷量計分；核銷量、展示月銷量與商品庫存不替代本項統計數據。</div>
    </AlgorithmSection>
    <AlgorithmSection title="區域銷量梯度" tone="advanced" readOnly={readOnly}
      extra={<HelpPopover title="銷量梯度與邊界" ariaLabel="銷量梯度與邊界" content={[
        { tone: 'info', body: '銷量小於門檻即得該檔固定加分，等於門檻時進入下一檔；命中一檔即停、不累加，超過或等於末檔門檻不加分。' },
        { tone: 'neutral', body: '沿用門店的澳門／氹仔兩套配置外觀，但銷量門檻獨立配置，不沿用門店核銷門檻。' },
      ]} />}>
      <Segmented aria-label="商品銷量梯度區域" disabled={false} value={region}
        options={REGION_KEYS.map(key => ({ value: key, label: REGION_LABELS[key] }))}
        onChange={value => setRegion(value as RegionKey)} style={{ marginBottom: 16 }} />
      {/* 两个区域都挂载，保存时不会漏掉当前未展示的区域。 */}
      {REGION_KEYS.map(key => {
        const bands = state.isEditing ? draft?.[key] ?? config.regions[key] : config.regions[key]
        const last = bands[bands.length - 1]?.maxSales
        const tail = last == null ? '末檔門檻未配置' : `銷量 ≥ ${last} 份`
        return <div key={key} hidden={region !== key}>
          {state.isEditing ? <Form.List name={['regions', key]} rules={[{ validator: (_, value: ProductSalesBand[] | undefined) => validateSalesBands(key, value) }]}>
            {(fields, { add, remove }, { errors }) => <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {fields.map((field, index) => {
                  const previous = bands[index - 1]?.maxSales
                  const lower = index === 0 ? '0' : previous == null ? '前檔門檻' : String(previous)
                  return <div key={field.key} className="organic-score-edit-tier" style={{ flexWrap: 'wrap' }}>
                    <span className="organic-score-edit-tier__label">第 {index + 1} 檔：{lower} ≤ 銷量 &lt;</span>
                    <Form.Item name={[field.name, 'maxSales']} style={{ marginBottom: 0 }}>
                      <InputNumber aria-label={`${REGION_LABELS[key]}第 ${index + 1} 檔銷量門檻`} min={1} max={PRODUCT_SALES_LIMIT} precision={0} suffix="份" placeholder="待配置門檻" style={{ width: 150 }} />
                    </Form.Item>
                    <span>固定加分</span>
                    <Form.Item name={[field.name, 'score']} style={{ marginBottom: 0 }}>
                      <InputNumber aria-label={`${REGION_LABELS[key]}第 ${index + 1} 檔銷量加分`} min={0} max={PRODUCT_SCORE_LIMIT} precision={0} suffix="分" style={{ width: 130 }} />
                    </Form.Item>
                    <Button aria-label={`${REGION_LABELS[key]}刪除第 ${index + 1} 檔銷量梯度`} type="text" size="small" danger icon={<DeleteOutlined />} disabled={fields.length <= 1} onClick={() => remove(field.name)} />
                  </div>
                })}
                <div className="algorithm-form__row">
                  <Button type="dashed" icon={<PlusOutlined />} disabled={fields.length >= PRODUCT_SALES_MAX_TIERS}
                    onClick={() => add({ maxSales: null, score: bands[bands.length - 1]?.score ?? 0 })}>新增梯度</Button>
                </div>
              </div>
              <Form.ErrorList errors={errors} />
            </>}
          </Form.List> : <div className="organic-score-panel organic-score-list">
            {bands.map((band, index) => {
              const previous = bands[index - 1]?.maxSales
              const ready = band.maxSales != null && band.score != null && (index === 0 || previous != null)
              const lower = index === 0 ? 0 : previous
              return <ScoreRow key={index} index={index} label={ready ? `${lower} ≤ 銷量 < ${band.maxSales} 份` : `第 ${index + 1} 檔：銷量門檻未配置`}
                score={band.score ?? 0} enabled={ready} hint={ready ? undefined : '補齊銷量門檻與分值後，本檔才參與計分'} />
            })}
          </div>}
          <div className="organic-score-panel"><ScoreRow label={tail} score={0} hint="兜底檔不加分" /></div>
        </div>
      })}
      <div className="organic-score-note">銷量門檻嚴格遞增，加分非負且不遞增；兩個區域均配置完成後才能保存。</div>
    </AlgorithmSection>
  </ProductPanelFrame>
}

export function NewProductSupportPanel(props: PanelProps<NewProductSupportConfig>) {
  const { config, readOnly } = props
  const state = useProductPanel(props)
  const ready = config.score != null
  return <ProductPanelFrame config={config} state={state} readOnly={readOnly} title="新品扶持" tag="新品標識 · 固定加分">
    <AlgorithmSection title="新品扶持配置" tone="advanced" readOnly={readOnly}>
      {state.isEditing ? <div className="algorithm-form__row" style={{ flexWrap: 'wrap' }}>
        <span style={{ minWidth: 96, textAlign: 'right' }}>有新品標識</span>
        <span>固定加分</span>
        <Form.Item name="score" style={{ marginBottom: 0 }} rules={[{ required: true, type: 'integer', min: 0, max: PRODUCT_SCORE_LIMIT, message: `新品加分需為 0～${PRODUCT_SCORE_LIMIT} 的整數` }]}>
          <InputNumber aria-label="新品扶持加分" min={0} max={PRODUCT_SCORE_LIMIT} precision={0} suffix="分" placeholder="配置分數" style={{ width: 130 }} />
        </Form.Item>
      </div> : <div className="organic-score-panel">
        <ScoreRow label="有新品標識" score={config.score ?? 0} enabled={ready} hint={ready ? undefined : '分值未配置，不參與計分'} />
      </div>}
      <div className="organic-score-note">有新品標識即得固定加分，無新品標識不加分；新品標識沿用用戶端既有規則，由業務系統統一判定，本頁不另設扶持天數。</div>
    </AlgorithmSection>
  </ProductPanelFrame>
}

const AFTER_SALES_FIELDS: Array<{ key: keyof ProductAfterSalesConfig; label: string }> = [
  { key: 'nonRefundableScore', label: '不支持退款' },
  { key: 'flexibleRefundScore', label: '隨時退過期退' },
]

export function ProductAfterSalesPanel(props: PanelProps<ProductAfterSalesConfig>) {
  const { config, readOnly } = props
  const state = useProductPanel(props)
  return <ProductPanelFrame config={config} state={state} readOnly={readOnly} title="售後保障" tag="售後政策 · 固定加分">
    <AlgorithmSection title="售後保障配分" tone="info" readOnly={readOnly}>
      {state.isEditing ? <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {AFTER_SALES_FIELDS.map(field => <div key={field.key} className="organic-score-edit-tier">
          <span className="organic-score-edit-tier__label">{field.label}</span><span>固定加分</span>
          <Form.Item name={field.key} style={{ marginBottom: 0 }} rules={[{ required: true, type: 'integer', min: 0, max: PRODUCT_SCORE_LIMIT, message: `${field.label}加分需為 0～${PRODUCT_SCORE_LIMIT} 的整數` }]}>
            <InputNumber aria-label={`${field.label}加分`} min={0} max={PRODUCT_SCORE_LIMIT} precision={0} suffix="分" placeholder="配置分數" style={{ width: 130 }} />
          </Form.Item>
        </div>)}
      </div> : <div className="organic-score-panel organic-score-list">
        {AFTER_SALES_FIELDS.map(field => <ScoreRow key={field.key} label={field.label} score={config[field.key] ?? 0}
          enabled={config[field.key] != null} hint={config[field.key] == null ? '本檔未配置，不參與計分' : undefined} />)}
      </div>}
      <div className="organic-score-note">按商品實際退款政策命中一檔，不累加；政策未知或未匹配時不加分。本頁只設定計分分值，不修改商品退款政策，也不限制用戶的退款權利。</div>
    </AlgorithmSection>
  </ProductPanelFrame>
}
