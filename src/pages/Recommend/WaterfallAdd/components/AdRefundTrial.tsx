/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState, type ReactNode } from 'react'
import { Alert, Button, Checkbox, InputNumber, Radio, Tag } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { TrialModal, TrialTrigger } from '../../TrafficAlgorithmConfig/trialCalc'
import type { AdRefundConfigCardProps, RefundAdPreset } from './AdRefundConfigCard'
import type { CancelFeeRule } from './shared'

type Props = Pick<AdRefundConfigCardProps, 'preset' | 'refundEnabled' | 'preStartRules' | 'policy' | 'hasDiscount' | 'giftCashValue'>
type TrialPhase = 'before' | 'during'

interface TrialInput {
  quantity: number
  consumed: number
  gifted: number
  unitPrice: number
  dealPercent: number
  keepPercent: number
  hoursUntilStart: number
  giftValid: boolean
}

function defaultInput(preset: RefundAdPreset, hasDiscount: boolean, before = false): TrialInput {
  const traffic = preset === 'traffic'
  const supportsGift = ['revive', 'hot', 'signboard', 'traffic'].includes(preset)
  return {
    quantity: traffic ? 10000 : 10,
    consumed: before ? 0 : traffic ? 5000 : 5,
    gifted: supportsGift ? (traffic ? 3000 : preset === 'hot' ? 5 : 3) : 0,
    unitPrice: traffic ? 0.2 : preset === 'hot' ? 20 : 100,
    dealPercent: hasDiscount ? 80 : 100,
    keepPercent: hasDiscount && !traffic ? 90 : 100,
    hoursUntilStart: before ? 48 : -24,
    giftValid: true,
  }
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
const money = (value: number) => value.toFixed(2)

const HOURS_PER_DAY = 24

/** 必须先判定未起投；只匹配正数剩余时长，不能用日历零天侵入推广中扣费。 */
function feePercent(rules: CancelFeeRule[], hoursUntilStart: number): number {
  if (hoursUntilStart <= 0) return 0
  return Math.min(100, Math.max(0, [...rules].sort((a, b) => a.maxDays - b.maxDays)
    .find(rule => rule.maxDays >= 1 && hoursUntilStart <= rule.maxDays * HOURS_PER_DAY)?.feePercent ?? 0))
}

function TrialNumber({ label, value, onChange, min = 0, max = 10000000, unit, precision = 0 }: {
  label: string; value: number; onChange: (value: number) => void
  min?: number; max?: number; unit?: string; precision?: number
}) {
  return <div className="ad-refund-trial__field">
    <span>{label}</span>
    <InputNumber size="middle" aria-label={label} value={value} min={min} max={max}
      precision={precision} addonAfter={unit} style={{ width: '100%' }}
      onChange={value => onChange(value ?? 0)} />
  </div>
}

function TrialBody({ preset, refundEnabled, preStartRules = [], policy, hasDiscount = false, giftCashValue }: Props) {
  const traffic = preset === 'traffic'
  const hot = preset === 'hot'
  const slot = preset === 'star' || preset === 'timeslot'
  const supportsGift = ['revive', 'hot', 'signboard', 'traffic'].includes(preset)
  const quantityDiscount = hasDiscount && !traffic
  const unit = traffic ? '次曝光' : slot ? '個時段' : '天'
  const [input, setInput] = useState(() => defaultInput(preset, hasDiscount, !policy.inProgressRefundEnabled))
  const update = (patch: Partial<TrialInput>) => setInput(prev => ({ ...prev, ...patch }))
  // 时间是唯一阶段来源：退款时间 < 起投时间为推广前，等于起投时间即为推广中。
  const hasStarted = input.hoursUntilStart <= 0
  const phase: TrialPhase = hasStarted ? 'during' : 'before'
  const handlePhaseChange = (next: TrialPhase) => {
    if (next === 'before') update({ hoursUntilStart: HOURS_PER_DAY * 2, consumed: 0 })
    else update({ hoursUntilStart: -HOURS_PER_DAY })
  }
  // 投流未起投或零消耗免手续费；排期零曝光不代表未交付，不据此回退阶段。
  const before = !hasStarted || (traffic && input.consumed === 0)
  const consumed = before ? 0 : input.consumed
  const gifted = supportsGift ? input.gifted : 0
  const paidQuantity = input.quantity - gifted
  const remaining = input.quantity - consumed
  const dealRate = quantityDiscount ? input.dealPercent / 100 : 1
  // 人气商家使用实时传入的赠送价值；0 表示沿用现有未启用现金上限的规则。
  const coverGiftDay = (price: number) => giftCashValue != null && giftCashValue > 0
    ? Math.min(price, giftCashValue) : price
  const dealDayPrice = round2(input.unitPrice * dealRate)
  const dealGiftCover = coverGiftDay(dealDayPrice)
  const supplementPerDay = round2(dealDayPrice - dealGiftCover)
  const paidAmount = hot
    ? round2(input.quantity * dealDayPrice - gifted * dealGiftCover)
    : round2(input.unitPrice * paidQuantity * dealRate)

  // 人气商家先投全额付费日，随后每个赠送日仍可能需要现金补差；其他广告保留全额赠送模型。
  const paidUsed = Math.min(consumed, paidQuantity)
  const giftUsed = Math.max(0, consumed - paidQuantity)
  const unusedGift = Math.max(0, gifted - giftUsed)
  const dealUsedValue = hot
    ? round2(paidUsed * dealDayPrice + giftUsed * supplementPerDay)
    : round2(input.unitPrice * paidUsed * dealRate)
  const recalc = !before && quantityDiscount && (hot ? consumed > 0 : paidQuantity > 0)
  const keepDayPrice = recalc ? round2(input.unitPrice * input.keepPercent / 100) : dealDayPrice
  const keepGiftCover = coverGiftDay(keepDayPrice)
  const rawUsedValue = hot
    ? round2(paidUsed * keepDayPrice + giftUsed * (keepDayPrice - keepGiftCover))
    : recalc ? round2(input.unitPrice * paidUsed * input.keepPercent / 100) : dealUsedValue
  const usedValue = Math.min(paidAmount, rawUsedValue)
  const adjustment = Math.max(0, round2(rawUsedValue - dealUsedValue))
  // 赠送＋补差日的未消耗现金也可退，不能因全额付费日已用完而直接将本金清零。
  const base = before ? paidAmount : !hot && paidUsed >= paidQuantity ? 0 : Math.max(0, round2(paidAmount - usedValue))

  let invalid = ''
  if (!Number.isInteger(input.quantity) || input.quantity < 1) invalid = '購買數量必須為正整數。'
  else if (!Number.isInteger(gifted) || gifted < 0 || gifted > input.quantity) invalid = '贈送抵扣量須為整數且不能超過購買量。'
  else if (!before && (!Number.isInteger(consumed) || consumed < 0 || consumed > input.quantity)) invalid = '已消耗量須為整數且不能超過購買量。'
  else if (input.unitPrice < 0 || !Number.isFinite(input.unitPrice)) invalid = '基礎成交單價須為有效非負金額。'
  else if (hot && gifted > 0 && (giftCashValue == null || !Number.isFinite(giftCashValue) || giftCashValue < 0)) invalid = '請先取得有效的贈送天數現金價值，再進行混合支付試算。'
  else if (quantityDiscount && (!Number.isFinite(input.dealPercent) || input.dealPercent < 0 || input.dealPercent > 100)) invalid = '數量優惠折扣須介於 0% 與 100%。'
  else if (recalc && (!Number.isFinite(input.keepPercent) || input.keepPercent < input.dealPercent || input.keepPercent > 100)) invalid = '保留量折扣不能比原單數量優惠更低，且不能超過 100%。'
  else if (!Number.isFinite(input.hoursUntilStart)) invalid = '距首次投放開始的時間須為有效數值。'
  else if (!hasStarted && input.consumed !== 0) invalid = '尚未起投時不能存在已消耗量。'
  else if (!before && (!Number.isFinite(policy.inProgressFeePercent) || policy.inProgressFeePercent < 0 || policy.inProgressFeePercent > 100)) invalid = '推廣中扣費比例須介於 0% 與 100%。'
  else if (before && !traffic && preStartRules.some(rule => !Number.isInteger(rule.maxDays) || rule.maxDays < 1 || !Number.isFinite(rule.feePercent) || rule.feePercent < 0 || rule.feePercent > 100)) invalid = '推廣前梯度至少為 1 天，請修正原 0 天檔或無效扣費比例。'
  else if (before && !traffic && new Set(preStartRules.map(rule => rule.maxDays)).size !== preStartRules.length) invalid = '推廣前梯度的天數不能重複，請先修正。'
  else if (!before && policy.inProgressCutoffType === 'MIN_REMAIN_UNITS' && (!Number.isInteger(policy.minRemainUnits) || policy.minRemainUnits < 1)) invalid = '剩餘量門檻須為正整數。'

  let blocked = ''
  if (!refundEnabled) blocked = '當前配置不允許商家主動退款。'
  else if (remaining <= 0) blocked = '沒有未投放的剩餘量，不能申請退款。'
  else if (!before) {
    if (!policy.inProgressRefundEnabled) blocked = '當前僅允許推廣前取消，開始投放後不可退。'
    else if (policy.inProgressCutoffType === 'MIN_REMAIN_UNITS' && remaining < policy.minRemainUnits) {
      blocked = `剩餘 ${remaining}${unit}，未達至少 ${policy.minRemainUnits}${unit}的門檻。`
    }
  }

  // 先判定阶段，再选择唯一标准。推广中决不调用推广前梯度匹配。
  const rate = before ? traffic ? 0 : feePercent(preStartRules, input.hoursUntilStart) : policy.inProgressFeePercent
  const fee = round2(Math.min(base, base * rate / 100))
  const refund = round2(Math.max(0, Math.min(paidAmount, base - fee)))
  const giftRestore = input.giftValid && !invalid && !blocked ? unusedGift : 0
  const feeRuleDesc = traffic ? '未起投／0 消耗取消免手續費'
    : '僅未起投且剩餘時間為正時匹配梯度，1 天內為 24 小時內，整單同一比例；超出最大時長免手續費'

  const module = (title: string, children: ReactNode) => <section className="ad-refund-trial__module">
    <h3>{title}</h3>{children}
  </section>
  const step = (text: string) => <div className="ad-refund-trial__formula">{text}</div>

  return <div className="ad-refund-trial">
    <div className="ad-refund-trial__notice" role="note">
      按當前退款配置代入試算，不修改定價、不發起退款、不影響推廣金或贈送餘額。金額為 MOP 示意；
      採同價、單次終止模型，未含多商品部分保留、歷史退款與多贈送批次；折扣為手動代入參數，不自動讀取當前定價。
      真實訂單以服務端成交快照結算為準。
    </div>
    <div className="ad-refund-trial__grid">
      <div className="ad-refund-trial__column">
        {module('當前配置摘要（1 准入 → 2 扣費 → 3 口徑）', <>
          <p><b>1. 退款准入：</b>{!refundEnabled ? '不允許商家主動退款' : policy.inProgressRefundEnabled ? '推廣前與推廣中均可退' : '僅推廣前可退'}。</p>
          <p>先比較退款時間與首次開始時間：開始前只匹配取消梯度，到達或超過開始時間只使用推廣中標準。
            {traffic ? '投流未起投／0 消耗仍免手續費。' : '已消耗部分不退；僅有日期的日計費廣告以當日 00:00 為界，時段廣告以首個時段開始時間為界。'}
          </p>
          {refundEnabled && policy.inProgressRefundEnabled && policy.inProgressCutoffType !== 'NONE' && (
            <p>推廣中截止條件：
              剩餘量 ≥ {policy.minRemainUnits}{unit}
            </p>
          )}
          <p><b>2. 推廣前扣費：</b>{feeRuleDesc}。</p>
          {policy.inProgressRefundEnabled && <p><b>推廣中扣費：</b>未消耗付費本金扣 {policy.inProgressFeePercent}%，不匹配推廣前梯度。</p>}
          {!traffic && <div className="ad-refund-trial__tiers">
            <strong>推廣前取消梯度：尚未起投、距首次開始時間</strong>
            {preStartRules.length ? [...preStartRules].sort((a, b) => a.maxDays - b.maxDays).map(rule => (
              <div key={rule.id}>{rule.maxDays < 1 ? '無效 0 天檔，請修正' : `起投前 ${rule.maxDays} 天內（${rule.maxDays * HOURS_PER_DAY} 小時內）`}：扣 {rule.feePercent}%</div>
            )) : <p>未設定梯度，免手續費。</p>}
            <p>升序匹配首條，整單同一比例；超出最大天數扣費 0%。</p>
          </div>}
          <p><b>3. 購買量優惠：</b>{quantityDiscount ? '保留基礎成交單價，固定重算保留購買量的數量優惠，退款最低為 0，不倒追補款。' : '按基礎成交單價計算，不涉及數量優惠重算。'}</p>
          {supportsGift && <p>{hot
            // 2026-12-28 停用「現金價值上限」：人气商家侧统一按 1 天赠送额度抵 1 天购买天数。
            // 恢复时可把下方行换回 “先消耗全額付費日，後消耗贈送＋補差日。每份贈送價值 ${giftCashValue ?? '尚未取得'} MOP／天...” 的旧文案。
            ? '先消耗全額付費日，後消耗贈送抵扣日（1 天抵 1 天，已停用「現金價值上限」）。單日抵扣＝該日折後價；贈送不集中兌換成小數天數。'
            : '混合支付固定先付費、後贈送'}；未消耗贈送按原有效期回補，不按比例均攤、不折現。</p>}
        </>)}
        {module('計算公式', <>
          {step(hot ? '全額付費日 = 購買總天數 − 使用贈送天數；其餘為贈送＋補差日' : '付費量 = 購買總量 − 贈送抵扣量')}
          {hot ? <>
            {/* 2026-12-28 停用現金價值：單日抵扣不再取 min(折後價, 現金價值)，而固定为 “该日折后价 × 1”。 */}
            {step('單日抵扣 = 該日折後價 × 1（已停用「現金價值上限」）')}
            {step('實付 = 總天數 × 折後日價 − 贈送天數 × 單日抵扣')}
            {step('已耗全額付費日 = min(已推天數, 全額付費日)；已耗贈送日 = max(0, 已推天數 − 全額付費日)')}
            {step('已耗推廣金 = 已耗全額付費日 × 重算日價 + 已耗贈送日 × (重算日價 − 重算抵扣)')}
            {step('可退本金 = max(0, 實付 − 已耗推廣金)；包含未投放贈送日的現金補差')}
          </> : <>
            {step('實付 = 基礎成交單價 × 付費量 × 原單數量優惠折扣')}
            {step('已耗付費量 = min(已消耗量, 付費量)；已耗贈送量 = max(0, 已消耗量 − 付費量)')}
            {step('已耗付費價值 = 基礎成交單價 × 已耗付費量 × 保留購買量折扣（無數量優惠時為 100%）')}
            {step('可退付費本金 = max(0, 實付 − 已耗付費價值)；付費量耗盡則為 0')}
          </>}
          {step('實退 = 可退付費本金 × (100% − 本次扣費比例)')}
          {supportsGift && step('未消耗贈送 = 贈送抵扣量 − 已耗贈送量；原批次有效才回補')}
        </>)}
      </div>
      <div className="ad-refund-trial__column">
        {module('場景與參數輸入', <>
          <div className="ad-refund-trial__actions">
            <Radio.Group size="middle" value={phase} onChange={event => handlePhaseChange(event.target.value)} buttonStyle="solid">
              <Radio.Button value="before">推廣前取消（0 消耗）</Radio.Button>
              <Radio.Button value="during">推廣中退款</Radio.Button>
            </Radio.Group>
            <Button icon={<ReloadOutlined />} onClick={() => setInput(defaultInput(preset, hasDiscount, !policy.inProgressRefundEnabled))}>重置參數</Button>
            <Button onClick={() => update({ hoursUntilStart: 12, consumed: 0 })}>起投前 12 小時</Button>
            <Button onClick={() => update({ hoursUntilStart: 0, consumed: 0 })}>剛到起投時間</Button>
            {hot ? <>
              <Button onClick={() => setInput({ ...defaultInput(preset, false), unitPrice: 10, dealPercent: 100, keepPercent: 100 })}>經典 10／天</Button>
              <Button onClick={() => setInput({ ...defaultInput(preset, false), unitPrice: 20, dealPercent: 100, keepPercent: 100 })}>旗艦 20／天</Button>
            </> : supportsGift && <Button onClick={() => {
              setInput({ ...defaultInput(preset, false), dealPercent: 100, keepPercent: 100 })
            }}>7 付費＋3 贈送示例{traffic ? '（千次）' : ''}</Button>}
          </div>
          <div className="ad-refund-trial__fields">
            <TrialNumber label="購買總數量" value={input.quantity} min={1} max={traffic ? 10000000 : 1000} unit={unit} onChange={quantity => update({ quantity })} />
            <TrialNumber label="基礎成交單價（數量優惠前）" value={input.unitPrice} precision={traffic ? 4 : 2} unit="MOP" onChange={unitPrice => update({ unitPrice })} />
            {supportsGift && <TrialNumber label="贈送抵扣數量" value={input.gifted} max={input.quantity} unit={unit} onChange={gifted => update({ gifted })} />}
            {phase === 'during' && <TrialNumber label={traffic ? '已消耗曝光' : '已消耗計費數量'} value={input.consumed} max={input.quantity} unit={unit} onChange={consumed => update({ consumed })} />}
            <TrialNumber label="距首次投放開始時間" value={input.hoursUntilStart}
              min={-999 * HOURS_PER_DAY} max={999 * HOURS_PER_DAY} precision={2} unit="小時"
              onChange={hoursUntilStart => update({ hoursUntilStart, ...(hoursUntilStart >= 0 ? { consumed: 0 } : {}) })} />
            {quantityDiscount && <TrialNumber label="原單購買量優惠折扣" value={input.dealPercent} max={100} precision={2} unit="%" onChange={dealPercent => update({ dealPercent })} />}
            {recalc && <TrialNumber label="保留購買量優惠折扣" value={input.keepPercent} max={100} precision={2} unit="%" onChange={keepPercent => update({ keepPercent })} />}
          </div>
          <p>剩餘小時為正＝尚未起投；0＝剛開始，負數＝已開始。開始後不再匹配推廣前的任何天數梯度。</p>
          <p>{hot
            // 2026-12-28 停用现金价值折算：不再从销售策略取 giftCashValue，上层固定传 0。
            ? '已停用「現金價值」折算：每份贈送抵扣對應一個推廣日的折後價 × 1，舆购买天数等量，无每日补差。'
            : '基礎成交單價包含已承諾的日／時段優惠，不恢復原掛牌價。無數量優惠時，付費成本＝實付 ÷ 付費量；贈送單獨計數，不分攤付費成本。'}</p>
          {quantityDiscount && <p>80% 表示 8 折。請按假設原成交梯度填寫保留購買量折扣（只重算數量優惠），不回寫定價，也不自動決定贈送是否計入折扣門檻。</p>}
          {supportsGift && <Checkbox checked={input.giftValid} onChange={event => update({ giftValid: event.target.checked })}>假設原贈送批次尚未過期</Checkbox>}
        </>)}
        {module('代入計算與退款結果', <>
          {invalid ? <Alert type="error" showIcon message={invalid} /> : <>
            {step(`階段判定：${hasStarted ? '已到首次起投時間，屬於推廣中' : `距首次起投還有 ${input.hoursUntilStart} 小時，屬於推廣前`} → ${before ? traffic ? '投流未起投／0 消耗，免手續費' : '只匹配推廣前取消梯度' : `只使用推廣中 ${policy.inProgressFeePercent}% 扣費標準`}`)}
            {hot ? <>
              {step(`① 折後日價 ${money(dealDayPrice)} × ${input.quantity} 天 − ${gifted} 份贈送 × 抵扣 ${money(dealGiftCover)} = 實付 ${money(paidAmount)} MOP`)}
              {step(`② 已耗全額付費 ${paidUsed} 天，已耗贈送＋補差 ${giftUsed} 天；原成交每日補差 ${money(supplementPerDay)} MOP`)}
              {step(`③ 已耗推廣金 ${money(rawUsedValue)} MOP；未耗全額付費日 ${Math.max(0, paidQuantity - paidUsed)} 天，未耗贈送＋補差日 ${unusedGift} 天`)}
            </> : <>
              {step(`① 付費量 ${paidQuantity}${unit} × 基礎成交單價 ${input.unitPrice} × ${quantityDiscount ? input.dealPercent : 100}% = 實付 ${money(paidAmount)} MOP`)}
              {step(`② 已耗付費 ${paidUsed}${unit}；已耗贈送 ${giftUsed}${unit}；未消耗總量 ${remaining}${unit}`)}
            </>}
            {recalc && step(`③ 原成交已耗付費價值 ${money(dealUsedValue)} → 重算 ${money(rawUsedValue)}，數量優惠補差 ${money(adjustment)} MOP（實扣不超實付）`)}
            {traffic && phase === 'during' && input.consumed === 0 && <p>尚未消耗曝光，按 0 消耗取消處理，免手續費。</p>}
            {blocked ? <Alert type="warning" showIcon message={blocked} /> : <>
              {step(`④ 可退付費本金 ${money(base)} − 扣費 ${money(fee)}（${rate}%）= ${money(refund)} MOP`)}
              <div className="ad-refund-trial__result" aria-live="polite">
                <span>預計退回推廣金</span><strong>{money(refund)} MOP</strong>
                <Tag color={refund > 0 ? 'success' : 'warning'}>{refund > 0 ? '可退款' : '0 元終止'}</Tag>
              </div>
              {supportsGift && <p>未消耗贈送 {unusedGift}{unit}；預計回補 {giftRestore}{unit}（按原有效期，不折現、不按比例均攤）。</p>}
              {supportsGift && !input.giftValid && gifted > 0 && <p>原批次已過期，未消耗贈送不回補。</p>}
            </>}
          </>}
        </>)}
      </div>
    </div>
  </div>
}

/** 复用算法库试算入口与弹窗；关闭卸载输入，详情模式也可试算且不会修改表单。 */
export default function AdRefundTrial(props: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <TrialTrigger aria="訂單退款口徑與試算" label="試算" onClick={() => setOpen(true)} />
    <TrialModal open={open} onClose={() => setOpen(false)} title="訂單退款 · 口徑與試算"
      centered width="min(1160px, calc(100vw - 48px))"
      footer={<Button type="primary" disabled={false} onClick={() => setOpen(false)}>關閉</Button>}>
      {open && <TrialBody key={props.preset} {...props} />}
    </TrialModal>
  </>
}
