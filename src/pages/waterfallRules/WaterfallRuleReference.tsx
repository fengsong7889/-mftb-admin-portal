/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 瀑布流编辑页内的规则引用行（一期）：一行状态 + 一个入口。
 * 优先展示草稿里的待保存选择，其次才是正式绑定；无绑定时显示「未選擇」。
 * 业务频道不匹配时明确提示需重新设置，不隐式回退默认规则。
 */
import { Button, Tag } from 'antd'
import { getPendingRuleChoice } from '../waterfallConfig/waterfallDraft'
import { getRule, getFormalBinding, CHANNEL_LABEL, type RuleBusinessChannel } from './ruleTemplates'
import './rulePages.css'

interface Props {
  wfKey: string
  channel: RuleBusinessChannel
  /** 点击「設置／查看」时由宿主写入完整草稿后再跳转规则引用页 */
  onOpen: () => void
  readOnly?: boolean
}

export default function WaterfallRuleReference({ wfKey, channel, onOpen, readOnly }: Props) {
  const pending = getPendingRuleChoice(wfKey)
  const resolvedRuleId = pending === undefined ? (getFormalBinding(wfKey)?.ruleId ?? '') : (pending === 'none' ? '' : pending)
  const rule = resolvedRuleId ? getRule(resolvedRuleId) : undefined
  const missing = !!resolvedRuleId && !rule
  const channelMismatch = !!rule && rule.businessChannel !== channel
  const label = rule ? `${rule.name}（${CHANNEL_LABEL[rule.businessChannel]}）` : (missing ? '規則已失效' : '未選擇')

  return (
    <div className="wf-rule-ref">
      <span className="wf-rule-ref__label">目前引用規則</span>
      <span className={`wf-rule-ref__value${rule ? '' : ' wf-rule-ref__value--pending'}`}>{label}</span>
      {pending !== undefined && <Tag className="wf-rule-ref__badge" color="orange">待保存</Tag>}
      {missing && <Tag className="wf-rule-ref__badge" color="red">失效</Tag>}
      {channelMismatch && <Tag className="wf-rule-ref__badge" color="red">頻道不匹配</Tag>}
      <span className="wf-rule-ref__spacer" />
      <Button size="small" type="link" onClick={onOpen}>{readOnly ? '查看' : channelMismatch ? '重新設置' : '設置'}</Button>
      <span className="wf-rule-ref__hint">同商家同頁唯一與算法頻控由平台保障；規則引用只決定本瀑布流的歸屬順序與缺位補位。</span>
    </div>
  )
}
