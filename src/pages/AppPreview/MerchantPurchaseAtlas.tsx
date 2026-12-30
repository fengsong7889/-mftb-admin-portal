/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，完整许可见仓库根目录 LICENSE。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 */

/**
 * 商家端购买动线 · 冻结静态图集
 *
 * 设计师与开发只看图、不操作原型，因此每个「页面 / 弹层 / 倒计时」都必须是独立瓦片。
 * 本组件只复用真实 APP 的布局类与展示组件，不请求接口、不提交订单；状态由文档条目显式指定。
 */
import { Fragment } from 'react'
import { Spin } from 'antd'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { MerchantAdPreview, MerchantAdResult } from './AdExampleBanner'
import MerchantAdRecommendations from './MerchantAdRecommendations'
import MerchantBottomSheet from './MerchantBottomSheet'
import AppSegmentedControl from './AppSegmentedControl'
import MerchantMonthCalendar from './MerchantMonthCalendar'
import MerchantTimeSlotCalendar from './MerchantTimeSlotCalendar'
import MerchantDateRangeSheet from './MerchantDateRangeSheet'
import { regionName } from './constants'
import type { MerchantPreviewSpec } from './merchantPreview'
import { PREVIEW_STORE, previewCatalog, previewExampleImage, previewPurchaseResult } from './merchantPreviewFixtures'
import type { MerchantScreen, MobileNavApi } from './nav'

const DATES = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']
const SHORT_DATES = ['12/28', '12/29', '12/30', '12/31', '01/01', '01/02', '01/03']
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const SLOTS = [
  { key: 'breakfast', name: '早餐', time: '07:00–10:00', price: 260 },
  { key: 'lunch', name: '午餐', time: '11:00–14:00', price: 280 },
  { key: 'afternoon', name: '下午茶', time: '14:00–17:00', price: 240 },
  { key: 'dinner', name: '晚餐', time: '17:00–21:00', price: 320 },
  { key: 'supper', name: '夜宵', time: '21:00–23:00', price: 180 },
]
const SKINS = ['經典橙', '節日紅', '清新綠']
const LABELS = ['熱門推薦', '人氣精選', '高分好店']
const PACKAGES = [
  { name: '體驗包', impressions: '1,000', price: '200.00' },
  { name: '成長包', impressions: '5,000', price: '900.00' },
  { name: '爆款包', impressions: '10,000', price: '1,600.00' },
]

function planName(type: number, channel: number): string {
  if (type === AlgorithmType.NEW_STORE_AD) return '新店廣告·開業扶持'
  if (type === AlgorithmType.TRAFFIC_AD) return '投流廣告·成長套餐'
  if (type === AlgorithmType.POPULAR_MERCHANT_KA) return channel === 2 ? '人氣商家·團購皮膚' : '人氣商家·外賣皮膚'
  if (type === AlgorithmType.GOLDEN_SIGNBOARD) return '金字招牌·商圈精選'
  if (type === AlgorithmType.TIME_SLOT_AD) return '時段推薦·午晚餐檔'
  if (type === AlgorithmType.HOT_REVIVE_AD) return '盤活復蘇·門店喚醒'
  return '無敵星星·午市推廣'
}

function BusinessPreview({ type, channel, showExample = true }: { type: number; channel: number; showExample?: boolean }) {
  return <MerchantAdPreview channel={channel} algoType={type} brand="flashBee" enabled={false}
    exampleImg={showExample ? previewExampleImage(type) : undefined} name={planName(type, channel)} pricingNo="0001"
    algorithmNo={type === AlgorithmType.NEW_STORE_AD ? 'SF87654321' : undefined}
    showBusinessChannel={type !== AlgorithmType.NEW_STORE_AD} showPricingNo={type !== AlgorithmType.NEW_STORE_AD}
    businessChannel={channel === 2 ? '團購到店' : '美食外賣'} />
}

function Section({ title, desc, action, children }: { title: string; desc?: string; action?: string; children: React.ReactNode }) {
  return <section className="ap-traffic-section ap-ad-purchase-section">
    <div className="ap-ad-purchase-section-head"><div>
      <div className="ap-traffic-section-title">{title}</div>
      {desc && <div className="ap-traffic-section-desc">{desc}</div>}
    </div>{action && <span className="ap-sec-sub">{action}</span>}</div>
    {children}
  </section>
}

function Footer({ total = 'MOP 1,280.00', note = '已選 2 天 · 已優惠 MOP 120.00', warn, detail = true }: {
  total?: string; note?: string; warn?: string; detail?: boolean
}) {
  return <div className={`ap-revive-bottom-bar${warn ? ' has-warn' : ''}`}>
    <div className="ap-revive-bottom-info"><div className="ap-revive-bottom-total">{total}</div>
      <div className={warn ? 'ap-revive-bottom-warn' : 'ap-revive-bottom-sub'}>{warn ?? note}</div></div>
    {detail && <button type="button" className="ap-ad-detail-button">明細</button>}
    <button type="button" className="ap-adcard-btn is-primary" disabled={Boolean(warn)}>確認訂單</button>
  </div>
}

function DateGrid({ type }: { type: number }) {
  return <div className="ap-buy-grid">{DATES.map((date, index) => {
    const soldOut = index === 3
    const active = index === 0 || index === 1
    return <button type="button" key={date} disabled={soldOut}
      className={`ap-buy-date${active ? ' is-active' : ''}${soldOut ? ' is-disabled' : ''}`} aria-pressed={active}>
      <span className="ap-buy-date-week">週{WEEKDAYS[index]}</span>
      <span className="ap-buy-date-day">{SHORT_DATES[index]}</span>
      <span className="ap-buy-date-price">{type === AlgorithmType.NEW_STORE_AD ? '贈送 1 天' : soldOut ? '已售罄' : 'MOP 640'}</span>
      {active && <strong className="ap-traffic-tier-check">✓</strong>}
    </button>
  })}</div>
}

function StarGrid() {
  return <Fragment>
    <div className="ap-date-strip ap-traffic-date-strip">{DATES.slice(0, 4).map((date, index) => <button type="button"
      key={date} className={`ap-date ap-traffic-date-chip${index === 0 ? ' is-active' : ''}`} aria-pressed={index === 0}>
      <span className="ap-date-week">{index === 0 ? '今天' : `週${WEEKDAYS[index]}`}</span>
      <span className="ap-date-day">{28 + index}</span><span className="ap-traffic-date-month">12月</span>
    </button>)}</div>
    <div className="ap-star-region-nav"><div className="ap-star-region-nav-head"><span className="ap-star-region-nav-label">選擇商圈</span>
      <button type="button" className="ap-ts-text-button">全部商圈（2）›</button></div>
      <div className="ap-star-region-strip"><button type="button" className="ap-star-region-chip is-active" aria-pressed="true"><span>{regionName(1)}</span><em className="ap-star-region-chip-count">2</em></button>
        <button type="button" className="ap-star-region-chip" aria-pressed="false"><span>{regionName(2)}</span></button></div></div>
    <div className="ap-region-block ap-star-region-block"><div className="ap-region-title-row"><span className="ap-region-title">{regionName(1)}</span>
      <span className="ap-cell-discount-tag">全天5段 9折</span></div><div className="ap-cell-grid">
      {SLOTS.map((slot, index) => {
        const status = index === 1 ? 'is-sold' : index === 4 ? 'is-unavailable' : index === 0 || index === 3 ? 'is-selected' : ''
        return <button type="button" key={slot.key} disabled={status === 'is-sold' || status === 'is-unavailable'}
          className={`ap-cell ap-ad-purchase-cell ap-star-cell ${status}`} aria-pressed={status === 'is-selected'}>
          <span className="ap-star-cell-head"><b className="ap-star-cell-name">{slot.name}</b>{index === 3 && <span className="ap-cell-discount-tag">9折</span>}</span>
          <span className="ap-star-cell-price">MOP {(slot.price * (index === 3 ? 0.9 : 1)).toFixed(2)}</span>
          <span className="ap-star-cell-meta"><span className="ap-cell-stock">{index === 1 ? '已售罄' : index === 4 ? '不可售' : `剩 ${index === 0 ? 1 : 3}`}</span>{index === 3 && <del className="ap-purchase-original-price">MOP {slot.price.toFixed(2)}</del>}</span>
          {status === 'is-selected' && <strong className="ap-traffic-tier-check">✓</strong>}
        </button>
      })}</div></div>
    <div className="ap-revive-discount"><div className="ap-revive-discount-list"><span>滿3個時段 95折</span><span className="is-active">滿5個時段 9折</span><span>滿10個時段 85折</span></div></div>
  </Fragment>
}

function Calendar() {
  return <MerchantMonthCalendar presaleDays={30} cells={[]} variant="date" dateCells={[
    { bizDate: '2026-12-28', price: 640, available: true }, { bizDate: '2026-12-29', price: 640, available: true },
    { bizDate: '2026-12-30', price: 640, available: false, statusLabel: '售罄' },
  ]} selectedDates={['2026-12-28', '2026-12-29']} onToggleDate={() => {}} onPresaleClick={() => {}} />
}

function TrafficPackages({ custom = false, productMode = false }: { custom?: boolean; productMode?: boolean }) {
  return <Fragment>
    <AppSegmentedControl ariaLabel="選擇購買方式" value={custom ? 'custom' : 'package'} onChange={() => {}}
      items={[{ value: 'package', label: '推薦套餐' }, { value: 'custom', label: '自選曝光量' }]} />
    {custom ? <Section title="自選曝光量" desc="根據推廣需要填寫曝光次數">
      <div className="ap-traffic-custom-control"><button type="button">−</button><div className="ap-traffic-custom-input"><input readOnly value="5000" aria-label="自選曝光量" /><span>次曝光</span></div><button type="button">+</button></div>
      <div className="ap-traffic-custom-hint">最少 100 次，按 100 次遞增</div><div className="ap-traffic-custom-estimate"><span>單價 MOP 0.180</span><b>合計 MOP 900.00</b></div>
    </Section> : <div className="ap-traffic-tiers">{PACKAGES.map((item, index) => <button type="button" key={item.name}
      className={`ap-traffic-tier${index === 1 ? ' is-active' : ''}`} aria-pressed={index === 1}>
      <span className="ap-traffic-tier-heading"><b>{item.name}</b>{index === 1 && <span className="ap-cell-discount-tag">限時9折</span>}</span>
      <span>{item.impressions} 次曝光</span><em>MOP {item.price}</em>{index === 1 && <><del className="ap-purchase-original-price">MOP 1,000.00</del><strong className="ap-traffic-tier-check">✓</strong></>}
    </button>)}</div>}
    {productMode && <Section title="選擇推廣商品" desc="當前集團可投的團購商品">
      <div className="ap-buy-variants"><button type="button" className="ap-buy-variant is-active">雙人套餐</button><button type="button" className="ap-buy-variant">四人套餐</button></div>
    </Section>}
    <Section title="投放時機" desc={productMode ? '商品投流僅決定何時啟動' : '先選投流時段，再決定何時啟動'}>
      {!productMode && <div className="ap-traffic-schedule-group"><div className="ap-traffic-schedule-label"><span><i className="ap-traffic-schedule-step">1</i>投流時段</span><b>主營時段</b></div>
        <AppSegmentedControl ariaLabel="投流時段" value="business" onChange={() => {}}
          items={[{ value: 'business', label: '主營時段' }, { value: 'allday', label: '全天投流' }]} /></div>}
      <div className="ap-traffic-schedule-group"><div className="ap-traffic-schedule-label"><span><i className="ap-traffic-schedule-step">{productMode ? 1 : 2}</i>起投方式</span></div>
        <AppSegmentedControl ariaLabel="投放時機" value="custom" onChange={() => {}}
          items={[{ value: 'immediate', label: '立即投流' }, { value: 'custom', label: '自定義日期' }]} />
        <button type="button" className="ap-traffic-booking-trigger"><span className="ap-traffic-booking-value"><b>12月28日 13:30</b><small>將於所選時刻開始投放</small></span><span className="ap-traffic-booking-action">修改<i>›</i></span></button></div>
    </Section>
  </Fragment>
}

function NormalPurchase({ type, channel, productMode = false }: { type: number; channel: number; productMode?: boolean }) {
  if (type === AlgorithmType.INVINCIBLE_STAR) return channel === 2
    ? <Fragment>{productMode && <Section title="推廣商品（畫筆投放）" desc="先選中當前商品，再點選下方日期投放">
        <div className="ap-buy-variants"><button type="button" className="ap-buy-variant is-active">雙人套餐</button><button type="button" className="ap-buy-variant">四人套餐</button></div>
      </Section>}<Section title="投放安排" desc="選擇投放商圈與日期（按天售賣）" action={regionName(1)}><Calendar /></Section><Footer total="MOP 1,280.00" note="已選 2 天 · 已優惠 MOP 120.00" /></Fragment>
    : <Fragment><StarGrid /><Footer total="MOP 1,140.00" note="已選 2 個時段 · 已省 MOP 20.00" /></Fragment>
  if (type === AlgorithmType.TRAFFIC_AD) return <Fragment><TrafficPackages productMode={productMode} /><Footer total="MOP 900.00" note="5,000 次曝光 · 已優惠 MOP 100.00" detail={false} /></Fragment>
  if (type === AlgorithmType.TIME_SLOT_AD) return <Fragment>
    <Section title="選擇推廣時段" desc="同一日期可叠加多个时段">
      <div className="ap-traffic-tiers ap-ts-slots">{SLOTS.slice(1, 4).map((slot, index) => <button type="button" key={slot.key}
        className={`ap-traffic-tier ap-ts-slot${index < 2 ? ' is-active' : ''}`} aria-pressed={index < 2}>
        <span className="ap-ts-slot-head"><b>{slot.name}</b>{index === 0 && <span className="ap-cell-discount-tag">9折</span>}</span>
        <span className="ap-ts-slot-time">{slot.time}</span><span className="ap-ts-slot-price"><em>MOP {index === 0 ? '252.00' : slot.price.toFixed(2)}<i>/天</i></em></span>
        {index < 2 && <strong className="ap-traffic-tier-check">✓</strong>}</button>)}</div></Section>
    <div className="ap-revive-discount"><div className="ap-revive-discount-list"><span>滿2天 95折</span><span className="is-active">滿5天 9折</span></div></div>
    <Section title="選擇投放日期" desc="已選 2 天"><MerchantTimeSlotCalendar presaleDays={30} selectedDates={['2026-12-28', '2026-12-29']} unavailableLabel={() => null} onToggleDate={() => {}} onPresaleClick={() => {}} /></Section>
    <Footer total="MOP 1,064.00" note="2 天 × 2 個時段" />
  </Fragment>
  if (type === AlgorithmType.POPULAR_MERCHANT_KA) return <Fragment>
    <Section title="選擇廣告皮膚" desc={channel === 2 ? '團購到店皮膚與外賣相互獨立' : '選擇適用於外賣首頁的皮膚'}>
      <div className="ap-buy-variants">{SKINS.map((skin, index) => <button type="button" key={skin} className={`ap-buy-variant${index === 0 ? ' is-active' : ''}`} aria-pressed={index === 0}>{skin}</button>)}</div>
      <div className="ap-traffic-hero ap-ad-preview"><div className="ap-traffic-hero-media"><img className="ap-example-img" src={previewExampleImage(type)} alt="廣告皮膚預覽" /><span className="ap-traffic-hero-badge">皮膚預覽</span></div></div>
    </Section><Section title="選擇投放日期" desc="已選 2 天"><DateGrid type={type} /></Section><Footer />
  </Fragment>
  if (type === AlgorithmType.GOLDEN_SIGNBOARD) return <Fragment>
    <Section title="選擇招牌標籤" desc="僅展示已達資格的標籤"><div className="ap-buy-variants">{LABELS.map((label, index) => <button type="button" key={label} className={`ap-buy-variant${index === 0 ? ' is-active' : ''}`} aria-pressed={index === 0}>{label}</button>)}</div>
      <div className="ap-buy-variants"><button type="button" className="ap-buy-variant is-active">首頁推薦</button><button type="button" className="ap-buy-variant">頻道精選</button></div></Section>
    <Section title="選擇投放日期" desc="同一天同一標籤只能展示一種場景"><DateGrid type={type} /></Section><Footer />
  </Fragment>
  if (type === AlgorithmType.NEW_STORE_AD) return <Fragment>
    <Section title="新店廣告權益" desc="由贈送天數全額抵扣，實付 MOP 0" action="免費">
      <div className="ap-newstore-gift-values"><div className="is-available"><span>可用贈送</span><b>30<i>天</i></b></div><div><span>已使用</span><b>2<i>天</i></b></div><div><span>總額度</span><b>32<i>天</i></b></div></div>
    </Section><Section title="選擇投放日期" desc="已選 2 天"><DateGrid type={type} /></Section><Footer total="贈送 2 天" note="剩餘可用 28 天" />
  </Fragment>
  return <Fragment><Section title="投放安排" desc="選擇投放日期與商圈" action={regionName(1)}><Calendar /></Section><Footer /></Fragment>
}

function EmptyState({ state, type }: { state?: string; type: number }) {
  const name = planName(type, 1)
  const content = state === 'loading' ? <div className="ap-empty-tip"><Spin /> 載入廣告方案…</div>
    : state === 'noStore' ? <div className="ap-empty"><div className="ap-empty-icon">🏪</div><div className="ap-empty-title">未找到當前門店</div><div className="ap-empty-sub">請重新登入並選擇門店後再購買廣告</div></div>
      : state === 'notAllowed' ? <div className="ap-empty"><div className="ap-empty-icon">🔒</div><div className="ap-empty-title">暫無購買權限</div><div className="ap-empty-sub">請聯繫管理員開通商戶通購買權限後重試</div><button type="button" className="ap-retry">重新載入</button></div>
        : state === 'paused' || state === 'soldOut' ? <div className="ap-empty"><div className="ap-empty-icon">⏸️</div><div className="ap-empty-title">{name.split('·')[0]}暫停售賣</div><div className="ap-empty-sub">該廣告在當前頻道已停售，您仍可查看歷史推廣記錄</div><button type="button" className="ap-retry is-primary">查看推廣記錄</button></div>
          : state === 'noPlans' ? <div className="ap-empty"><div className="ap-empty-title">暫無可購買的廣告方案</div><div className="ap-empty-sub">當前品牌與頻道可能尚未配價、已停售或該門店已被屏蔽</div></div>
            : state === 'noSlots' ? <div className="ap-empty"><div className="ap-empty-title">暫無可購時段</div><div className="ap-empty-sub">請稍後再查看，或切換其他推廣方案</div><button type="button" className="ap-retry">重新載入</button></div>
              : state === 'noGift' ? <div className="ap-empty"><div className="ap-empty-title">暫無可用贈送天數</div><div className="ap-empty-sub">新店廣告由贈送天數抵扣，請先聯繫業務員發放額度</div><button type="button" className="ap-retry">重新載入</button></div>
                : state === 'noRegion' ? <div className="ap-empty"><div className="ap-empty-title">當前門店未配置商圈</div><div className="ap-empty-sub">盤活復蘇按商圈售賣，請先完成門店商圈配置</div></div>
                  : state === 'noQualifiedLabels' ? <div className="ap-empty"><div className="ap-empty-title">暫無符合資格的招牌標籤</div><div className="ap-empty-sub">請先提升門店資質或聯繫業務員核驗</div></div>
                    : state === 'inventoryError' ? <div className="ap-empty"><div className="ap-empty-title">庫存加載失敗</div><div className="ap-empty-sub">可能尚未配置商圈計價，或網絡異常</div><button type="button" className="ap-retry">重新載入</button></div>
              : state === 'deliveryOnly' ? <div className="ap-empty"><div className="ap-empty-title">僅支持外賣到家購買</div><div className="ap-empty-sub">請返回外賣到家商戶通購買時段推薦</div></div>
                : <div className="ap-empty"><div className="ap-empty-icon">⚠️</div><div className="ap-empty-title">廣告方案加載失敗</div><div className="ap-empty-sub">請檢查網絡或權限後重試</div><button type="button" className="ap-retry">重新載入</button></div>
  return content
}

function ChooseSheet({ type, channel }: { type: number; channel: number }) {
  return <MerchantBottomSheet open title="選擇推廣" onClose={() => {}}>
    <input className="ap-revive-search" readOnly placeholder="搜索推廣" />
    <div className="ap-revive-options">{[planName(type, channel), `${planName(type, channel)}·節日版`].map((name, index) => <button type="button" key={name}
      className={`ap-revive-option${index === 0 ? ' is-active' : ''}`} aria-pressed={index === 0}>
      <div className="ap-ad-choice-content"><div className="ap-revive-option-main ap-ad-choice-name"><b>{name}</b><small className="ap-ad-choice-id">（000{index + 1}）</small></div>
        <div className="ap-ad-choice-meta"><small className="ap-ad-preview-channel">{channel === 2 ? '團購到店' : '美食外賣'}</small>{index === 0 && <small className="ap-ad-choice-selected">✓ 已選</small>}</div></div>
    </button>)}</div>
  </MerchantBottomSheet>
}

function SwitchSheet() {
  return <MerchantBottomSheet open title="更換推廣？" onClose={() => {}} footer={<div className="ap-sheet-actions"><button type="button" className="ap-adcard-btn">取消</button><button type="button" className="ap-adcard-btn is-primary">確認更換</button></div>}>
    <div className="ap-revive-confirm-text">更換推廣後，已選日期與結算信息將被清空。</div>
  </MerchantBottomSheet>
}

function TrafficScheduleSheet() {
  return <MerchantBottomSheet open title="選擇投流時間" className="ap-traffic-time-picker" onClose={() => {}} footer={<button type="button" className="ap-buy-submit">確定時間</button>}>
    <div className="ap-traffic-time-picker-hint">僅列出晚於當前時間 1 小時的可選時刻。</div>
    <div className="ap-traffic-picker-label"><b>選擇日期</b><span>今天起 7 天內</span></div>
    <div className="ap-traffic-picker-dates">{DATES.map((date, index) => <button type="button" key={date} disabled={index === 0} className={`ap-traffic-picker-date${index === 1 ? ' is-active' : ''}`}><span>週{WEEKDAYS[index]}</span><b>{SHORT_DATES[index]}</b></button>)}</div>
    <div className="ap-traffic-picker-label"><b>選擇時刻</b><span>每 30 分鐘一檔</span></div>
    <div className="ap-traffic-picker-times">{['12:30', '13:00', '13:30', '14:00'].map((time, index) => <button type="button" key={time} className={`ap-traffic-picker-time${index === 2 ? ' is-active' : ''}`}>{time}</button>)}</div>
    <div className="ap-traffic-picker-preview"><span>起投安排</span><b>12月29日 13:30</b></div>
  </MerchantBottomSheet>
}

function ConfirmSheet({ type, channel, state }: { type: number; channel: number; state?: string }) {
  const isExpired = state === 'expired'
  const locked = state === 'confirmSheet' && (type === AlgorithmType.INVINCIBLE_STAR || type === AlgorithmType.HOT_REVIVE_AD)
  const insufficient = state === 'insufficientBalance'
  const name = planName(type, channel)
  const isTraffic = type === AlgorithmType.TRAFFIC_AD
  return <MerchantBottomSheet open title="確認訂單" className="ap-revive-order-sheet" closeDisabled={state === 'submitting'} onClose={() => {}}
    footer={<button type="button" className="ap-buy-submit" disabled={insufficient || isExpired}>{state === 'submitting' ? '提交中…' : isExpired ? '鎖定已到期' : '確認購買'}</button>}>
    {locked && <div className="ap-revive-lock-tip"><div className="ap-revive-lock-head"><span>{type === AlgorithmType.INVINCIBLE_STAR ? '時段已為您鎖定' : '廣告已為您鎖定'}</span>
      <span className="ap-revive-lock-countdown" role="timer"><b>{isExpired ? '00' : '59'}</b> 秒</span></div><div className="ap-revive-lock-desc">把握推廣機會，逾時未付將自動釋放給其他商家。</div></div>}
    {isExpired && <div className="ap-revive-warn">鎖定已到期，請重新選擇時段</div>}
    <div className="ap-buy-sheet-row"><span>廣告名稱</span><b>{name}</b></div>
    <div className="ap-buy-sheet-row"><span>業務頻道</span><b>{channel === 2 ? '團購到店' : '美食外賣'}</b></div>
    <div className="ap-buy-sheet-row"><span>門店</span><b>{PREVIEW_STORE.storeName}</b></div>
    <div className="ap-buy-sheet-row"><span>{isTraffic ? '推廣方式' : '投放數量'}</span><b>{isTraffic ? '成長包 · 5,000 次曝光' : '2 天'}</b></div>
    {isTraffic && <div className="ap-buy-sheet-row"><span>起投安排</span><b>12月29日 13:30</b></div>}
    <div className="ap-sheet-section"><div className="ap-sheet-section-title">投放明細</div><div className="ap-sheet-date-chips"><span>12月28日</span><span>12月29日</span></div></div>
    <div className="ap-sheet-section"><div className="ap-buy-sheet-row"><span>原價</span><b>MOP 1,400.00</b></div><div className="ap-buy-sheet-row"><span>優惠</span><b>- MOP 120.00</b></div>
      <div className="ap-buy-sheet-row"><span>應付金額</span><b className="ap-sheet-total">{type === AlgorithmType.NEW_STORE_AD ? '贈送 2 天' : 'MOP 1,280.00'}</b></div></div>
    {insufficient && <div className="ap-revive-warn">推廣金餘額不足，請先充值</div>}
  </MerchantBottomSheet>
}

function DetailSheet({ type }: { type: number }) {
  const rows = type === AlgorithmType.NEW_STORE_AD
    ? [{ name: '2026-12-28', meta: '贈送 1 天', price: '1 天' }, { name: '2026-12-29', meta: '贈送 1 天', price: '1 天' }]
    : type === AlgorithmType.TRAFFIC_AD
      ? [{ name: '成長包', meta: '5,000 次曝光', price: 'MOP 900.00' }]
      : type === AlgorithmType.TIME_SLOT_AD
        ? [{ name: '午餐', meta: '2026-12-28', price: 'MOP 252.00' }, { name: '晚餐', meta: '2026-12-29', price: 'MOP 320.00' }]
        : type === AlgorithmType.POPULAR_MERCHANT_KA
          ? [{ name: '經典橙', meta: '2026-12-28 至 2026-12-29', price: 'MOP 1,280.00' }]
          : type === AlgorithmType.GOLDEN_SIGNBOARD
            ? [{ name: '熱門推薦 · 首頁推薦', meta: '2026-12-28 至 2026-12-29', price: 'MOP 1,280.00' }]
            : [{ name: `${regionName(1)} · 午餐`, meta: '2026-12-28', price: 'MOP 640.00' }, { name: `${regionName(2)} · 晚餐`, meta: '2026-12-29', price: 'MOP 640.00' }]
  return <MerchantBottomSheet open title="選購明細" onClose={() => {}} footer={<div className="ap-sheet-actions"><button type="button" className="ap-adcard-btn">清空</button><button type="button" className="ap-adcard-btn is-primary">確認訂單</button></div>}>
    <div className="ap-sheet-section-title">已選 {rows.length} {type === AlgorithmType.TRAFFIC_AD ? '項' : type === AlgorithmType.TIME_SLOT_AD ? '個日期時段' : '天'}</div>
    {rows.map(row => <div className="ap-cart-row" key={row.name}><div className="ap-cart-meta"><div className="ap-cart-line1">{row.name}</div><div className="ap-cart-line2">{row.meta}</div></div><span className="ap-cart-price">{row.price}</span><button type="button" className="ap-cart-remove">×</button></div>)}
    <div className="ap-sheet-section"><div className="ap-buy-sheet-row"><span>{type === AlgorithmType.NEW_STORE_AD ? '贈送天數' : '原價合計'}</span><b>{type === AlgorithmType.NEW_STORE_AD ? '2 天' : 'MOP 1,400.00'}</b></div>{type !== AlgorithmType.NEW_STORE_AD && <div className="ap-buy-sheet-row"><span>優惠</span><b>- MOP 120.00</b></div>}<div className="ap-buy-sheet-row"><span>{type === AlgorithmType.NEW_STORE_AD ? '抵扣天數' : '應付金額'}</span><b className="ap-sheet-total">{type === AlgorithmType.NEW_STORE_AD ? '-2 天' : 'MOP 1,280.00'}</b></div></div>
  </MerchantBottomSheet>
}

function BatchSheet() {
  return <MerchantDateRangeSheet mode="paged" minDate="2026-12-28" maxDate="2027-01-20" initialFrom="2026-12-28" initialTo="2026-12-31" title="批量添加投放日期" confirmText="確認添加" onClose={() => {}} onConfirm={() => {}} />
}

function RegionSheet() {
  return <MerchantBottomSheet open title="選擇商圈" onClose={() => {}}>
    <input className="ap-revive-search" readOnly placeholder="搜索商圈名稱" />
    <div className="ap-star-region-sheet-grid">{[1, 2, 3, 4].map(region => <button type="button" key={region} className={`ap-fin-panel-option ap-star-region-sheet-item${region === 1 ? ' is-active' : ''}`}><span className="ap-star-region-sheet-name">{regionName(region)}</span>{region === 1 && <em className="ap-star-region-own">本店</em>}</button>)}</div>
  </MerchantBottomSheet>
}

function ProductSheet() {
  return <MerchantBottomSheet open title="選擇推廣商品" onClose={() => {}}>
    <input className="ap-revive-search" readOnly placeholder="搜索商品名稱" />
    <div className="ap-revive-options">{['雙人套餐', '四人套餐', '親子套餐'].map((name, index) => <button type="button" key={name} className={`ap-revive-option${index === 0 ? ' is-active' : ''}`}><div className="ap-ad-choice-content"><div className="ap-revive-option-main ap-ad-choice-name"><b>{name}</b></div><div className="ap-ad-choice-meta"><small className="ap-ad-preview-channel">MOP {88 + index * 40}.00</small>{index === 0 && <small className="ap-ad-choice-selected">✓ 已加入</small>}</div></div></button>)}</div>
  </MerchantBottomSheet>
}

/** 冻结一张购买界面；sheet 状态保留背景页与遮罩，不把弹层画成独立整页。 */
export default function MerchantPurchaseAtlas({ preview, nav }: { preview: MerchantPreviewSpec; nav: MobileNavApi<MerchantScreen> }) {
  const type = preview.adType ?? AlgorithmType.INVINCIBLE_STAR
  const state = preview.state ?? 'normal'
  if (state === 'normal' || state === 'noExample' || state === 'customQty' || state === 'insufficientBalance' || state === 'chooseSheet' || state === 'confirmSheet' || state === 'submitting' || state === 'expired' || state === 'switchSheet' || state === 'scheduleSheet' || state === 'detailSheet' || state === 'batchSheet' || state === 'regionSheet' || state === 'productSheet' || state === 'scheduleInvalid' || state === 'channelClosed') {
    return <Fragment>
      <div className={`ap-body${type === AlgorithmType.TRAFFIC_AD ? ' ap-traffic-buy' : type === AlgorithmType.HOT_REVIVE_AD ? ' ap-revive-buy' : ''}`}>
        <BusinessPreview type={type} channel={preview.channel} showExample={state !== 'noExample'} />
        {state === 'insufficientBalance' ? <NormalPurchase type={type} channel={preview.channel} />
          : state === 'customQty' ? <><TrafficPackages custom productMode={preview.variant === 'product'} /><Footer total="MOP 900.00" note="5,000 次曝光" detail={false} /></>
            : <NormalPurchase type={type} channel={preview.channel} productMode={preview.variant === 'product'} />}
      </div>
      {state === 'chooseSheet' && <ChooseSheet type={type} channel={preview.channel} />}
      {state === 'detailSheet' && <DetailSheet type={type} />}
      {state === 'batchSheet' && <BatchSheet />}
      {state === 'regionSheet' && <RegionSheet />}
      {state === 'productSheet' && <ProductSheet />}
      {state === 'scheduleInvalid' && <div className="ap-toast-layer"><div className="ap-toast has-icon" role="alert">所選起投時間已不可用，請重新選擇</div></div>}
      {state === 'channelClosed' && <div className="ap-toast-layer"><div className="ap-toast has-icon" role="alert">當前門店尚未開通此業務頻道</div></div>}
      {state === 'switchSheet' && <SwitchSheet />}
      {state === 'scheduleSheet' && type === AlgorithmType.TRAFFIC_AD && <TrafficScheduleSheet />}
      {(state === 'confirmSheet' || state === 'insufficientBalance') && <ConfirmSheet type={type} channel={preview.channel} state={state} />}
      {state === 'submitting' && <ConfirmSheet type={type} channel={preview.channel} state={state} />}
      {state === 'expired' && <ConfirmSheet type={type} channel={preview.channel} state={state} />}
    </Fragment>
  }
  if (['noGift', 'noRegion', 'noQualifiedLabels', 'inventoryError'].includes(state)) {
    return <div className="ap-body ap-ad-purchase"><BusinessPreview type={type} channel={preview.channel} /><EmptyState state={state} type={type} /></div>
  }
  return <div className="ap-body ap-ad-purchase">{state !== 'noStore' && <BusinessPreview type={type} channel={preview.channel} />}<EmptyState state={state} type={type} /></div>
}

/** 独立成功页：复用真实结果卡与推荐卡，确保下半部分推荐模块完整可见。 */
export function MerchantPurchaseSuccessAtlas({ preview, nav }: { preview: MerchantPreviewSpec; nav: MobileNavApi<MerchantScreen> }) {
  const type = preview.adType ?? AlgorithmType.INVINCIBLE_STAR
  const target = preview.variant === 'product' ? 'product' : 'store'
  const result = previewPurchaseResult(type, preview.channel, target)
  return <div className="ap-body ap-purchase-success-body ap-atlas-success">
    <MerchantAdResult result={result} orderNo={result.order.orderNo} onView={() => nav.push({ key: 'orderDetail', orderNo: result.order.orderNo })} onContinue={() => {}} />
    <MerchantAdRecommendations nav={nav} currentType={type} catalogScope={result.catalogScope} previewStore={PREVIEW_STORE} previewItems={previewCatalog(preview.channel, target).items} />
  </div>
}
