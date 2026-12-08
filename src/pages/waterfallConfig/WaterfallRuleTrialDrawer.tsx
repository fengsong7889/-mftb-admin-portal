/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Drawer, Radio, Tabs } from 'antd'
import { ArrowRightOutlined, CheckCircleOutlined, InfoCircleOutlined } from '@ant-design/icons'
import { RULE_EXAMPLES, type ExampleOutcome, type RuleExampleGroup, type RulePreviewScope } from './waterfallRuleExamples'

const OUTCOME_LABEL: Record<ExampleOutcome, string> = {
  selected: '原池選中', refill: '同池遞補', natural: '自然補位', empty: '不展示空位',
}

interface Props {
  open: boolean
  onClose: () => void
  scope: RulePreviewScope
  contextLabel: string
}

/** 每组只切换固定案例，详情模式也可阅读，不修改父表单或草稿。 */
function ExampleGroup({ group }: { group: RuleExampleGroup }) {
  const [caseKey, setCaseKey] = useState(group.cases[0].key)
  const example = group.cases.find(item => item.key === caseKey) ?? group.cases[0]
  const handleReset = () => setCaseKey(group.cases[0].key)

  return (
    <div className="wf-rule-trial__group">
      <div className="wf-rule-trial__controls">
        <Radio.Group
          aria-label={`${group.title}案例`}
          value={caseKey}
          onChange={event => setCaseKey(event.target.value)}
          optionType="button"
          buttonStyle="solid"
          options={group.cases.map(item => ({ value: item.key, label: item.label }))}
        />
        {group.cases.length > 1 && <Button size="small" onClick={handleReset}>重置樣例</Button>}
      </div>
      <div className="wf-rule-trial__premise">
        <span className="wf-rule-trial__eyebrow">樣例前提</span>
        <p>{example.premise}</p>
        <span className="wf-rule-trial__muted">S1／R1／T1 等均為虛構算法標識，不是本瀑布流的真實配置。</span>
      </div>
      <div className="wf-rule-trial__allocation">
        <strong>分配次序</strong>
        <span>{example.allocation}</span>
      </div>
      <section aria-label="樣例結果" className="wf-rule-trial__results" aria-live="polite">
        <div className="wf-rule-trial__heading">
          <h3>按展示位置查看結果</h3>
          <span>只列出參與本例的邏輯坑位</span>
        </div>
        <ol className="wf-rule-trial__rows">
          {example.rows.map(row => (
            <li key={row.position} className={`wf-rule-trial__row wf-rule-trial__row--${row.outcome}`}>
              <div className="wf-rule-trial__slot">
                <span className="wf-rule-trial__position">第 {row.position} 位</span>
                <strong>{row.algorithm}</strong>
                <span className="wf-rule-trial__muted">原配置來源</span>
              </div>
              <div className="wf-rule-trial__decision">
                <div className="wf-rule-trial__candidate">
                  <span>候選次序</span><strong>{row.candidates}</strong>
                </div>
                <p>{row.reason}</p>
              </div>
              <div className="wf-rule-trial__winner">
                <span className={`wf-rule-trial__outcome wf-rule-trial__outcome--${row.outcome}`}>{OUTCOME_LABEL[row.outcome]}</span>
                <strong>{row.merchant ? `商家 ${row.merchant}` : '無合格候選'}</strong>
                <span>實際來源：{row.source}</span>
              </div>
            </li>
          ))}
        </ol>
        {example.attached && (
          <div className="wf-rule-trial__attachment">
            <InfoCircleOutlined aria-hidden="true" />
            <div><strong>附著權益，不額外占位</strong><p>{example.attached}</p></div>
          </div>
        )}
        <div className="wf-rule-trial__conclusion">
          <CheckCircleOutlined aria-hidden="true" />
          <div><strong>本例結論</strong><p>{example.conclusion}</p></div>
        </div>
        <div className="wf-rule-trial__accounting">
          <strong>計量邊界</strong>
          <p>{example.accounting}</p>
        </div>
      </section>
    </div>
  )
}

export default function WaterfallRuleTrialDrawer({ open, onClose, scope, contextLabel }: Props) {
  const { t } = useTranslation()
  const examples = RULE_EXAMPLES[scope]
  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="min(1120px, calc(100vw - 32px))"
      destroyOnClose
      title={<div className="wf-rule-trial__title"><span>去重與補位 · 規則試算</span><small>{contextLabel} · 固定樣例</small></div>}
      footer={<Button onClick={onClose}>{t('common:close')}</Button>}
    >
      <div className="wf-rule-trial">
        <Alert
          type="info"
          showIcon
          message="固定樣例演示 · 非真實投放結果"
          description="以下候選、次序及結果均已預設，僅用於解釋規則。不讀取真實商家或訂單、不寫入草稿、不計曝光、不扣量；切換案例不會變更當前策略。"
        />
        <div className="wf-rule-trial__guardrail">
          <span>資格與頻控</span><ArrowRightOutlined aria-hidden="true" />
          <span>本次瀏覽去重</span><ArrowRightOutlined aria-hidden="true" />
          <span>來源分配</span><ArrowRightOutlined aria-hidden="true" />
          <span>{scope === 'custom' ? '清單內結果' : '統一補位'}</span>
        </div>
        <Tabs
          key={scope}
          defaultActiveKey={examples[0].key}
          items={examples.map(group => ({ key: group.key, label: group.title, children: <ExampleGroup group={group} /> }))}
        />
        <p className="wf-rule-trial__footnote">
          相同頁面重試應保留相同投放身份；返回不等於可見曝光。按天／餐段／格子計時的權益，不因本例去重自動順延或退款。
        </p>
      </div>
    </Drawer>
  )
}
