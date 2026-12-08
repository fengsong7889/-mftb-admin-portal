/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 某条瀑布流的规则引用页（一期）：只选规则、看交集摘要、可解绑。
 *
 * - 无版本、无实例覆写：规则参数一律以规则本身为准；
 * - 只列同业务频道规则；引用时按本瀑布流实际启用类型求交集；
 * - 主摘要只展示匹配类型，未匹配类型不参与裁决或补位；
 * - 选择结果先写入当前瀑布流草稿，瀑布流底部保存后才落正式绑定。
 */
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Select, Space, Tag, message, Modal } from 'antd'
import { ArrowLeftOutlined, SaveOutlined, DisconnectOutlined } from '@ant-design/icons'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { readDraft, getCustomNaturalFlag, setPendingRuleChoice, getPendingRuleChoice } from '../waterfallConfig/waterfallDraft'
import {
  listRules, getRule, getFormalBinding, instanceTypesOf, channelOfDraft,
  ruleBindingIssue, effectiveOrderFor, unmatchedTypesFor, unknownTypesOf, refillTypesFor,
  ruleOrderSummary, positionPriorityLabel, refillPolicyLabel, algoLabel, CHANNEL_LABEL,
} from './ruleTemplates'
import './rulePages.css'

export default function WaterfallRuleBinding() {
  const navigate = useNavigate()
  const [q] = useSearchParams()
  const wfKey = q.get('wfKey') || ''
  const wfName = q.get('wfName') || '當前瀑布流'
  const readOnly = q.get('mode') === 'detail'

  const context = useMemo(() => {
    const draft = wfKey ? readDraft(wfKey) : null
    if (!draft) return null
    const types = instanceTypesOf(draft, getCustomNaturalFlag(wfKey))
    return {
      draft,
      channel: channelOfDraft(draft),
      types,
      unknownTypes: unknownTypesOf(types),
      naturalAvailable: types.includes(AlgorithmType.ORGANIC_TRAFFIC),
    }
  }, [wfKey])

  const formal = wfKey ? getFormalBinding(wfKey) : null
  const pending = wfKey ? getPendingRuleChoice(wfKey) : undefined
  const [ruleId, setRuleId] = useState<string>(
    pending === undefined ? (formal?.ruleId ?? '') : (pending === 'none' ? '' : pending),
  )
  const [dirty, setDirty] = useState(false)

  const selected = ruleId ? getRule(ruleId) : undefined
  const selectedMissing = !!ruleId && !selected
  const selectedIssue = selected && context ? ruleBindingIssue(selected, context.channel, context.types) : null
  const matchedTypes = selected && context ? effectiveOrderFor(selected, context.types) : []
  const unmatchedTypes = selected && context ? unmatchedTypesFor(selected, context.types) : []
  const matchedAdTypes = matchedTypes.filter(type => type !== AlgorithmType.ORGANIC_TRAFFIC)
  const refillChain = selected && context ? refillTypesFor(selected, context.types, matchedAdTypes[0]) : []
  const naturalSkipped = !!selected && !!context && selected.refillPolicy !== 'ad_only' && !context.naturalAvailable

  const options = useMemo(() => {
    if (!context) return []
    const sameChannel = listRules(context.draft.businessType).filter(rule => rule.businessChannel === context.channel)
    if (selected && !sameChannel.some(rule => rule.id === selected.id)) sameChannel.unshift(selected)
    return sameChannel.map(rule => {
      const issue = ruleBindingIssue(rule, context.channel, context.types)
      return {
        value: rule.id,
        label: issue ? `${rule.name}（不可用）` : rule.name,
        disabled: !!issue,
        title: issue ?? undefined,
      }
    })
  }, [context, selected])

  const handleRuleChange = (value: string | undefined) => { setRuleId(value ?? ''); setDirty(true) }

  const handleUnbind = () => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: '解除規則引用？',
      content: '解綁將寫入當前瀑布流的待保存草稿，保存瀑布流後才移除正式引用。',
      okText: '確認解綁', cancelText: '取消',
      onOk: () => { setRuleId(''); setDirty(true) },
    })
  }

  const handleSave = () => {
    if (!wfKey) { message.warning('缺少瀑布流標識，無法保存引用'); return }
    if (!context) { message.warning('無法讀取本瀑布流的坑位配置，請返回編輯頁重進'); return }
    if (ruleId) {
      if (context.unknownTypes.length > 0) {
        message.error(`本瀑布流包含未納入規則目錄的類型：${context.unknownTypes.map(algoLabel).join('、')}`)
        return
      }
      const rule = getRule(ruleId)
      if (!rule) { message.error('規則不存在或已被刪除，請重新選擇'); return }
      const issue = ruleBindingIssue(rule, context.channel, context.types)
      if (issue) { message.error(issue); return }
    }
    if (!setPendingRuleChoice(wfKey, ruleId || 'none')) { message.error('寫入草稿失敗，請返回編輯頁重試'); return }
    message.success(ruleId ? '已選擇規則，返回後請點擊頁面底部保存' : '已解除引用，返回後請點擊頁面底部保存')
    navigateBack()
  }

  const navigateBack = () => {
    const ret = new URLSearchParams()
    if (q.get('retId')) ret.set('id', q.get('retId') as string)
    if (q.get('retLocalId')) ret.set('localId', q.get('retLocalId') as string)
    if (q.get('retBiz')) ret.set('biz', q.get('retBiz') as string)
    if (q.get('retDraftKey')) ret.set('draftKey', q.get('retDraftKey') as string)
    if (readOnly) ret.set('mode', 'detail')
    navigate(`/promotion-slot-config-add?${ret.toString()}`)
  }

  return (
    <div className="content-area">
      <div className="wf-rule-page-header">
        <div className="wf-rule-page-header__bar" />
        <div className="wf-rule-page-header__body">
          <Button type="primary" className="wf-rule-back-button" icon={<ArrowLeftOutlined />} onClick={navigateBack}>返回</Button>
          <div className="wf-rule-page-header__divider" />
          <h2 className="wf-rule-page-header__title">本瀑布流規則引用</h2>
          <Tag color="orange">僅影響：{wfName}</Tag>
          {context && <Tag color="blue">{CHANNEL_LABEL[context.channel]}</Tag>}
        </div>
      </div>

      {!context && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="無法讀取本瀑布流的草稿配置" description="請返回編輯頁重新進入；未選擇規則前不會修改現有引用。" />
      )}

      {context && context.unknownTypes.length > 0 && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message="存在未納入規則目錄的廣告類型"
          description={context.unknownTypes.map(algoLabel).join('、')}
        />
      )}

      {selectedMissing && (
        <Alert type="error" showIcon style={{ marginBottom: 16 }} message="引用規則已失效" description="該規則不存在或已被刪除，請重新選擇或解除引用。" />
      )}

      <div className="wf-rule-card">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(260px, 1fr))', gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>引用規則</div>
            <Select
              value={ruleId || undefined}
              placeholder="未選擇"
              disabled={readOnly || !context || context.unknownTypes.length > 0}
              allowClear
              style={{ width: '100%' }}
              onChange={handleRuleChange}
              options={options}
            />
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>
              僅列同業務頻道規則；不可用項已標記並禁用，當前引用的原因會在下方摘要提示。規則覆蓋全量產品，本瀑布流只取實際配置類型的交集。
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>本瀑布流實際來源類型</div>
            <div style={{ minHeight: 32, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {(context?.types ?? []).length === 0
                ? <span style={{ color: 'var(--text-3)' }}>讀取失敗或尚未配置坑位</span>
                : context!.types.map(type => <Tag key={type}>{algoLabel(type)}</Tag>)}
            </div>
          </div>
        </div>
        {!readOnly && (
          <div style={{ marginTop: 16 }}>
            <Button icon={<DisconnectOutlined />} disabled={!ruleId || !context} onClick={handleUnbind}>解除引用</Button>
          </div>
        )}
      </div>

      {selected && context && (
        <div className="wf-rule-card">
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>規則摘要（交集生效）</div>
          {selectedIssue && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="當前規則不可用" description={selectedIssue} />}
          {naturalSkipped && !selectedIssue && (
            <Alert type="info" showIcon style={{ marginBottom: 12 }} message="自然兜底不可用" description="本瀑布流未啟用自然流量兜底，實際執行時將跳過自然流量步驟。" />
          )}
          <div className="wf-rule-summary-rows">
            <div>
              <span className="wf-rule-summary-label">規則業務頻道</span>
              <span className="wf-rule-summary-value">{CHANNEL_LABEL[selected.businessChannel]}</span>
            </div>
            <div>
              <span className="wf-rule-summary-label">已匹配廣告類型</span>
              <span className="wf-rule-summary-value">{matchedAdTypes.length > 0 ? matchedAdTypes.map(algoLabel).join('、') : '無'}</span>
            </div>
            <div>
              <span className="wf-rule-summary-label">生效產品順序</span>
              <span className="wf-rule-summary-value">{ruleOrderSummary(matchedTypes)}</span>
            </div>
            <div>
              <span className="wf-rule-summary-label">同頁排位優先級</span>
              <span className="wf-rule-summary-value">{positionPriorityLabel(selected.positionPriority)}</span>
            </div>
            {selected.positionPriority === 'slot' && (
              <div>
                <span className="wf-rule-summary-label">產品順序用途</span>
                <span className="wf-rule-summary-value">僅用於缺位補位，不參與同頁歸屬裁決</span>
              </div>
            )}
            <div>
              <span className="wf-rule-summary-label">缺位補位</span>
              <span className="wf-rule-summary-value">{refillPolicyLabel(selected.refillPolicy)}</span>
            </div>
            <div>
              <span className="wf-rule-summary-label">補位鏈路示例</span>
              <span className="wf-rule-summary-value">
                {matchedAdTypes.length > 0
                  ? `${algoLabel(matchedAdTypes[0])}原池耗盡後：${refillChain.length > 0 ? ruleOrderSummary(refillChain) : '結束'}`
                  : '無匹配廣告坑位'}
              </span>
            </div>
          </div>
          {unmatchedTypes.length > 0 && (
            <div className="wf-rule-filtered">
              已過濾未配置類型（不參與裁決與補位）：{unmatchedTypes.map(algoLabel).join('、')}
            </div>
          )}
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 12 }}>
            修改規則參數請到規則列表；本頁只決定引用關係，不覆寫規則內容。
          </div>
        </div>
      )}

      <div className="form-footer">
        <Space>
          <Button onClick={navigateBack}>{readOnly ? '返回' : '取消'}</Button>
          {!readOnly && <Button type="primary" icon={<SaveOutlined />} disabled={!dirty} onClick={handleSave}>保存至草稿並返回</Button>}
        </Space>
      </div>
    </div>
  )
}
