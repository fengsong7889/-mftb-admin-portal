/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 一期最小参数表单：全量产品拖拽顺序、同页排位优先级、缺位补位策略。
 *
 * - productOrder 始终是全量产品目录的完整排列；引用时由调用方与实例类型求交集。
 * - slot：同商家归属按坑位序号；product：同商家归属按产品顺序。
 * - 两种排位模式都使用产品顺序决定原池耗尽后的补位链路。
 * 同页唯一、候选资格与算法频控是平台底线，本表单不暴露、也不可关闭。
 */
import { useState } from 'react'
import { Radio, Button, Tag } from 'antd'
import { ArrowUpOutlined, ArrowDownOutlined, HolderOutlined, LockOutlined } from '@ant-design/icons'
import HelpPopover from '@/components/HelpPopover'
import { algoLabel, type PositionPriority, type RefillPolicy } from './ruleTemplates'
import './rulePages.css'

export interface RuleParamsValue {
  productOrder: number[]
  positionPriority: PositionPriority
  refillPolicy: RefillPolicy
}

interface Props {
  value: RuleParamsValue
  onChange: (next: RuleParamsValue) => void
  readOnly?: boolean
}

/** HTML5 原生拖拽 + 上下按钮辅助，不引新依赖。 */
function OrderList({ value, onChange, disabled }: { value: number[]; onChange: (next: number[]) => void; disabled?: boolean }) {
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length) return
    const next = [...value]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    onChange(next)
  }
  return (
    <div className="wf-rule-order">
      {value.map((type, index) => (
        <div
          key={type}
          className={`wf-rule-order__item${dragIndex === index ? ' wf-rule-order__item--dragging' : ''}`}
          draggable={!disabled}
          onDragStart={() => setDragIndex(index)}
          onDragEnd={() => setDragIndex(null)}
          onDragOver={e => { e.preventDefault(); if (dragIndex !== null && dragIndex !== index) { move(dragIndex, index); setDragIndex(index) } }}
        >
          <HolderOutlined className="wf-rule-order__grip" />
          <span className="wf-rule-order__rank">{index + 1}</span>
          <span>{algoLabel(type)}</span>
          <div className="wf-rule-order__moves">
            <Button type="text" size="small" aria-label={`${algoLabel(type)}上移`} disabled={disabled || index === 0} icon={<ArrowUpOutlined />} onClick={() => move(index, index - 1)} />
            <Button type="text" size="small" aria-label={`${algoLabel(type)}下移`} disabled={disabled || index === value.length - 1} icon={<ArrowDownOutlined />} onClick={() => move(index, index + 1)} />
          </div>
        </div>
      ))}
      {value.length === 0 && <span className="wf-rule-order__empty">產品目錄載入失敗，請重新整理頁面</span>}
    </div>
  )
}

export default function RuleParamsForm({ value, onChange, readOnly }: Props) {
  const handleOrderChange = (productOrder: number[]) => onChange({ ...value, productOrder })
  const handlePriorityChange = (positionPriority: PositionPriority) => onChange({ ...value, positionPriority })
  const handleRefillChange = (refillPolicy: RefillPolicy) => onChange({ ...value, refillPolicy })

  return (
    <div className="wf-rule-params">
      <div className="wf-rule-baseline">
        <LockOutlined />
        <span className="wf-rule-baseline__main">同商家同頁唯一：已開啟</span>
        <span className="wf-rule-baseline__sub">底線不可關閉；本頁只配置歸屬順序與缺位補位，不改變坑位位置、池內算法與頻控。</span>
      </div>

      <div className="wf-rule-sub">
        <div className="wf-rule-sub__title">
          廣告產品優先級
          <HelpPopover
            title="廣告產品優先級"
            ariaLabel="廣告產品優先級說明"
            placement="right"
            width={440}
            content={[
              { tone: 'info', label: '全量目錄', body: '規則覆蓋所有可獨立占位的坑位類型與自然流量，不依賴某一條瀑布流，也不能手動增刪產品。' },
              { tone: 'info', label: '交集生效', body: '瀑布流引用時只保留其實際配置且啟用的類型；未配置類型直接過濾，不參與同頁裁決或補位。' },
              { tone: 'warn', label: '兩種用途', body: '選擇「廣告優先級優先」時參與同商家歸屬；兩種排位模式均使用本順序決定原池耗盡後的廣告遞補順序。' },
            ]}
          />
        </div>
        <OrderList value={value.productOrder} onChange={handleOrderChange} disabled={readOnly} />
      </div>

      <div className="wf-rule-sub">
        <div className="wf-rule-sub__title">
          同頁排位優先級
          <HelpPopover
            title="同頁排位優先級"
            ariaLabel="同頁排位優先級說明"
            placement="right"
            width={460}
            content={[
              { tone: 'info', label: '坑位順序優先（默認）', body: '同一商家被多個坑位命中時，保留在邏輯坑位序號最靠前的位置，後續坑位由同池下一名遞補；產品順序僅用於缺位補位。' },
              { tone: 'info', label: '廣告優先級優先', body: '按上方產品順序歸屬商家，同產品內按坑位序號；已選商家從其餘坑位候選中排除，產品順序同時用於缺位補位。' },
              { tone: 'warn', label: '共同邊界', body: '前提是候選實際贏得該位；池內排序、輪詢、隨機算法不變；資格與頻控照常生效。' },
            ]}
          />
        </div>
        <Radio.Group
          value={value.positionPriority}
          disabled={readOnly}
          onChange={e => handlePriorityChange(e.target.value as PositionPriority)}
        >
          <Radio value="slot">坑位順序優先</Radio>
          <Radio value="product">廣告優先級優先</Radio>
        </Radio.Group>
        {value.positionPriority === 'slot' && (
          <Tag className="wf-rule-slot-note" color="default">坑位順序模式僅用於同頁歸屬；本順序仍作為缺位補位順序</Tag>
        )}
      </div>

      <div className="wf-rule-sub">
        <div className="wf-rule-sub__title">
          缺位補位
          <HelpPopover
            title="缺位補位"
            ariaLabel="缺位補位說明"
            placement="right"
            width={480}
            content={[
              { tone: 'info', label: '前置步驟', body: '任何坑位都先嘗試原算法池的下一個合格候選；只有原池耗盡後才使用以下策略。' },
              { tone: 'info', label: '廣告遞補', body: '只從本瀑布流實際配置的匹配類型中，按當前類型之後的產品順序依次嘗試，不循環、不回頭。' },
              { tone: 'warn', label: '自然兜底', body: '自然流量必須由本瀑布流另行配置並啟用；未啟用時自動跳過自然步驟。「僅自然兜底」在無自然來源時不可引用。' },
              { tone: 'warn', label: '共同邊界', body: '補位候選仍須通過資格、頻控、去重與履約校驗；最終無候選時返回短列表／結束，不重複湊滿。' },
            ]}
          />
        </div>
        <Radio.Group
          className="wf-rule-radio-stack"
          value={value.refillPolicy}
          disabled={readOnly}
          onChange={e => handleRefillChange(e.target.value as RefillPolicy)}
        >
          <Radio className="wf-rule-radio-stack__item" value="ad_then_natural">
            <span className="wf-rule-radio-stack__title">廣告遞補後自然兜底</span>
            <span className="wf-rule-radio-stack__desc">原池 → 後續匹配廣告類型 → 自然流量 → 結束</span>
          </Radio>
          <Radio className="wf-rule-radio-stack__item" value="natural_then_ad">
            <span className="wf-rule-radio-stack__title">自然兜底後廣告遞補</span>
            <span className="wf-rule-radio-stack__desc">原池 → 自然流量 → 後續匹配廣告類型 → 結束</span>
          </Radio>
          <Radio className="wf-rule-radio-stack__item" value="ad_only">
            <span className="wf-rule-radio-stack__title">僅廣告遞補</span>
            <span className="wf-rule-radio-stack__desc">原池 → 後續匹配廣告類型 → 結束</span>
          </Radio>
          <Radio className="wf-rule-radio-stack__item" value="natural_only">
            <span className="wf-rule-radio-stack__title">僅自然兜底</span>
            <span className="wf-rule-radio-stack__desc">原池 → 自然流量 → 結束</span>
          </Radio>
        </Radio.Group>
      </div>
    </div>
  )
}
