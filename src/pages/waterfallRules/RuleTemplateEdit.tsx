/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 去重与排序规则 · 编辑页（一期最小集）。
 *
 * 基本信息：名称 / 业务频道 / 状态；参数为全量产品顺序、同页排位、缺位补位。
 * 不再读取参照瀑布流；规则始终覆盖全量产品目录，引用时按实例交集生效。
 * 业务频道由入口 Tab 限定，创建后不可切换。
 * 阶段1：仅写浏览器本地存储，不代表在线执行已接入。
 */
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Form, Input, Radio, Select, Space, message, Modal } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, PartitionOutlined } from '@ant-design/icons'
import type { WaterfallBusinessType } from '@mftb/contracts/waterfallTypes'
import RuleParamsForm from './RuleParamsForm'
import {
  getRule, saveRule, ruleReferenceCount,
  DEFAULT_PRODUCT_ORDER, expandProductOrder, isFullProductOrder,
  allowedChannelsForTab, businessTypeForChannel, CHANNEL_LABEL, BUSINESS_LABEL,
  type RuleBusinessChannel, type PositionPriority, type RefillPolicy,
} from './ruleTemplates'
import './rulePages.css'

export default function RuleTemplateEdit() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const id = searchParams.get('id') || ''
  const modeParam = searchParams.get('mode') || ''
  const bizParam = searchParams.get('biz')
  const isNew = !id || modeParam === 'new'
  const existing = isNew ? undefined : getRule(id)

  const validBizParam = bizParam === 'delivery' || bizParam === 'groupBuy' ? bizParam : null
  const biz: WaterfallBusinessType | null = validBizParam ?? existing?.businessType ?? null
  const allowedChannels = biz ? allowedChannelsForTab(biz) : []
  const bizMismatch = !!existing && !!validBizParam && existing.businessType !== validBizParam
  const channelMismatch = !!existing && !!biz && !allowedChannels.includes(existing.businessChannel)

  const [name, setName] = useState(existing?.name ?? '')
  const [businessChannel, setBusinessChannel] = useState<RuleBusinessChannel>(
    existing?.businessChannel ?? (biz === 'groupBuy' ? 'groupBuy' : 'food'),
  )
  const [status, setStatus] = useState<1 | 2>(existing?.status ?? 1)
  const [productOrder, setProductOrder] = useState<number[]>(
    existing?.productOrder ? expandProductOrder(existing.productOrder) : [...DEFAULT_PRODUCT_ORDER],
  )
  const [positionPriority, setPositionPriority] = useState<PositionPriority>(existing?.positionPriority ?? 'slot')
  const [refillPolicy, setRefillPolicy] = useState<RefillPolicy>(existing?.refillPolicy ?? 'ad_then_natural')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  const validate = (): string | null => {
    if (!name.trim()) return '請填寫規則名稱'
    if (!biz) return '缺少業務線上下文，請從瀑布流策略列表進入。'
    if (!allowedChannels.includes(businessChannel)) return '所選業務頻道不在當前入口 Tab 允許範圍內。'
    if (existing && businessChannel !== existing.businessChannel && ruleReferenceCount(existing.id) > 0) {
      return '該規則仍有瀑布流引用，請先解除引用後再調整業務頻道。'
    }
    if (!isFullProductOrder(productOrder)) return '廣告產品優先級必須包含完整產品目錄。'
    return null
  }

  const doSave = async () => {
    const result = saveRule({
      id: existing?.id ?? '',
      name: name.trim(),
      businessChannel,
      businessType: businessTypeForChannel(businessChannel),
      productOrder,
      positionPriority,
      refillPolicy,
      status,
      migrationPending: false,
    })
    if (!result.ok) { message.error(result.error ?? '保存失敗'); return }
    setDirty(false)
    message.success('規則已保存到本地（階段1演示，未接後端）')
    navigate(`/promotion-slot-config-rules?biz=${businessTypeForChannel(businessChannel)}`)
  }

  const handleSave = () => {
    const err = validate()
    if (err) { message.warning(err); return }
    setSaving(true)
    const used = existing ? ruleReferenceCount(existing.id) : 0
    if (used > 0) {
      Modal.confirm({
        className: 'custom-confirm-modal',
        icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
        title: '保存並影響現有引用？',
        content: `該規則正被 ${used} 個本地瀑布流策略引用，保存後這些引用將使用新參數（不產生後端或線上改動）。若新策略與某瀑布流的自然兜底等配置不相容，該引用會顯示不可用。`,
        okText: '確認保存', cancelText: '返回修改',
        onOk: async () => { await doSave(); setSaving(false) },
        onCancel: () => setSaving(false),
      })
      return
    }
    void doSave().then(() => setSaving(false))
  }

  const handleBack = () => {
    const backBiz = biz ?? existing?.businessType
    if (dirty) {
      Modal.confirm({
        className: 'custom-confirm-modal',
        icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
        title: '放棄未保存的修改？', content: '返回將丟棄本次對規則的調整。',
        okText: '放棄並返回', cancelText: '繼續編輯', okButtonProps: { danger: true },
        onOk: () => navigate(backBiz ? `/promotion-slot-config-rules?biz=${backBiz}` : '/promotion-slot-config'),
      })
    } else navigate(backBiz ? `/promotion-slot-config-rules?biz=${backBiz}` : '/promotion-slot-config')
  }

  const cardTitle = (icon: React.ReactNode, iconBg: string, title: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
      <div style={{ width: 28, height: 28, borderRadius: 6, background: iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{title}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border-2)', marginLeft: 8 }} />
    </div>
  )

  if (bizMismatch || channelMismatch) {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message="業務線或業務頻道與入口不一致" description={`該規則屬於「${CHANNEL_LABEL[existing?.businessChannel ?? businessChannel]}」，請從對應 Tab 進入規則列表。`} />
        <div style={{ marginTop: 16 }}><Button onClick={() => navigate(`/promotion-slot-config-rules?biz=${existing?.businessType ?? biz ?? 'delivery'}`)}>返回規則列表</Button></div>
      </div>
    )
  }

  if (!isNew && !existing) {
    return (
      <div className="content-area">
        <Alert type="error" showIcon message="規則不存在或已被刪除" description="請返回規則列表重新選擇。" />
        <div style={{ marginTop: 16 }}><Button onClick={() => navigate(`/promotion-slot-config-rules?biz=${biz ?? 'delivery'}`)}>返回規則列表</Button></div>
      </div>
    )
  }

  if (isNew && !biz) {
    return (
      <div className="content-area">
        <Alert type="warning" showIcon message="缺少業務線上下文" description="請從瀑布流策略列表的外賣到家／團購到店 Tab 進入後再新增規則。" />
        <div style={{ marginTop: 16 }}><Button onClick={() => navigate('/promotion-slot-config')}>返回瀑布流策略</Button></div>
      </div>
    )
  }

  return (
    <div className="content-area">
      <div className="wf-rule-page-header">
        <div className="wf-rule-page-header__bar" />
        <div className="wf-rule-page-header__body">
          <Button type="primary" className="wf-rule-back-button" icon={<ArrowLeftOutlined />} onClick={handleBack}>返回</Button>
          <div className="wf-rule-page-header__divider" />
          <h2 className="wf-rule-page-header__title">{isNew ? '新增去重與排序規則' : '編輯去重與排序規則'}</h2>
          {biz && <span className="wf-rule-page-header__meta">{BUSINESS_LABEL[biz]}</span>}
        </div>
      </div>

      {existing?.migrationPending && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="舊規則待確認"
          description="該規則由舊本地數據遷移而來，業務頻道或產品順序尚未確認。請核對下方頻道與參數後保存，保存前不可被新的瀑布流引用。"
        />
      )}

      <div className="wf-rule-card">
        {cardTitle(<PartitionOutlined style={{ fontSize: 14, color: 'var(--info)' }} />, 'var(--info-soft)', '基本信息')}
        <Form layout="vertical">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 16 }}>
            <Form.Item label="規則名稱" required>
              <Input value={name} maxLength={60} placeholder="例如：小商圈規則" onChange={e => { setName(e.target.value); setDirty(true) }} />
            </Form.Item>
            <Form.Item label="適用業務頻道" extra={isNew ? '外賣到家 Tab 可選美食外賣／超市百貨；團購到店 Tab 固定為團購到店' : existing?.migrationPending ? '舊規則尚未確認頻道，可在當前 Tab 允許範圍內糾正後保存' : '規則建立後業務頻道不可切換'}>
              <Select
                value={businessChannel}
                disabled={(!isNew && !existing?.migrationPending) || allowedChannels.length <= 1}
                onChange={value => { setBusinessChannel(value as RuleBusinessChannel); setDirty(true) }}
                options={allowedChannels.map(channel => ({ value: channel, label: CHANNEL_LABEL[channel] }))}
              />
            </Form.Item>
            <Form.Item label="狀態">
              <Radio.Group value={status} onChange={e => { setStatus(e.target.value as 1 | 2); setDirty(true) }}>
                <Radio.Button value={1}>啟用</Radio.Button>
                <Radio.Button value={2}>停用</Radio.Button>
              </Radio.Group>
            </Form.Item>
          </div>
        </Form>
      </div>

      <div className="wf-rule-card">
        {cardTitle(<PartitionOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, 'var(--warning-soft)', '去重與排序參數')}
        <RuleParamsForm
          value={{ productOrder, positionPriority, refillPolicy }}
          onChange={next => {
            setProductOrder(next.productOrder)
            setPositionPriority(next.positionPriority)
            setRefillPolicy(next.refillPolicy)
            setDirty(true)
          }}
        />
      </div>

      <div className="form-footer">
        <Space>
          <Button onClick={handleBack}>取消</Button>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleSave}>保存</Button>
        </Space>
      </div>
    </div>
  )
}
