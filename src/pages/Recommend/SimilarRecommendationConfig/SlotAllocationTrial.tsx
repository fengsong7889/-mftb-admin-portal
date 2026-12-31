/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Button, Checkbox, Select, Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import { Num, TrialModal, TrialTrigger } from '../TrafficAlgorithmConfig/trialCalc'
import { useDocTrialLabel } from '../AlgorithmForm/panelSlot'
import { TrafficMath } from '../TrafficAlgorithmConfig/TrafficMath'
import type { HelpSection } from '@/components/HelpPopover'
import {
  PAID_TRIAL_BINDING, SOURCE_OPTIONS, buildSourcePools, normalizeSlotFallbackOrder, simulatePreview, sourceLabelFor,
  type PrototypeValues, type Source,
} from './prototype'

type LocalOverrides = Partial<Pick<PrototypeValues, 'count' | 'slot1' | 'slot2' | 'slotFallbackOrder' | 'threshold' | 'userThreshold'>>

/** 取数方式文案：说明这一位是命中优先来源，还是经候补链取得。 */
const REASON_TEXT: Record<string, string> = {
  slot1: '第 1 位優先來源命中',
  slot2: '第 2 位優先來源命中',
  slot2Fallback: '第 2 位優先來源取不到 → 經候補鏈回補',
  fill: '仍有空位 → 按候補鏈順序補位',
}

/** 推薦數量試算：左栏公式与口径，右栏参数、按位取数代入与结果。
 *  位次语义与投流点击后推荐共用 allocateSlots 单一真源；本页为硬插入，不受瀑布流坑位约束。
 *  弹层内调整仅供比较、不回写表单；缺口保留，不复制商家、不放宽准入、不用自然流凑数。 */
export default function SlotAllocationTrial({ values, doc, sections }: { values: PrototypeValues; doc?: ReactNode; sections?: readonly HelpSection[] }) {
  const { t } = useTranslation()
  const label = useDocTrialLabel()
  const product = values.targetType === 2
  const [open, setOpen] = useState(false)
  const [local, setLocal] = useState<LocalOverrides>({})
  if (!open) {
    return <TrialTrigger aria={t('recommend.similar.trial.slotAria', { defaultValue: '推薦數量試算' })} label={label}
      onClick={() => { setLocal({}); setOpen(true) }} />
  }
  const patch = (next: LocalOverrides) => setLocal(current => ({ ...current, ...next }))
  const sourceOptions = SOURCE_OPTIONS.filter(option => values.modes.includes(option.value))
  const order = normalizeSlotFallbackOrder(local.slotFallbackOrder ?? values.slotFallbackOrder ?? [], values.modes)
  // 候选范围固定为仅投流商家：表单「商家召回範圍」已锁定该口径，不存在自然推荐商家可选。
  const binding = PAID_TRIAL_BINDING
  // 名称不属于参数协议：空名称时补占位，避免校验把试算挡在名称上（与瀑布流绑定页同口径）。
  const merged: PrototypeValues = { ...values, ...local, slotFallbackOrder: order, name: values.name || '試算' }
  const result = simulatePreview(merged, binding)
  const { pools } = buildSourcePools(merged, binding)
  const labelOf = (source: string) => sourceLabelFor(source as Source, values.targetType)
  const toggleOrder = (source: string, checked: boolean) =>
    patch({ slotFallbackOrder: checked ? [...order, source] : order.filter(item => item !== source) })
  const moveOrder = (source: string, delta: number) => {
    const index = order.indexOf(source)
    const target = index + delta
    if (index < 0 || target < 0 || target >= order.length) return
    const next = [...order]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    patch({ slotFallbackOrder: next })
  }
  return <TrialModal open={open} onClose={() => setOpen(false)} title="推薦數量試算 · 按位取數與候補鏈" width="min(1160px, calc(100vw - 48px))" doc={doc} sections={sections}>
    <div className="traffic-trial__grid">
      <div className="traffic-trial__col">
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">① 推薦數量公式</div>
          <TrafficMath latex={'L=\\min\\left(2,\\ N_{\\text{req}}\\right),\\qquad k=\\min\\left(L,\\ \\left|\\bigcup_{s\\in S}\\mathrm{Pool}_{s}\\right|\\right)'} />
          <p className="traffic-trial__note">L 為本輪可插入上限；N_req 為配置的每次推薦商家數（1 或 2）；k 為各來源去重後實際可取到的候選數；缺口 L − k 保留。</p>
          <p className="traffic-trial__note">硬插入：點擊商家返回瀑布流即插入推薦商家，不受瀑布流坑位數約束。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">② 取數順序</div>
          <p className="traffic-trial__note">① 第 1 位取第 1 位優先來源；② 第 2 位取第 2 位優先來源，取不到按候補鏈回補（跳過已試過的來源）；③ 仍有空位按候補鏈順序補位；④ 跨位按商家 ID 去重，被點擊商家自身不重複推薦。</p>
          <p className="traffic-trial__note">各來源在來源內排序，來源間不把 CF 與商家相似度混成同一個排行榜。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">③ 缺口與兜底</div>
          <p className="traffic-trial__note">候補鏈取不到時保留缺口：不複製商家補滿、不放寬准入、不用自然流湊數。</p>
          <p className="traffic-trial__note">缺口交回瀑布流，由瀑布流自身的自然流量兜底排布——那不是本算法用自然流插入，本算法本輪不計曝光、不計費。</p>
          <p className="traffic-trial__note">不用自然流湊數 ≠ 候選池不能有自然商家：候選範圍由瀑布流綁定決定。</p>
        </div>
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">④ 來源特性</div>
          <p className="traffic-trial__note">同類目不產生相似度（匹配分記 0），只按類目碼精確比對；類目匹配層級當前僅作配置真源，試算按錨點類目精確匹配。</p>
          <p className="traffic-trial__note">樣例為匿名教學資料，僅模擬選取，不執行真實插入、曝光或扣量。</p>
        </div>
      </div>

      <div className="traffic-trial__col">
        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">參數</div>
          <div className="traffic-trial__fields">
            <Num label="推薦數量 N_req" value={merged.count} min={1} max={2} unit={product ? '個' : '家'} onChange={value => patch({ count: value === 2 ? 2 : 1 })} />
            <label className="traffic-trial__field"><span>第 1 位優先來源</span>
              <Select size="small" aria-label="第 1 位優先來源" style={{ width: 150 }} value={merged.slot1} options={sourceOptions.map(o => ({ value: o.value, label: labelOf(o.value) }))} onChange={value => patch({ slot1: value })} />
            </label>
            <label className="traffic-trial__field"><span>第 2 位優先來源</span>
              <Select size="small" aria-label="第 2 位優先來源" style={{ width: 150 }} value={merged.slot2} disabled={merged.count !== 2} options={sourceOptions.map(o => ({ value: o.value, label: labelOf(o.value) }))} onChange={value => patch({ slot2: value })} />
            </label>
            {merged.modes.includes('merchantSimilar') && <Num label={product ? '商品相似度門檻' : '商家相似度門檻'} value={merged.threshold} min={1} max={100} unit="%" onChange={value => patch({ threshold: value })} />}
            {merged.modes.includes('userSimilar') && <Num label="相似用戶門檻" value={merged.userThreshold} min={1} max={100} unit="%" onChange={value => patch({ userThreshold: value })} />}
            {/* 候选范围固定为仅投流商家：召回锁定口径，不提供自然推荐选项。 */}
            <Button size="small" onClick={() => setLocal({})}>還原配置參數</Button>
          </div>
          <p className="traffic-trial__note">候選範圍固定為「僅投流商家」（與表單「商家召回範圍」鎖定口徑一致）：自然商家與余量耗盡商家不進入本算法候選池。</p>
          <div className="traffic-trial__module-title">候補鏈（可勾選與排序；全部取消＝不回補）</div>
          <div className="traffic-trial__rows">
            {sourceOptions.map(option => {
              const checked = order.includes(option.value)
              const index = order.indexOf(option.value)
              return <div className="traffic-trial__row" key={option.value}>
                <span>{checked ? `候補 ${index + 1}` : '—'}</span>
                <Checkbox checked={checked} onChange={event => toggleOrder(option.value, event.target.checked)}>{labelOf(option.value)}</Checkbox>
                <Button size="small" type="text" disabled={!checked || index <= 0} aria-label={`${labelOf(option.value)}上移`} onClick={() => moveOrder(option.value, -1)}>上移</Button>
                <Button size="small" type="text" disabled={!checked || index >= order.length - 1} aria-label={`${labelOf(option.value)}下移`} onClick={() => moveOrder(option.value, 1)}>下移</Button>
              </div>
            })}
            {order.length === 0 && <p className="traffic-trial__note">候補鏈為空：某位優先來源取不到時不回補，缺口直接保留。</p>}
          </div>
          <p className="traffic-trial__note">以上調整僅對本次試算有效，關閉不保存，也不修改算法正式配置。</p>
        </div>

        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">① 各來源候選池（來源內排序）</div>
          {values.modes.map(source => {
            const items = pools.get(source) ?? []
            return <div className="traffic-trial__rows" key={source}>
              <div className="traffic-trial__row"><strong>{labelOf(source)}</strong><span>共 {items.length} {product ? '個' : '家'}</span></div>
              {items.map(item => <div className="traffic-trial__row" key={item.id}>
                <span>{item.name}</span>
                <span>{item.similarity === null ? '同類目補充，無相似度（匹配分記 0）' : `${source === 'userSimilar' ? 'CF' : product ? '商品相似度' : '商家相似度'} ${(item.similarity * 100).toFixed(2)}%`}</span>
                <span>排序值 {item.score.toFixed(4)}</span>
              </div>)}
              {items.length === 0 && <p className="traffic-trial__note">本來源無合格候選。</p>}
            </div>
          })}
        </div>

        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">② 代入與結果</div>
          <div className="traffic-trial__formula">L = min(2, N_req = {merged.count}) = {Math.min(2, merged.count)}</div>
          <div className="traffic-trial__rows">
            {result.picks.map(pick => <div className="traffic-trial__row" key={pick.position}>
              <Tag color="processing">#{pick.position}</Tag>
              <strong>{pick.item.name}</strong>
              <Tag>{labelOf(pick.source)}</Tag>
              <span>{pick.preferred ? `該位優先＝${labelOf(pick.preferred)}` : '該位無優先來源可取'}；{REASON_TEXT[pick.reason] ?? pick.reason}</span>
            </div>)}
            {result.picks.length === 0 && <p className="traffic-trial__note">本輪沒有可取到的候選：不插入，保留原列表。</p>}
          </div>
          <div className="traffic-trial__result">
            <span>k = {result.picks.length} {product ? '個' : '家'}（配置 {merged.count} {product ? '個' : '家'}）</span>
            <span>缺口 L − k = {result.shortfall} {product ? '個' : '家'}</span>
            <Tag color={result.shortfall === 0 ? 'success' : 'warning'}>{result.shortfall === 0 ? '名額填滿' : '缺口保留，不湊數'}</Tag>
          </div>
          <p className="traffic-trial__note">缺口不複製商家補滿，也不放寬准入去拉自然流湊數。</p>
        </div>

        <div className="traffic-trial__module">
          <div className="traffic-trial__module-title">③ 未入選原因</div>
          {result.reasons.length === 0 ? <p className="traffic-trial__note">本輪無額外排除原因。</p>
            : result.reasons.map((reason, index) => <p className="traffic-trial__note" key={index}>{reason}</p>)}
        </div>
      </div>
    </div>
  </TrialModal>
}
