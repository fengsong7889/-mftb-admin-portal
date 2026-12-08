/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 去重规则第一阶段：只读规则摘要及固定案例，不增加保存字段或真实执行逻辑。
 * 正式产品属性、频控与混排必须由服务端裁决；这里的分类仅用于说明方案。
 * 临时文案风险为暂不随语言切换，第二阶段由本模块实施者统一补齐多语言及验证，接入前完成。
 */
import { useState } from 'react'
import { Alert, Button, Collapse, Tag } from 'antd'
import { ExperimentOutlined, LockOutlined, PartitionOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import type { WaterfallContentType, WaterfallDisplayCategoryMode } from '@mftb/contracts/waterfallTypes'
import HelpPopover from '@/components/HelpPopover'
import WaterfallRuleTrialDrawer from './WaterfallRuleTrialDrawer'
import type { RulePreviewScope } from './waterfallRuleExamples'
import './WaterfallRulesPanel.css'

interface Props {
  scope: RulePreviewScope
  contentType: WaterfallContentType
  displayMode: WaterfallDisplayCategoryMode
  contextLabel: string
  readOnly: boolean
  naturalAlgoId?: string
  naturalAlgoName?: string
}

const SOURCE_STEPS = [
  { key: 'paid', title: '付費占位', text: '無敵星星、盤活、投流、時段推薦' },
  { key: 'support', title: '扶持占位', text: '新店、品牌商家（KA）、聯盟' },
  { key: 'strategy', title: '非付費策略', text: '合法的策略占位來源' },
  { key: 'natural', title: '自然補位', text: '全部原生來源完成後統一補空' },
]
const CONTENT_STEPS = [
  { key: 'paid', title: '同維度星星', text: '只使用本頻道兼容的算法坑位' },
  { key: 'natural', title: '同維度自然補位', text: '遵守已選分類與全部去重約束' },
]
const CUSTOM_STEPS = [
  { key: 'strategy', title: '固定清單', text: '只處理清單內門店／商品' },
  { key: 'natural', title: '去重後返回', text: '不引入清單外內容，無結果即結束' },
]

export default function WaterfallRulesPanel({
  scope, contentType, displayMode, contextLabel, readOnly, naturalAlgoId, naturalAlgoName,
}: Props) {
  const [trialOpen, setTrialOpen] = useState(false)
  const custom = scope === 'custom'
  const steps = custom ? CUSTOM_STEPS : scope === 'content' ? CONTENT_STEPS : SOURCE_STEPS
  const handleOpenTrial = () => setTrialOpen(true)
  const handleCloseTrial = () => setTrialOpen(false)

  return (
    <>
      <div className={`wf-rules${readOnly ? ' wf-rules--readonly' : ''}`}>
        <div className="wf-rules__header">
          <span className="wf-rules__icon"><PartitionOutlined aria-hidden="true" /></span>
          <h3>去重與補位規則</h3>
          <Tag>方案預覽 v1</Tag>
          <div className="wf-rules__divider" />
          <Button icon={<ExperimentOutlined />} onClick={handleOpenTrial}>規則試算</Button>
        </div>
        <p className="wf-rules__notice">
          <LockOutlined aria-hidden="true" />
          <span>平台預設方案 · 尚未接入執行。本區僅供界面確認，不隨頁面保存下發。</span>
        </p>
        <div className="wf-rules__flow-heading">
          <strong>{custom ? '清單處理邊界' : '來源分配順序'}</strong>
          <span>{contextLabel}</span>
          {!custom && (
            <HelpPopover
              title="分配先後與展示位置"
              ariaLabel="分配先後與展示位置說明"
              placement="bottomLeft"
              content="先分配來源，不代表把結果搬到頁面頂部。同一層內按坑位序號，池內沿用原排序、輪詢或穩定隨機；只排除已選中的商家，不排除整個召回池。"
            >
              <Button type="text" size="small" aria-label="分配先後與展示位置說明" icon={<QuestionCircleOutlined />} />
            </HelpPopover>
          )}
        </div>
        <ol className="wf-rules__flow" aria-label={custom ? '清單處理順序' : '來源分配順序'}>
          {steps.map((step, index) => (
            <li key={step.key} className={`wf-rules__step wf-rules__step--${step.key}`}>
              <span className="wf-rules__step-index">{String(index + 1).padStart(2, '0')}</span>
              <div><strong>{step.title}</strong><p>{step.text}</p></div>
            </li>
          ))}
        </ol>
        <dl className="wf-rules__summary">
          <div>
            <dt>同商家去重</dt>
            <dd>按履約門店唯一</dd>
            <small>{contentType === 'product' ? '同店不同商品也不重複占位' : '不加廣告類型，不合併同集團不同門店'}</small>
          </div>
          <div>
            <dt>跨頁處理</dt>
            <dd>本次瀏覽不重複</dd>
            <small>換產品不豁免；新 session 不清零頻控</small>
          </div>
          <div>
            <dt>{custom ? '候選不足' : '空位處理'}</dt>
            <dd>{custom ? '清單內處理 → 短列表／結束' : '同池遞補 → 自然補位 → 結束'}</dd>
            <small>{custom ? '啟用自然排序也不召回清單外內容' : '不自動擴距，不跨付費產品補位'}</small>
          </div>
        </dl>
        {!custom && (
          <div className="wf-rules__reference">
            <span>自然兜底引用</span>
            {naturalAlgoId ? <strong>{naturalAlgoName || naturalAlgoId}{naturalAlgoName && <code>{naturalAlgoId}</code>}</strong> : <span className="wf-rules__muted">尚未選擇，沿用上方配置</span>}
            <small>只讀回顯，不另設一份算法選擇</small>
          </div>
        )}
        {scope === 'food' ? (
          <Alert
            type="warning"
            showIcon
            message="投流達限：本輪所有來源排除該商家，包含扶持與自然流量。"
            description="計數仍按適用算法實例獨立；只失去某產品資格（如投流包耗盡）不等於全源封禁。頻控窗口與次數繼續在算法配置內維護，本區不重複設定。"
          />
        ) : (
          <Alert
            type="info"
            showIcon
            message={custom ? '自訂模式不參與付費／扶持坑位競爭。' : '僅展示當前頻道及門店／商品維度兼容的來源。'}
            description={custom
              ? '只對固定清單執行資格與去重約束；不配置算法廣告坑位、不以清單外自然商家補空。'
              : displayMode === 'category'
                ? '星星與自然候選均須屬於已選展示分類；不因補位引入分類外商家，也不開放其他廣告類型。'
                : '使用對應業務線、展示維度的星星與自然算法；規則試算不代表新增跨類型投放能力。'}
          />
        )}
        <Collapse
          ghost
          size="small"
          className="wf-rules__details"
          items={[{
            key: 'boundaries',
            label: custom ? '查看身份、會話與保存邊界' : '查看產品屬性與進階邊界',
            children: (
              <div className="wf-rules__detail-body">
                {!custom && scope === 'food' && (
                  <div className="wf-rules__products">
                    <div><strong>可售占位產品</strong><p>無敵星星、盤活復甦、投流、時段推薦</p><small>有效權益＋合法坑位才參與付費層。</small></div>
                    <div><strong>扶持權益／身份</strong><p>新店、品牌商家（KA）、聯盟</p><small>不因商家買過其他廣告而變成付費來源。</small></div>
                    <div><strong>非售付費策略</strong><p>猜你喜歡、自然流量、全域相似策略</p><small>相似策略合法返回付費候選時，仍帶真實商業權益及執行實例。</small></div>
                    <div><strong>附著展示權益</strong><p>金字招牌、人氣皮膚</p><small>附著在唯一卡片上，不新增卡片、不重複核銷多筆占位曝光。</small></div>
                  </div>
                )}
                <ul className="wf-rules__boundaries">
                  <li>去重鍵是規範化商家身份，不是「商家＋廣告類型」；商品須有可信的所屬門店映射。</li>
                  <li>會話建議：30 分鐘無活動失效、最長 2 小時。過期後明確刷新列表，不以清空歷史後繼續追加來繞過去重。</li>
                  {!custom && <li>先完成全部原生來源，再統一自然補位；不為尚未請求的後頁保留商家。</li>}
                  {!custom && <li>第一版不開放價格／時長／CTR 競爭分、任意來源調序、跨產品補位或間隔 N 頁重現。</li>}
                  <li>本區不是已保存的規則快照；正式規則版本、會話狀態、曝光回流與後端混排將在界面確認後接入。</li>
                </ul>
              </div>
            ),
          }]}
        />
      </div>
      <WaterfallRuleTrialDrawer open={trialOpen} onClose={handleCloseTrial} scope={scope} contextLabel={contextLabel} />
    </>
  )
}
