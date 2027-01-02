/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端「到家 / 到店商户通」界面交付 · 说明真源
 *
 * 仿 `groupBuySpec.ts` 的定位：本文件是「壳外说明表格 / 交付总览画廊」的唯一数据源，
 * 面向 UI / 测试 / 产品 / 业务，逐条描述每个需交付界面的：页面名称、所属入口·路径、
 * 触发条件、正常状态、未开通·无权限·无广告·空数据缺省、提示弹窗·错误、关键交互·文案。
 *
 * 内容面向内部设计核对，沿用用户端先例采用纯文本（不进 i18n、不受多语言门禁约束）。
 * 增删界面：在 MERCHANT_SCREEN_DOCS 追加一条 + 在 MerchantDeliveryGallery 的渲染分派里接上对应屏。
 * 编辑说明：说明面板支持双击原地改文案，按分组分 key 存 localStorage 覆盖默认值。
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { MerchantPreviewSpec, MerchantPreviewState } from './merchantPreview'

/** 状态中文徽标（画廊 caption 与说明面板共用；放纯模块避免 gallery↔panel 互引） */
export const STATE_LABEL: Record<MerchantPreviewState, string> = {
  normal: '正常', loading: '載入中', empty: '缺省 / 空', error: '加載失敗',
  noBrand: '未配置品牌', noActivation: '未開通品牌', hiddenBalance: '數據脫敏', filterSheet: '篩選彈出',
  metricsEmpty: '指標 --', soldOut: '售罄 / 停售', noStore: '無門店', paused: '暫停售賣', noPlans: '無可購方案',
  noSlots: '暫無可購時段', chooseSheet: '選擇彈出', confirmSheet: '二次確認',
  deliveryOnly: '僅外賣', noGroup: '未識別集團', giftZero: '無可用贈送',
  notEnabled: '未開通業務', activityPending: '待接入', activityExpanded: '活動明細展開', refundSheet: '退款確認',
  notAllowed: '無權限', insufficientBalance: '餘額不足', submitting: '提交中', expired: '鎖定到期',
  switchSheet: '更換推廣確認', scheduleSheet: '投流時間選擇', customQty: '自選曝光量', noExample: '未配置示例圖', success: '購買成功',
  filteredEmpty: '篩選後無廣告', brandToast: '品牌未開通提示', productTarget: '商品推廣', metricsLoading: '指標載入中',
  detailSheet: '選購明細浮窗', batchSheet: '批量選擇浮窗', regionSheet: '選擇商圈浮窗', productSheet: '選擇商品浮窗',
  noGift: '無贈送額度', noRegion: '未配置商圈', noQualifiedLabels: '無合格標籤', scheduleInvalid: '起投時間失效',
  channelClosed: '頻道未開通', inventoryError: '庫存加載失敗', dateRangeSheet: '日期範圍浮層', filterError: '篩選校验錯誤',
  detailsOpen: '明細展開', loadMoreFailed: '載入更多失敗', partialError: '部分加載失敗', summaryLoading: '匯總載入中',
  incomingOnly: '僅到賬記錄', consumeOnly: '僅消費記錄', deductOnly: '僅扣款記錄', expireOnly: '僅過期記錄', refundOnly: '僅退款記錄',
  emptyAll: '全部頁簽空態', emptyPending: '待推廣空態', emptyActive: '推廣中空態', emptyCompleted: '已完成空態', emptyRefunded: '已退款空態',
  loadingMore: '載入更多', promotionChart: '推廣趨勢圖', promotionList: '推廣明細表', promotionPending: '待推廣無數據', promotionEmpty: '推廣無數據',
  refundLoading: '退款預估載入中', refundError: '退款預估失敗', refundNotAllowed: '不允許退款', refundSubmitting: '退款提交中',
  refundNewStore: '新店退款說明', refundProduct: '商品退款', renew: '人氣商家續購',
  skinLarge: '人氣商家大圖模式', skinPreview: '皮膚效果放大預覽', noSkins: '暫無可購買皮膚',
  showUnqualified: '顯示不合格標籤', qualificationSheet: '購買條件浮窗', dateSyncSheet: '複製日期浮窗',
  locking: '鎖定準備中', purchasedLoading: '已購時段載入中', purchasedError: '已購時段載入失敗', invalidDates: '日期時段失效',
  scheduledStart: '預約起投', allDayTraffic: '全天投流', detailLoading: '流量包載入中', detailError: '流量包載入失敗',
  noTiers: '暫無可售套餐', noProducts: '暫無可投商品', mainPeriodMissing: '主營時段缺失', customQtyInvalid: '曝光量校验失敗',
}

/** 交付分组 Tab：阶段1 先落「首页」，其余分组阶段2 补齐 */
export type MerchantDeliveryGroup = '首页' | '购买动线' | '账户与明细' | '推广记录'

/** 画廊瓦片渲染分派：整屏（走对应业务组件 + preview）或原子件（单卡/弹窗直出） */
export type MerchantDeliveryRenderer =
  | 'home' // MerchantHome 整屏（到家 / 到店）
  | 'adCard' // MerchantAdCard 单卡（售罄 / 待接入 / 紧凑等卡片态）
  | 'weightScore' | 'balance' | 'gift' // 账户与明细
  | 'orders' | 'orderDetail' | 'orderRefund' | 'promoPaths' // 推广记录（含退款预估 / 曝光路径）
  | 'store' | 'buyFlow' | 'purchaseSuccess' | 'intro' // 购买动线：全部为真实静态图，无文字占位态

/** 单个交付界面（一屏或一态）的说明条目 */
export interface MerchantScreenDoc {
  /** 稳定唯一键（localStorage 覆盖 & 高亮定位用） */
  key: string
  group: MerchantDeliveryGroup
  /** 页面 / 状态名称 */
  name: string
  /** 所属入口 · 路径（自后台菜单起） */
  path: string
  /** 触发条件 */
  trigger: string
  /** 正常状态说明 */
  normal: string
  /** 未开通 / 无权限 / 无广告 / 空数据等缺省状态说明 */
  empty?: string
  /** 提示弹窗 / 二次确认 / 错误状态说明 */
  dialog?: string
  /** 需 UI 关注的关键交互或文案 */
  designNotes: string
  /** 画廊渲染器 */
  renderer: MerchantDeliveryRenderer
  /** 受控注入规格（renderer='adCard' 时 atom 指定卡片态） */
  preview: MerchantPreviewSpec
  atom?: 'normal' | 'soldOut' | 'pending' | 'compact'
  /** 最近一轮口径调整标记（壳外说明专用，不进手机壳） */
  changed?: { date: string; text: string }
}

/** 四个交付分组 Tab 的展示顺序 */
export const MERCHANT_DOC_GROUPS: MerchantDeliveryGroup[] = ['首页', '购买动线', '账户与明细', '推广记录']

/* ══════════════════ 分组 A · 商户通首页（到家 / 到店） ══════════════════ */
const HOME_BASE_DOCS: MerchantScreenDoc[] = [
  {
    key: 'home.delivery.normal', group: '首页', renderer: 'home',
    name: '到家商户通 · 首页（正常）',
    path: '後台「外賣管理」→ 商家端 APP 底部「外賣管理」tab → 點「到家商戶通」→ 進入本頁',
    trigger: '門店已開通品牌，且當前頻道（外賣到家）存在可購買廣告',
    normal: '自上而下：① 品牌 Tab（閃蜂 / mFood，僅當前門店已開通品牌可點）② 虛擬推廣金 Hero（餘額 + 「查看賬戶明細」）③ 四項指標（權重分 / 區域排名 / 推廣中 / 可用贈送）④「可購買廣告」卡列表（按廣告類型聚合，配色圖標與後台同源）。',
    empty: '—',
    dialog: '—',
    designNotes: '卡片只表達廣告類型（不展示方案名 / 第幾號位，避免商家被內部概念淹沒）；無「銷售中」徽章；點卡片進「活動介紹」或直接進購買動線。餘額眼睛圖標可切 ****** 隱藏。',
    preview: { channel: 1, state: 'normal' },
    changed: { date: '2026-12-30', text: '新增交付總覽入口：把到家 / 到店商戶通各界面與狀態平鋪，供 UI 逐頁核對。' },
  },
  {
    key: 'home.groupbuy.normal', group: '首页', renderer: 'home',
    name: '到店商户通 · 首页（正常）',
    path: '後台「團購核銷」→ 底部「團購核銷」tab → 點「到店商戶通」→ 進入本頁',
    trigger: '門店已開通品牌，且當前頻道（團購到店）存在可購買廣告',
    normal: '與到家同構，差別：導航標題為「到店商戶通」，區塊標題右側多一級「門店推廣 / 商品推廣」分段切換；可購廣告類型按團購白名單收斂（無敵星星 / 投流 / 人氣商家等）。',
    empty: '—',
    dialog: '—',
    designNotes: '推廣對象分段僅本頁出現，切到「商品推廣」時皮膚等門店型廣告不出入口；權重分 / 贈送額度按到店口徑獨立取數，兩側入口互不串額度。',
    preview: { channel: 2, state: 'normal' },
  },
  {
    key: 'home.loading', group: '首页', renderer: 'home',
    name: '商户通首页 · 載入中（骨架屏）',
    path: '同「到家 / 到店商戶通」首頁',
    trigger: '首次進入或切換品牌 / 門店，廣告列表接口尚未返回',
    normal: '頂部品牌 Tab、推廣金 Hero、四指標照常渲染（各自有獨立載入態），僅「可購買廣告」區顯示 3 張骨架卡（ap-skel 動畫）。',
    empty: '—',
    dialog: '—',
    designNotes: '骨架區加 `aria-label="載入中"`；禁止用 spinner 直接替換整頁（會丟失結構感）。',
    preview: { channel: 1, state: 'loading' },
  },
  {
    key: 'home.empty', group: '首页', renderer: 'home',
    name: '商户通首页 · 暫無可購買廣告（缺省頁）',
    path: '同「到家 / 到店商戶通」首頁',
    trigger: '當前品牌在當前頻道無任何可售廣告（未配價 / 全停售 / 已屏蔽）',
    normal: '—',
    empty: '📢 缺省頁：標題「該品牌當前頻道暫無可購買廣告」，副標隨品牌數提示「可切換品牌後再查看 / 請稍後再查看」，底部操作：「重新載入」+「查看推廣記錄」。若用戶先用篩選選了某類型而該類型為空，則標題變「暫無該廣告」並給「查看全部」還原入口。',
    dialog: '—',
    designNotes: '缺省頁必須帶可恢複操作（重新載入 / 查看推廣記錄 / 查看全部），不能只留一句話；篩選態與整頻道空態文案不同，UI 需分開設計。',
    preview: { channel: 1, state: 'empty' },
  },
  {
    key: 'home.error', group: '首页', renderer: 'home',
    name: '商户通首页 · 廣告列表加載失敗（錯誤態）',
    path: '同「到家 / 到店商戶通」首頁',
    trigger: '廣告列表接口全部請求失敗（含商家側無後台菜單權限導致的 403）',
    normal: '—',
    empty: '⚠️ 錯誤缺省頁：標題「廣告列表加載失敗」，副標「可能是網絡或權限問題，請稍後重試」，單按鈕「重新載入」。',
    dialog: '把「無權限」如實渲染成失敗態 + 重試，不偽造成「沒有廣告」——缺省頁與錯誤頁是兩種不同狀態，UI 需分別出圖。',
    designNotes: '接口失敗時整列「已購買」徽標隱藏，而非猜狀態；錯誤區與空數據區視覺同族但文案 / 圖標不同（📢 vs ⚠️）。',
    preview: { channel: 1, state: 'error' },
  },
  {
    key: 'home.noBrand', group: '首页', renderer: 'home',
    name: '商户通首页 · 門店未配置品牌（缺省）',
    path: '同「到家 / 到店商戶通」首頁',
    trigger: '當前門店 brand 字段為空，未綁定任何可購買品牌',
    normal: '—',
    empty: '頂部橙色告警條「門店未配置可購買品牌，請先完善門店資料」；品牌 Tab 全部禁用，廣告區落空態。',
    dialog: '—',
    designNotes: '這是數據缺失的前置攔截提示，位置在內容區最頂（先於推廣金模塊）；與「未開通單個品牌」不同——此處是所有品牌都不可用。',
    preview: { channel: 1, state: 'noBrand', store: 'noBrand' },
  },
  {
    key: 'home.noActivation', group: '首页', renderer: 'home',
    name: '商户通首页 · 未開通品牌點擊提示（閃蜂未開通）',
    path: '同「到家 / 到店商戶通」首頁（門店僅開通 mFood 時點「閃蜂」Tab）',
    trigger: '門店只開通了部分品牌，用戶點擊未開通的品牌 Tab',
    normal: '未開通品牌 Tab 呈灰禁用態（如「其他」恒為禁用）。',
    empty: '—',
    dialog: '點擊禁用品牌 → 屏內 toast「尚未開通此品牌，如有疑問請聯繫業務助理」；不切品牌、不刷新列表。',
    designNotes: '典型場景：「在到家商戶通點擊閃蜂、但商家未開通閃蜂」的提示。需 UI 给出禁用 Tab 態 + toast 樣式與文案；toast 收在手機屏內，不用後台頂部 message。',
    preview: { channel: 1, state: 'brandToast', store: 'mfoodOnly' },
  },
  {
    key: 'home.hiddenBalance', group: '首页', renderer: 'home',
    name: '商户通首页 · 數據脫敏態',
    path: '同「到家 / 到店商戶通」首頁',
    trigger: '用戶點擊推廣金 Hero 右側眼睛圖標',
    normal: '推廣金、權重分、區域排名、推廣中、可用贈送全部切為 ******，眼睛圖標翻為「閉眼」態；再點恢復。',
    empty: '—',
    dialog: '—',
    designNotes: '脫敏只影響展示，不影響取數；排名趨勢（上升/下降 N）與「筆」單位一併隱藏，避免從差值反推真實名次；載入中仍給載入指示、未知仍給 --。Hero 明亮暖橙金漸變是品牌固定色板，不隨深淺主題翻面。',
    preview: { channel: 1, state: 'hiddenBalance' },
  },
  {
    key: 'home.metricsEmpty', group: '首页', renderer: 'home',
    name: '商户通首页 · 指標未知態（--）',
    path: '同「到家 / 到店商戶通」首頁',
    trigger: '集團上下文缺失 / 接口無權限 / 鏈路未就緒（非零值）',
    normal: '—',
    empty: '推廣金餘額、權重分、區域排名、推廣中、可用贈送各自顯示 `--`（不偽造 0）。',
    dialog: '「沒有數據」與「數據為 0」是兩套口徑：僅鏈路就緒才把無數據顯示為 0，否則一律 `--`。',
    designNotes: 'UI 需保證 `--` 佔位寬度與數字一致，避免佈局跳動；贈送指標可能同時展示天數與曝光雙值，缺任一時不拼湊。',
    preview: { channel: 1, state: 'metricsEmpty' },
  },
  {
    key: 'home.filterSheet', group: '首页', renderer: 'home',
    name: '商户通首页 · 篩選廣告類型（底部彈出）',
    path: '同「到家 / 到店商戶通」首頁 →「可購買廣告」區右側「篩選」',
    trigger: '點擊區塊標題右側的「篩選」按鈕',
    normal: '底部彈出 sheet「篩選廣告類型」：全部 + 當前推廣對象下真正有入口的類型（不含選了必然為空的類型），選中項高亮品牌橙。',
    empty: '—',
    dialog: '點選項即關閉並回到列表；再次進入保留上次選擇。',
    designNotes: 'sheet 為手機屏內自繪底部彈層（非 antd Drawer 全屏遮罩）；選項只列本頻道可購類型，避免筛出空結果。',
    preview: { channel: 1, state: 'filterSheet' },
  },
  {
    key: 'home.adCard.soldOut', group: '首页', renderer: 'adCard', atom: 'soldOut',
    name: '廣告卡片 · 售罄 / 暫停售賣態',
    path: '商戶通首頁「可購買廣告」列表內單卡',
    trigger: '該廣告類型在當前頻道 salesEnabled=false（展示配置停售）',
    normal: '—',
    empty: '卡片置灰，點擊「購買廣告」屏內 toast「該廣告暫停售賣」，不進購買動線；列表裡售罄卡沉底排列。',
    dialog: '—',
    designNotes: '售罄與正常卡同一漸變主色但整體降透明 + 停售角標；排序上售罄卡沉底（putSoldOutLast）。',
    preview: { channel: 1, state: 'soldOut' },
  },
  {
    key: 'home.adCard.normal', group: '首页', renderer: 'adCard', atom: 'normal',
    name: '廣告卡片 · 正常可購買',
    path: '商戶通首頁「可購買廣告」列表內單卡',
    trigger: '該廣告類型可售且有定價 / 啟用算法',
    normal: '左類型圖標 + 類型名 + slogan / 封面 + 右「購買廣告」膠囊；配色取 HERO_CARD_STYLES（一卡一色相，看色識廣告）。',
    empty: '—',
    dialog: '—',
    designNotes: '卡片不暴露算法方案名 / 坑位號；封面 / 口號缺省时用類型默認色板兜底。',
    preview: { channel: 1, state: 'normal' },
  },
  {
    key: 'home.adCard.compact', group: '首页', renderer: 'adCard', atom: 'compact',
    name: '廣告卡片 · 緊湊變體',
    path: '購買動線「其他推廣方式」等精簡場景',
    trigger: 'variant=compact 的複用位',
    normal: '精簡排版的同型卡（較小內距 / 字號），其餘語義與正常卡一致。',
    empty: '—',
    dialog: '—',
    designNotes: '同一卡片需給出 normal / compact 兩档尺寸規範。',
    preview: { channel: 1, state: 'normal' },
  },
]

const HOME_STATE_DOCS: MerchantScreenDoc[] = ([1, 2] as const).flatMap(channel => {
  const portal = channel === 2 ? '到店商戶通' : '到家商戶通'
  const states: { state: MerchantPreviewState; label: string; normal?: string; empty?: string; dialog?: string; notes: string; store?: MerchantPreviewSpec['store'] }[] = [
    { state: 'loading', label: '广告列表加载中', normal: '品牌、推广金与指标区保留，广告区显示骨架卡。', notes: '冻结骨架屏，不替换整页。' },
    { state: 'empty', label: '暂无可购买广告', empty: '📢 当前品牌频道空态 + 重新载入 / 查看推广记录。', notes: '与加载失败分别出图。' },
    { state: 'filteredEmpty', label: '筛选某类型后无广告', empty: '📢「暫無該廣告」+ 查看全部。', notes: '筛选后空态与频道空态文案不同。' },
    { state: 'error', label: '广告列表加载失败', empty: '⚠️ 网络 / 权限失败 + 重新载入。', notes: '无权限不得伪装成无广告。' },
    { state: 'noBrand', label: '门店未配置品牌', empty: '顶部品牌缺失警告 + 空广告列表。', store: 'noBrand', notes: '所有品牌不可用，与单品牌未开通不同。' },
    { state: 'noActivation', label: '品牌未开通提示', normal: '未开通品牌 Tab 禁用。', dialog: '—', store: 'mfoodOnly', notes: '冻结禁用品牌 Tab；点击后的 toast 见下一张。' },
    { state: 'brandToast', label: '点击未开通品牌 Toast', normal: '保留当前品牌与广告列表。', dialog: '屏内品牌未开通 toast。', store: 'mfoodOnly', notes: '提示不切品牌、不刷新列表。' },
    { state: 'hiddenBalance', label: '经营数据脱敏', normal: '推广金、权重分、排名、推广中、赠送全部显示 ******，眼睛图标为闭眼态。', notes: '只改展示不拦取数；排名趋势与「筆」单位一并隐藏，加载中 / 未知仍按原口径。' },
    { state: 'metricsEmpty', label: '指标未知', empty: '余额、权重分、排名、推广中、赠送显示 --。', notes: '未知不等于 0。' },
    { state: 'metricsLoading', label: '指标加载中', normal: '余额与赠送显示加载指示，分数 / 排名保持 --。', notes: '指标独立加载，不阻塞广告列表。' },
    { state: 'giftZero', label: '可用赠送为零', normal: '赠送指标显示 0，其他指标与广告保持正常。', notes: '真零与未知 -- 是两种状态。' },
    { state: 'filterSheet', label: '筛选广告类型浮窗', normal: '背景为正常首页。', dialog: '遮罩 + 底部广告类型筛选 sheet。', notes: '仅列当前频道 / 推广对象可购类型。' },
  ]
  const docs = states.map(item => ({ key: `home.${item.state}.${channel}`, group: '购买动线' as const, renderer: 'home' as const,
    name: `${portal} · ${item.label}`, path: `商戶通首頁 → ${portal}`, trigger: item.label, normal: item.normal ?? '—',
    empty: item.empty, dialog: item.dialog, designNotes: item.notes, preview: { channel, state: item.state, store: item.store } }))
  // 首页属于「首页」分组，上面 renderer 不变，仅分组字段单独修正。
  return docs.map(doc => ({ ...doc, group: '首页' as const }))
})

const HOME_CARD_TYPES = [AlgorithmType.INVINCIBLE_STAR, AlgorithmType.HOT_REVIVE_AD, AlgorithmType.NEW_STORE_AD,
  AlgorithmType.POPULAR_MERCHANT_KA, AlgorithmType.TRAFFIC_AD, AlgorithmType.GOLDEN_SIGNBOARD, AlgorithmType.TIME_SLOT_AD]
const HOME_CARD_DOCS: MerchantScreenDoc[] = HOME_CARD_TYPES.flatMap(type =>
  (['normal', 'soldOut', 'compact'] as const).map(atom => ({ key: `home.card.${type}.${atom}`, group: '首页' as const,
    renderer: 'adCard' as const, atom, name: `${adTypeLabel(type)}廣告卡 · ${atom === 'normal' ? '正常' : atom === 'soldOut' ? '停售' : '緊湊'}`,
    path: '商戶通首頁 → 可購買廣告列表 / 成功頁推薦', trigger: `${adTypeLabel(type)}卡片的${atom}形態`,
    normal: atom === 'soldOut' ? '—' : '類型圖標 / 封面 / 口號 / 購買按鈕，配色與後台同源。',
    empty: atom === 'soldOut' ? '卡片置灰 + 停售角標，不可進入購買。' : '—',
    designNotes: '每類廣告均需保留正常與停售形態；緊湊形態用於成功頁推薦。', preview: { channel: 1 as const, state: atom === 'soldOut' ? 'soldOut' as const : 'normal' as const, adType: type } })))

export const HOME_DOCS: MerchantScreenDoc[] = [
  ...HOME_BASE_DOCS,
  ...HOME_STATE_DOCS,
  { key: 'home.groupbuy.product', group: '首页', renderer: 'home', name: '到店商户通 · 商品推广首页',
    path: '團購核銷 → 到店商戶通 → 商品推廣', trigger: '切換推廣對象為商品推廣',
    normal: '廣告列表僅保留商品可購類型，人氣商家等門店型廣告不出現。',
    designNotes: '商品推廣與門店推廣分別出圖，避免設計師漏做推廣對象切換。', preview: { channel: 2, state: 'productTarget', variant: 'productTarget' } },
  ...HOME_CARD_DOCS,
]

/* ══════════════════ 分组 B · 广告购买动线 ══════════════════ */
/** 可售清单来自 RECOMMEND_TYPE_CONFIGS.enabled；人气商家两个频道使用不同真实购买页。 */
const PURCHASE_FLOWS: { type: AlgorithmType; channel: 1 | 2; selection: string; target?: 'store' | 'product' }[] = [
  { type: AlgorithmType.INVINCIBLE_STAR, channel: 1, selection: '方案 × 商圈 × 日期 × 餐段库存格' },
  { type: AlgorithmType.INVINCIBLE_STAR, channel: 2, selection: '方案 × 商圈 × 日期（按天购买，无餐段）' },
  { type: AlgorithmType.HOT_REVIVE_AD, channel: 1, selection: '方案 × 门店商圈 × 日期日历' },
  { type: AlgorithmType.NEW_STORE_AD, channel: 1, selection: '赠送天数 × 投放日期' },
  { type: AlgorithmType.POPULAR_MERCHANT_KA, channel: 1, selection: '外賣皮膚 × 投放日期' },
  { type: AlgorithmType.POPULAR_MERCHANT_KA, channel: 2, selection: '團購皮膚 × 投放日期（独立购买页）' },
  { type: AlgorithmType.TRAFFIC_AD, channel: 1, selection: '流量包或自选曝光量 × 投流时段 × 起投时间' },
  { type: AlgorithmType.TRAFFIC_AD, channel: 2, selection: '團購流量包或自选曝光量 × 起投时间' },
  { type: AlgorithmType.GOLDEN_SIGNBOARD, channel: 1, selection: '合格標籤 × 場景 × 投放日期' },
  { type: AlgorithmType.TIME_SLOT_AD, channel: 1, selection: '推廣時段 × 投放日期' },
  { type: AlgorithmType.INVINCIBLE_STAR, channel: 2, selection: '商品畫筆 × 商圈 × 日期（按天购买）', target: 'product' },
  { type: AlgorithmType.TRAFFIC_AD, channel: 2, selection: '團購商品 × 流量包或自选曝光量 × 起投时间', target: 'product' },
]

const PURCHASE_STATES: { state: MerchantPreviewState; label: string; normal: string; empty?: string; dialog?: string; notes: string }[] = [
  { state: 'normal', label: '正常选购', normal: '广告方案卡 + 类型专属选择区 + 吸底结算栏。', dialog: '—', notes: '保持真实类型形态，不把不同类型套成同一张日期表。' },
  { state: 'loading', label: '加载中', normal: '保留页面结构，选择区显示加载指示。', empty: '—', dialog: '—', notes: '冻结加载瞬间，不能只给加载文案。' },
  { state: 'noStore', label: '未找到门店', normal: '—', empty: '🏪「未找到當前門店」+ 重新登录选店说明。', dialog: '—', notes: '门店缺失是前置缺省，不展示购买控件。' },
  { state: 'noPlans', label: '无可购方案', normal: '—', empty: '当前品牌 / 频道未配价、停售或门店被屏蔽。', dialog: '—', notes: '与加载失败分开出图。' },
  { state: 'noSlots', label: '暂无可购时段', normal: '—', empty: '方案存在，但日期 / 时段 / 库存均为空。', dialog: '—', notes: '保留方案信息，提供重新载入。' },
  { state: 'error', label: '方案或库存加载失败', normal: '—', empty: '⚠️ 加载失败 + 网络 / 权限说明 + 重试。', dialog: '—', notes: '无权限不能显示成无广告。' },
  { state: 'soldOut', label: '停售 / 售罄', normal: '—', empty: '暂停售卖说明 + 查看推广记录。', dialog: '—', notes: '与正常选购同一广告，但不可继续购买。' },
  { state: 'notAllowed', label: '无购买权限', normal: '—', empty: '🔒 暂无购买权限 + 联系管理员 + 重试。', dialog: '—', notes: '权限缺省独立成图。' },
  { state: 'chooseSheet', label: '选择推广浮窗', normal: '背景为正常选购页。', empty: '—', dialog: '半透明遮罩 + 底部「選擇推廣」sheet + 搜索 + 方案列表。', notes: '浮窗必须带背景与遮罩，不能画成独立页面。' },
  { state: 'switchSheet', label: '更换推广二次确认', normal: '背景为已选方案的选购页。', empty: '—', dialog: '遮罩 +「更換推廣？」+ 清空提示 + 取消 / 确认更换。', notes: '冻结二次确认弹层。' },
  { state: 'confirmSheet', label: '确认订单浮窗与倒计时', normal: '背景为已选商品 / 时段页。', empty: '—', dialog: '遮罩 + 底部确认 sheet + 59 秒倒计时 + 明细 + 确认购买。', notes: '倒计时与遮罩必须可见；不是独立整页。' },
  { state: 'submitting', label: '提交中', normal: '背景为已选商品 / 时段页。', empty: '—', dialog: '确认 sheet 保持打开，按钮为「提交中…」且禁用。', notes: '冻结提交中状态以防重复下单。' },
  { state: 'expired', label: '锁定到期', normal: '背景为已选商品 / 时段页。', empty: '—', dialog: '确认 sheet + 00 秒 + 到期提示 + 禁用购买。', notes: '独立呈现倒计时结束异常态。' },
  { state: 'insufficientBalance', label: '余额不足', normal: '已选内容与金额保留。', empty: '—', dialog: '确认浮窗 + 余额不足提示 + 禁用确认购买。', notes: '保留上下文，不清空已选内容。' },
  { state: 'success', label: '购买成功（含推荐）', normal: '成功结果卡 + 查看订单 / 继续购买 + 其他推广方式推荐卡。', empty: '—', dialog: '—', notes: '必须展示完整下半页推荐模块，不得只截成功卡。' },
  { state: 'noExample', label: '未配置示例图', normal: '顶部仅显示当前广告 / 业务频道 / 方案名称，不渲染示例图或占位块。', dialog: '—', notes: '示例图仅在后台配置时展示；未配置是正常购买形态，必须独立出图。' },
  { state: 'detailSheet', label: '选购明细浮窗', normal: '背景为已选内容的选购页。', dialog: '遮罩 + 已选清单 + 原价 / 优惠 / 应付 + 清空 / 确认订单。', notes: '明细是浮层，不是独立页面。' },
  { state: 'batchSheet', label: '批量选择日期浮窗', normal: '背景为正常选购页。', dialog: '遮罩 + 日期范围日历 + 不可选星期 + 确认添加。', notes: '批量选择需独立出图。' },
  { state: 'regionSheet', label: '选择商圈浮窗', normal: '背景为无敌星星选购页。', dialog: '遮罩 + 商圈搜索 + 商圈网格 + 本店标记。', notes: '商圈搜索与选中态同屏冻结。' },
  { state: 'productSheet', label: '选择推广商品浮窗', normal: '背景为团购商品选购页。', dialog: '遮罩 + 商品搜索 + 商品列表 + 已加入标记。', notes: '商品推广专用浮窗。' },
  { state: 'noGift', label: '无可用赠送天数', normal: '—', empty: '新店廣告沒有可用贈送天數，不可選擇日期。', dialog: '—', notes: '新店专属缺省态。' },
  { state: 'noRegion', label: '门店未配置商圈', normal: '—', empty: '盤活復蘇按商圈售賣，請先完成門店商圈配置。', dialog: '—', notes: '盤活復蘇专属缺省态。' },
  { state: 'noQualifiedLabels', label: '无合格招牌标签', normal: '—', empty: '當前門店沒有達到資格的招牌標籤。', dialog: '—', notes: '金字招牌专属资格缺省态。' },
  { state: 'scheduleInvalid', label: '起投时间已失效', normal: '保留已选流量包。', empty: '—', dialog: '起投安排显示失效错误 + 修改入口。', notes: '投流预约时间校验独立出图。' },
  { state: 'channelClosed', label: '门店频道未开通', normal: '保留已选方案。', dialog: '屏内提示门店尚未开通对应业务频道。', notes: '投流频道前置拦截独立出图。' },
  { state: 'inventoryError', label: '库存加载失败', normal: '广告方案卡保留。', empty: '庫存加載失敗 + 重新载入。', dialog: '—', notes: '方案成功但库存失败，与方案失败区分。' },
  { state: 'skinLarge', label: '大图模式', normal: '小图 / 大图切换控件 + 4 套大图皮肤 + 真实海报与商品图预览。', dialog: '—', notes: '人气商家专属；大图模式独立出图，不依赖点击切换。' },
  { state: 'skinPreview', label: '皮肤效果放大预览', normal: '背景为小图模式选购页。', dialog: '半透明遮罩 + 底部「皮膚效果預覽」大图 + 关闭按钮 + 效果说明。', notes: '人气商家专属；必须保留背景变暗与浮层关系。' },
  { state: 'noSkins', label: '暂无可购买皮肤', normal: '保留大小图切换与皮肤页签结构。', empty: '暫無可購買皮膚 + 重试提示。', dialog: '—', notes: '人气商家专属缺省态，不画成整页加载失败。' },
  { state: 'showUnqualified', label: '显示不合格标签', normal: '「隱藏不滿足標籤」开关关闭，列表追加不合格标签及条件入口。', dialog: '—', notes: '金字招牌专属切换态。' },
  { state: 'qualificationSheet', label: '购买条件浮窗', normal: '背景为金字招牌选购页。', dialog: '遮罩 + 購買條件 + 資格門檻說明 + 知道了。', notes: '金字招牌专属点击浮层。' },
  { state: 'dateSyncSheet', label: '复制日期浮窗', normal: '背景为已选日期的金字招牌选购页。', dialog: '遮罩 + 來源日期 + 替換 / 合併 + 接收標籤 + 確認同步。', notes: '金字招牌专属点击浮层。' },
  { state: 'locking', label: '锁定准备中', normal: '已选日期与金额保留。', dialog: '底部确认按钮变为「準備中…」且禁用。', notes: '盘活复苏锁格请求进行中的独立瞬时态。' },
  { state: 'purchasedLoading', label: '已购时段载入中', normal: '时段选择保留，日期区显示加载指示。', dialog: '—', notes: '时段推荐专属，不冻结错误或空态。' },
  { state: 'purchasedError', label: '已购时段载入失败', normal: '时段选择保留。', empty: '日期区失败提示 + 重新载入。', dialog: '—', notes: '时段推荐专属，与无可用时段区分。' },
  { state: 'invalidDates', label: '日期时段失效', normal: '保留原选择。', dialog: '日期区与结算栏显示重新选择提示。', notes: '时段推荐专属校验态。' },
  { state: 'scheduledStart', label: '预约起投', normal: '起投方式选中「自定義日期」，显示预约日期与修改入口。', dialog: '—', notes: '投流专属切换态；正常选购展示立即投流。' },
  { state: 'allDayTraffic', label: '全天投流', normal: '投流时段选中「全天投流」，预约态显示日期与时刻。', dialog: '—', notes: '仅门店投流适用，商品投流无时段语义。' },
  { state: 'detailLoading', label: '流量包载入中', normal: '方案卡保留，套餐区显示加载指示。', dialog: '—', notes: '投流专属，与方案加载区分。' },
  { state: 'detailError', label: '流量包载入失败', normal: '方案卡保留。', empty: '流量包失败提示 + 重新载入。', dialog: '—', notes: '投流专属二级加载失败。' },
  { state: 'noTiers', label: '暂无可售套餐', normal: '保留购买方式切换。', empty: '當前定價未配置可售檔位，可切換自選曝光量。', dialog: '—', notes: '投流专属空态。' },
  { state: 'noProducts', label: '暂无可投商品', normal: '保留方案与套餐区。', empty: '當前集團暫無可投團購商品。', dialog: '—', notes: '仅团购商品投流适用。' },
  { state: 'mainPeriodMissing', label: '主营时段缺失', normal: '保留套餐选择。', dialog: '主營時段尚未同步，請選擇全天投流。', notes: '仅门店投流适用。' },
  { state: 'customQtyInvalid', label: '曝光量校验失败', normal: '自選曝光量输入 5550。', dialog: '步長校验错误 + 结算栏禁用。', notes: '投流专属输入校验态。' },
]

function purchaseDocs(): MerchantScreenDoc[] {
  const docs: MerchantScreenDoc[] = []
  PURCHASE_FLOWS.forEach(({ type, channel, selection, target = 'store' }) => {
    const flowName = `${type === AlgorithmType.POPULAR_MERCHANT_KA ? `人氣商家（${channel === 2 ? '到店' : '到家'}）` : adTypeLabel(type)}${target === 'product' ? '（商品推廣）' : ''}`
    const flowKey = `${type}.${channel}.${target}`
    PURCHASE_STATES.forEach(({ state, label, normal, empty, dialog, notes }) => {
      const applicable = (state !== 'noGift' || type === AlgorithmType.NEW_STORE_AD)
        && (state !== 'noRegion' || type === AlgorithmType.HOT_REVIVE_AD)
        && (state !== 'noQualifiedLabels' || type === AlgorithmType.GOLDEN_SIGNBOARD)
        && (!['scheduleInvalid', 'channelClosed'].includes(state) || type === AlgorithmType.TRAFFIC_AD)
        && (state !== 'expired' || type === AlgorithmType.INVINCIBLE_STAR || type === AlgorithmType.HOT_REVIVE_AD)
        && (state !== 'insufficientBalance' || type !== AlgorithmType.NEW_STORE_AD)
        && (!['skinLarge', 'skinPreview', 'noSkins'].includes(state) || type === AlgorithmType.POPULAR_MERCHANT_KA)
        && (!['showUnqualified', 'qualificationSheet', 'dateSyncSheet'].includes(state) || type === AlgorithmType.GOLDEN_SIGNBOARD)
        && (state !== 'locking' || type === AlgorithmType.HOT_REVIVE_AD)
        && (!['purchasedLoading', 'purchasedError', 'invalidDates'].includes(state) || type === AlgorithmType.TIME_SLOT_AD)
        && (!['scheduledStart', 'detailLoading', 'detailError', 'noTiers', 'customQtyInvalid'].includes(state) || type === AlgorithmType.TRAFFIC_AD)
        && (state !== 'allDayTraffic' || type === AlgorithmType.TRAFFIC_AD && target === 'store')
        && (state !== 'noProducts' || type === AlgorithmType.TRAFFIC_AD && target === 'product')
        && (state !== 'mainPeriodMissing' || type === AlgorithmType.TRAFFIC_AD && target === 'store')
      const sheetApplicable = !['regionSheet', 'productSheet', 'batchSheet'].includes(state)
        || (state === 'regionSheet' && type === AlgorithmType.INVINCIBLE_STAR)
        || (state === 'productSheet' && target === 'product')
        || (state === 'batchSheet' && type !== AlgorithmType.TRAFFIC_AD && type !== AlgorithmType.POPULAR_MERCHANT_KA)
      if (!applicable || !sheetApplicable) return
      const success = state === 'success'
      docs.push({ key: `buy.${flowKey}.${state}`, group: '购买动线',
        name: `${flowName} · ${label}`, path: `商戶通首頁 → ${flowName} → ${selection}${success ? ' → 購買成功' : ''}`,
        trigger: success ? '服务端返回成交快照后进入成功页' : `购买${flowName}时进入${label}`, normal, empty,
        dialog: state === 'confirmSheet' && type !== AlgorithmType.INVINCIBLE_STAR && type !== AlgorithmType.HOT_REVIVE_AD
          ? '遮罩 + 底部确认 sheet + 明细 + 确认购买（該類型無鎖格倒計時）。' : dialog,
        designNotes: `${notes} 本图对应：${selection}。`, renderer: success ? 'purchaseSuccess' : 'buyFlow',
        preview: { channel, state, adType: type, variant: target } })
    })
    if (type === AlgorithmType.TRAFFIC_AD) docs.push({ key: `buy.${flowKey}.scheduleSheet`, group: '购买动线',
      name: `${flowName} · 投流日期时间浮窗`, path: `商戶通首頁 → ${flowName} → 投放時機 → 自定義日期`,
      trigger: '点击起投日期时间选择', normal: '背景为投流方案与投放时机页。', dialog: '遮罩 + 日期条 + 时刻网格 + 起投安排 + 确定时间。',
      designNotes: '日期与时刻同屏冻结；不可用日期禁用，选中时刻高亮。', renderer: 'buyFlow', preview: { channel, state: 'scheduleSheet', adType: type, variant: target } })
    if (type === AlgorithmType.TRAFFIC_AD) docs.push({ key: `buy.${flowKey}.custom`, group: '购买动线',
      name: `${flowName} · 自选曝光量`, path: `商戶通首頁 → ${flowName} → 自選曝光量`,
      trigger: '切换购买方式为自选曝光量', normal: '曝光量步进器 + 单价 + 合计 + 投放时机 + 结算栏。',
      designNotes: '自选量与推荐套餐是两种真实选购形态，分别出图。', renderer: 'buyFlow', preview: { channel, state: 'customQty', adType: type, variant: target } })
    if (type === AlgorithmType.TIME_SLOT_AD) docs.push({ key: `buy.${flowKey}.deliveryOnly`, group: '购买动线',
      name: '時段推薦 · 团购入口不支持', path: '團購到店商戶通 → 時段推薦', trigger: '从团购入口进入时段推荐',
      normal: '—', empty: '僅支持外賣到家購買，引导返回外卖到家。', designNotes: '频道限制独立成图，不展示外卖购买控件。',
      renderer: 'buyFlow', preview: { channel: 2, state: 'deliveryOnly', adType: type } })
  })
  return docs
}

function adTypeLabel(type: number): string {
  return ({ [AlgorithmType.INVINCIBLE_STAR]: '無敵星星', [AlgorithmType.HOT_REVIVE_AD]: '盤活復蘇',
    [AlgorithmType.NEW_STORE_AD]: '新店廣告', [AlgorithmType.TRAFFIC_AD]: '投流廣告',
    [AlgorithmType.GOLDEN_SIGNBOARD]: '金字招牌', [AlgorithmType.TIME_SLOT_AD]: '時段推薦' } as Record<number, string>)[type] ?? `廣告 ${type}`
}

export const PURCHASE_DOCS: MerchantScreenDoc[] = [
  { key: 'intro.normal', group: '购买动线', renderer: 'intro', name: '活动介绍页 · 有介绍图',
    path: '商戶通首頁 → 已配置介紹圖的廣告 → 活動介紹', trigger: '展示配置含 introImg',
    normal: '完整長介紹圖 + 底部懸浮「購買廣告」按鈕。',
    empty: '後台未配置介紹圖時不會出現本頁，也不存在「無介紹圖」佔位頁；首頁直接跳過活動介紹頁並進入購買頁。',
    designNotes: '有圖才進入介紹頁；長圖內容必須完整呈現，購買按鈕懸浮固定在圖上。盤活復蘇等類型後台未配置介紹圖時，直接跳過活動介紹頁並進入購買頁，不再重複出一張相同的購買頁圖。', preview: { channel: 1, state: 'normal' } },
  ...purchaseDocs(),
]

/* ══════════════════ 分组 C · 账户与明细 ══════════════════ */
const ACCOUNT_BASE_DOCS: MerchantScreenDoc[] = [
  {
    key: 'weightScore.normal', group: '账户与明细', renderer: 'weightScore',
    name: '自然流量权重分详情 · 正常',
    path: '商戶通首頁 → 權重分 / 區域排名指標卡',
    trigger: '分数链路就绪（非加载 / 非失败 / 业务开启）',
    normal: '顶部总览卡（综合权重分 + 区域排名 + 排名变化趋势）+ 计分项明细列表（按入口频道平铺，只展示名称 / 得分 / 商家说明）。',
    empty: '—',
    dialog: '—',
    designNotes: '只虚拟展示分数与派生排名，不使用配置分值 / 样例门店冒充业务资料；距离分（依赖用户位置）在商家详情隐藏。',
    preview: { channel: 1, state: 'normal' },
  },
  {
    key: 'weightScore.notEnabled', group: '账户与明细', renderer: 'weightScore',
    name: '权重分 · 暂未开通业务（缺省）',
    path: '同「權重分詳情」',
    trigger: '门店尚未开通该业务（外卖到家 / 团购到店）',
    normal: '—',
    empty: '居中空态：图标 +「暫未開通外賣到家/團購到店業務」+ 说明「開通後即可查看綜合得分、區域排名及計分項」。',
    dialog: '—',
    designNotes: '业务名随入口频道切换（外卖到家 / 团购到店）；与「加载失败」是两种不同缺省，需分开出图。',
    preview: { channel: 1, state: 'notEnabled' },
  },
  {
    key: 'weightScore.error', group: '账户与明细', renderer: 'weightScore',
    name: '权重分 · 门店资料加载失败',
    path: '同「權重分詳情」',
    trigger: '门店 / 计分目录接口不可用',
    normal: '—',
    empty: '顶部提示「門店資料載入失敗，請重新載入。」+「重新載入」按钮；得分与排名显示 --。',
    dialog: '—',
    designNotes: '接口不可用时得分 / 排名仍显示 --，不伪造零。',
    preview: { channel: 1, state: 'error' },
  },
  {
    key: 'weightScore.loading', group: '账户与明细', renderer: 'weightScore',
    name: '权重分 · 载入配置中',
    path: '同「權重分詳情」',
    trigger: '首次进入取数未返回',
    normal: '顶部总览卡照常，下方提示「載入配置中…」+ Spin。',
    empty: '—',
    dialog: '—',
    designNotes: '加载提示与失败提示同位（ap-ws-config-note），仅文案 / 图标不同。',
    preview: { channel: 1, state: 'loading' },
  },
  {
    key: 'balance.normal', group: '账户与明细', renderer: 'balance',
    name: '虚拟推广金账户 · 正常',
    path: '商戶通首頁 → 推廣金 Hero「查看賬戶明細」',
    trigger: '集团 + 品牌上下文就绪，存在交易流水',
    normal: '顶部余额 Hero（暖橙金 + 钱包插画 + 隐藏余额，余额下方含「實收剩餘／贈送剩餘」拆分行）+ 交易类型横向筛选（全部 / 充值 / 消費 / 退款 / 轉帳 / 扣款）+ 日期区间 + 明细分页列表（滚动到底自动加载）。',
    empty: '—',
    dialog: '自定义日期区间不完整 / 开始晚于结束 → 屏内 toast；筛选底部 sheet。',
    designNotes: '明细为空就显示空态，不填充演示流水；接口失败（含无后台财务菜单权限 403）显示失败态 + 重试，不把「没权限」渲染成「没有交易」。',
    preview: { channel: 1, state: 'normal' },
  },
  {
    key: 'balance.noGroup', group: '账户与明细', renderer: 'balance',
    name: '推广金账户 · 未识别集团（缺省）',
    path: '同「虛擬推廣金賬戶」',
    trigger: '集团编码缺失 / 无法解析',
    normal: '—',
    empty: '💳 空态：「未識別集團，暫無法查詢明細」+「請聯繫管理員核對門店所屬集團」。',
    dialog: '—',
    designNotes: '集团缺失时不发起查询、不伪造流水；与「无交易」空态区分。',
    preview: { channel: 1, state: 'noGroup' },
  },
  {
    key: 'balance.error', group: '账户与明细', renderer: 'balance',
    name: '推广金账户 · 加载失败',
    path: '同「虛擬推廣金賬戶」',
    trigger: '明细接口失败（含 403 无权限）',
    normal: '—',
    empty: '失败态 +「重新載入」。',
    dialog: '—',
    designNotes: '失败态与空态文案 / 图标不同，UI 需分别出图。',
    preview: { channel: 1, state: 'error' },
  },
  {
    key: 'balance.empty', group: '账户与明细', renderer: 'balance',
    name: '推广金账户 · 暂无交易（空数据）',
    path: '同「虛擬推廣金賬戶」',
    trigger: '查询区间内无流水',
    normal: '—',
    empty: '列表区空态（保留余额 Hero 与筛选，仅明细区为空）。',
    dialog: '—',
    designNotes: '空数据只置空明细区，不整页替换；可切换日期 / 类型再看。',
    preview: { channel: 1, state: 'empty' },
  },
  {
    key: 'balance.chooseSheet', group: '账户与明细', renderer: 'balance',
    name: '推广金账户 · 筛选底部弹出',
    path: '同「虛擬推廣金賬戶」→ 篩選',
    trigger: '点击筛选按钮',
    normal: '底部 sheet：交易类型 / 转账方向 / 广告类型 / 扣款方式 / 日期区间 + 重置 / 確定。',
    empty: '—',
    dialog: '日期校验（区间不完整 / 开始晚于结束）在确认时以 toast 拦截，不落库。',
    designNotes: '选扣款方式会自动收敛交易类型为「扣款」；sheet 为屏内自绘弹层。',
    preview: { channel: 1, state: 'chooseSheet' },
  },
  {
    key: 'gift.normal', group: '账户与明细', renderer: 'gift',
    name: '可用赠送明细 · 正常',
    path: '商戶通首頁 → 可用贈送指標卡',
    trigger: '门店 + 业务分类（到家 / 到店）就绪，存在赠送额度',
    normal: '顶部赠送汇总（天数 / 曝光）+ 逐笔到账记录列表 + 消费流水列表（按类型 / 日期筛选，分页）。',
    empty: '—',
    dialog: '筛选底部 sheet + 日期区间。',
    designNotes: 'businessType 决定读哪一侧额度（到家=外賣 / 到店=團購），两侧额度互不相通；到期提醒天数取系统规则。',
    preview: { channel: 1, state: 'normal' },
  },
  {
    key: 'gift.empty', group: '账户与明细', renderer: 'gift',
    name: '可用赠送 · 暂无赠送（空数据）',
    path: '同「可用贈送」',
    trigger: '该门店 / 业务无可用赠送批次',
    normal: '—',
    empty: '🎁 空态（EmptyRows）：标题 + 描述，分别用于「无到账记录」与「无消费流水」。',
    dialog: '—',
    designNotes: '汇总为 0 天且 0 曝光时按无赠送呈现；空态与失败态不同文案。',
    preview: { channel: 1, state: 'empty' },
  },
  {
    key: 'gift.error', group: '账户与明细', renderer: 'gift',
    name: '可用赠送 · 加载失败',
    path: '同「可用贈送」',
    trigger: '赠送记录 / 流水接口失败',
    normal: '—',
    empty: '失败态（EmptyRows 变体）+「重新載入」。',
    dialog: '—',
    designNotes: '把「没权限」渲染成失败态 + 重试，不渲染成「没有赠送」。',
    preview: { channel: 1, state: 'error' },
  },
  {
    key: 'gift.chooseSheet', group: '账户与明细', renderer: 'gift',
    name: '可用赠送 · 筛选底部弹出',
    path: '同「可用贈送」→ 篩選',
    trigger: '点击筛选',
    normal: '底部 sheet：交易类型 / 广告类型 / 日期区间 + 重置 / 確定。',
    empty: '—',
    dialog: '日期校验以行内错误文案提示（filterError）。',
    designNotes: '可赠广告类型按业务分类过滤，团购入口不列从未发放过的新店广告。',
    preview: { channel: 1, state: 'chooseSheet' },
  },
]

const ACCOUNT_EXTRA_DOCS: MerchantScreenDoc[] = [
  ...([1, 2] as const).flatMap(channel => {
    const portal = channel === 2 ? '團購到店' : '外賣到家'
    const weightStates: MerchantPreviewState[] = ['normal', 'notEnabled', 'error', 'loading', 'activityExpanded']
    const weightDocs = weightStates.filter(state => !(channel === 1 && state === 'normal')).map(state => ({ key: `weightScore.${state}.${channel}`,
      group: '账户与明细' as const, renderer: 'weightScore' as const, name: `權重分（${portal}） · ${STATE_LABEL[state]}`,
      path: `${portal}商戶通 → 權重分 / 區域排名`, trigger: STATE_LABEL[state],
      normal: state === 'normal' || state === 'activityExpanded' ? '總覽卡 + 計分項列表；活動明細展開態保留參與活動與得分區域。' : '—',
      empty: state === 'notEnabled' ? `暫未開通${portal}業務。` : state === 'error' ? '門店資料載入失敗 + 重新載入。' : '—',
      dialog: state === 'activityExpanded' ? '活動計分項展開，顯示活動列表與暫無記錄說明。' : '—',
      designNotes: '兩個業務頻道的計分目錄與未開通文案不同，分別出圖。', preview: { channel, state } }))
    const giftStates: MerchantPreviewState[] = ['normal', 'giftZero', 'empty', 'error', 'chooseSheet', 'loading', 'summaryLoading',
      'partialError', 'loadMoreFailed', 'detailsOpen', 'dateRangeSheet', 'filterError', 'incomingOnly', 'consumeOnly', 'deductOnly', 'expireOnly', 'refundOnly']
    const giftDocs = giftStates.filter(state => !(channel === 1 && ['normal', 'giftZero', 'empty', 'error', 'chooseSheet'].includes(state))).map(state => ({ key: `gift.${state}.${channel}`,
      group: '账户与明细' as const, renderer: 'gift' as const, name: `可用贈送（${portal}） · ${STATE_LABEL[state]}`,
      path: `${portal}商戶通 → 可用贈送`, trigger: STATE_LABEL[state],
      normal: ['normal', 'detailsOpen', 'incomingOnly', 'consumeOnly', 'deductOnly', 'expireOnly', 'refundOnly', 'loadMoreFailed'].includes(state) ? '匯總 + 額度格 + 交易篩選 + 贈送明細。' : '—',
      empty: state === 'giftZero' ? '匯總與額度均為 0。' : state === 'empty' ? '贈送明細為空。' : state === 'error' ? '匯總與明細加載失敗。' : '—',
      dialog: ['chooseSheet', 'dateRangeSheet', 'filterError'].includes(state) ? '篩選 / 日期浮層與校驗狀態。' : '—',
      designNotes: state === 'partialError' ? '一部分接口失敗但另一部分仍可展示，需獨立出圖。' : state === 'detailsOpen' ? '明細展開後顯示記錄編號、到賬 / 扣減時間與到期時間。' : '按業務頻道隔離額度與可贈類型。', preview: { channel, state } }))
    return [...weightDocs, ...giftDocs]
  }),
  ...([
    { state: 'loading', label: '明細加载中', normal: '餘額 Hero 與篩選保留，列表顯示骨架。' },
    { state: 'hiddenBalance', label: '餘額隱藏', normal: '餘額與實收／贈送剩餘拆分顯示 ******。' },
    { state: 'metricsEmpty', label: '餘額未知', normal: '餘額顯示 --，明細仍可查看。' },
    { state: 'dateRangeSheet', label: '自定義日期浮層', normal: '背景為篩選面板。', dialog: '日期範圍日曆 + 確認。' },
    { state: 'filterError', label: '日期不完整提示', normal: '自定義日期未選完整。', dialog: '屏內 toast 提示，篩選面板保持打開。' },
    { state: 'detailsOpen', label: '交易明細展開', normal: '點擊交易行展開規定字段。' },
    { state: 'loadMoreFailed', label: '載入更多失敗', normal: '已有明細保留，底部顯示重試。' },
  ] as const).map(item => ({ key: `balance.${item.state}`, group: '账户与明细' as const, renderer: 'balance' as const,
    name: `推廣金賬戶 · ${item.label}`, path: '商戶通首頁 → 查看賬戶明細', trigger: item.label,
    normal: item.normal, dialog: 'dialog' in item ? item.dialog : '—', designNotes: '加載、隱藏、校驗與展開狀態均獨立出圖。', preview: { channel: 1 as const, state: item.state } })),
  { key: 'balance.transfer', group: '账户与明细', renderer: 'balance', name: '推廣金賬戶 · 轉帳方向篩選',
    path: '商戶通首頁 → 查看賬戶明細 → 轉帳', trigger: '交易類型選擇轉帳', normal: '顯示轉入 / 轉出二級分段篩選。',
    designNotes: '轉帳方向是真實二級篩選形態，需獨立出圖。', preview: { channel: 1, state: 'normal', variant: 'transfer' } },
]

export const ACCOUNT_DOCS: MerchantScreenDoc[] = [...ACCOUNT_BASE_DOCS, ...ACCOUNT_EXTRA_DOCS]

/* ══════════════════ 分组 D · 推广记录 ══════════════════ */
const RECORDS_BASE_DOCS: MerchantScreenDoc[] = [
  {
    key: 'orders.normal', group: '推广记录', renderer: 'orders',
    name: '推广记录列表 · 正常',
    path: '商戶通首頁 → 推廣中指標卡 / 廣告卡「查看訂單」',
    trigger: '存在推广订单',
    normal: '状态页签（全部 / 待推廣 / 推廣中 / 已完成 / 已退款）+ 广告类型 / 日期筛选 + 订单卡片列表（类型 / 金额 / 时间 / 状态徽标），滚动分页。',
    empty: '—',
    dialog: '筛选底部 sheet；日期区间校验 toast。',
    designNotes: '状态徽标色复用后台订单口径；列表按类型分派展示字段（星星用格子、复苏 / 新店用天数、人气用皮肤、招牌用标签、商品用商品行）。',
    preview: { channel: 1, state: 'normal' },
  },
  {
    key: 'orders.loading', group: '推广记录', renderer: 'orders',
    name: '推广记录 · 载入中',
    path: '同「推廣記錄」',
    trigger: '首次进入取数未返回',
    normal: '页签 / 筛选照常，列表区 Spin。',
    empty: '—',
    dialog: '—',
    designNotes: '加载只替换列表区，保留页签结构。',
    preview: { channel: 1, state: 'loading' },
  },
  {
    key: 'orders.empty', group: '推广记录', renderer: 'orders',
    name: '推广记录 · 空数据（按页签）',
    path: '同「推廣記錄」',
    trigger: '当前页签无订单',
    normal: '—',
    empty: '🧾 空态，文案随页签不同（emptyAll / emptyPending / emptyActive / emptyCompleted / emptyRefunded）。',
    dialog: '—',
    designNotes: '五个页签各有独立空态文案，UI 需分别给定。',
    preview: { channel: 1, state: 'empty' },
  },
  {
    key: 'orders.error', group: '推广记录', renderer: 'orders',
    name: '推广记录 · 加载失败',
    path: '同「推廣記錄」',
    trigger: '订单列表接口失败',
    normal: '—',
    empty: '⚠️ 失败态 +「重新載入」。',
    dialog: '—',
    designNotes: '失败态与空态区分；重试仅重取当前页签。',
    preview: { channel: 1, state: 'error' },
  },
  {
    key: 'orders.chooseSheet', group: '推广记录', renderer: 'orders',
    name: '推广记录 · 筛选底部弹出',
    path: '同「推廣記錄」→ 篩選',
    trigger: '点击筛选',
    normal: '底部 sheet：状态页签 + 广告类型 + 日期区间 + 重置 / 確定。',
    empty: '—',
    dialog: '日期区间不完整 / 开始晚于结束 → toast。',
    designNotes: '从购买页进入时预置广告类型并默认「全部」状态。',
    preview: { channel: 1, state: 'chooseSheet' },
  },
  {
    key: 'orderDetail.normal', group: '推广记录', renderer: 'orderDetail',
    name: '订单详情 · 正常',
    path: '推廣記錄 → 訂單卡',
    trigger: '订单存在',
    normal: '订单概要（编号 / 类型 / 金额 / 状态 / 门店 / 时段）+「訂單 / 推廣」两页签 + 推广效果（图表 / 列表 / 曝光路径入口）。',
    empty: '—',
    dialog: '退款入口仅在 refundEnabled=1 且订单有效（待推廣 / 推廣中）时出现。',
    designNotes: '本批不新增后端字段，按类型分派展示既有数据；多商品订单按商品行退款，单商品 / 门店走整单退款。',
    preview: { channel: 1, state: 'normal' },
  },
  {
    key: 'orderDetail.error', group: '推广记录', renderer: 'orderDetail',
    name: '订单详情 · 加载失败',
    path: '同「訂單詳情」',
    trigger: '订单详情接口失败',
    normal: '—',
    empty: '失败态 + 重试。',
    dialog: '—',
    designNotes: '失败态与「订单不存在」区分；退款预估取不到时明确提示实付不代表退款金额。',
    preview: { channel: 1, state: 'error' },
  },
  {
    key: 'orderDetail.refund', group: '推广记录', renderer: 'orderRefund',
    name: '订单详情 · 退款二次确认（弹窗）',
    path: '訂單詳情 →「退款」',
    trigger: '点退款入口',
    normal: '退款预估面板（费率 / 扣费金额 / 预计到帐金额）+ 取消 / 确认退款；退款金额由后端按取消扣费梯度裁决。',
    empty: '退款规则未取得 / 未取得退款预估 → 错误提示 + 重试。',
    dialog: '壳内自绘居中确认弹窗（例外登记见 MerchantApp 文件头），焦点陷阱 + Esc 关闭。',
    designNotes: 'refundEnabled=2 显示「不允许退款」；newStore 模式仅展示说明不可自定义金额。',
    preview: { channel: 1, state: 'refundSheet' },
  },
  {
    key: 'promoPaths.normal', group: '推广记录', renderer: 'promoPaths',
    name: '曝光路径明细 · 正常',
    path: '訂單詳情 → 推廣頁簽 → 曝光路徑',
    trigger: '查看某推广记录的曝光归因',
    normal: '汇总（曝光 / 点击 / 点击率）+ 按策略占比排序的路径列表 + 未归因曝光 / 点击。',
    empty: '无路径数据时列表区提示空态。',
    dialog: '—',
    designNotes: '共享快照路径由服务端保存并对账，前端不得重新随机生成。',
    preview: { channel: 1, state: 'normal' },
  },
]

const RECORD_TYPE_DOCS: MerchantScreenDoc[] = [
  ...HOME_CARD_TYPES.map(type => ({ key: `orderDetail.type.${type}.1`, group: '推广记录' as const, renderer: 'orderDetail' as const,
    name: `${adTypeLabel(type)}訂單詳情`, path: '推廣記錄 → 訂單卡', trigger: '查看該類型訂單',
    normal: '訂單概要 + 按類型分派的購買明細 + 退款規則。', designNotes: '不同廣告類型的購買明細字段不同，逐類出圖。',
    preview: { channel: 1 as const, state: 'normal' as const, adType: type } })),
  ...[AlgorithmType.INVINCIBLE_STAR, AlgorithmType.TRAFFIC_AD, AlgorithmType.POPULAR_MERCHANT_KA].map(type => ({ key: `orderDetail.type.${type}.2`, group: '推广记录' as const, renderer: 'orderDetail' as const,
    name: `${adTypeLabel(type)}訂單詳情（到店）`, path: '到店商戶通 → 推廣記錄 → 訂單卡', trigger: '查看團購到店訂單',
    normal: '團購頻道訂單概要與購買明細。', designNotes: '到店訂單使用團購頻道與字段口徑。', preview: { channel: 2 as const, state: 'normal' as const, adType: type } })),
  { key: 'orderDetail.product', group: '推广记录', renderer: 'orderDetail', name: '商品推廣訂單詳情（多商品）',
    path: '到店商戶通 → 商品推廣 → 推廣記錄 → 訂單卡', trigger: '查看多商品團購訂單',
    normal: '所屬集團 + 逐商品明細 + 每行退款入口。', designNotes: '多商品訂單按商品行退款，與門店整單退款不同。',
    preview: { channel: 2, state: 'normal', adType: AlgorithmType.INVINCIBLE_STAR, variant: 'product' } },
]

const RECORD_EXTRA_DOCS: MerchantScreenDoc[] = [
  ...([1, 2] as const).flatMap(channel => {
    const portal = channel === 2 ? '到店' : '到家'
    const orderStates: { state: MerchantPreviewState; variant?: string; label: string }[] = [
      { state: 'normal', variant: 'all', label: '全部頁簽' }, { state: 'normal', variant: 'pending', label: '待推廣頁簽' },
      { state: 'normal', variant: 'active', label: '推廣中頁簽' }, { state: 'normal', variant: 'completed', label: '已完成頁簽' }, { state: 'normal', variant: 'refunded', label: '已退款頁簽' },
      { state: 'loading', label: '載入中' }, { state: 'error', label: '加載失敗' }, { state: 'chooseSheet', label: '篩選浮窗' },
      { state: 'dateRangeSheet', label: '自定義日期浮層' }, { state: 'filterError', label: '日期校驗提示' }, { state: 'loadingMore', label: '載入更多' },
      { state: 'emptyAll', label: '全部空態' }, { state: 'emptyPending', label: '待推廣空態' }, { state: 'emptyActive', label: '推廣中空態' },
      { state: 'emptyCompleted', label: '已完成空態' }, { state: 'emptyRefunded', label: '已退款空態' },
    ]
    return orderStates.filter(item => !(channel === 1 && (item.state === 'normal' && !item.variant || item.state === 'loading' || item.state === 'error' || item.state === 'chooseSheet'))).map(item => ({ key: `orders.${item.state}.${item.variant ?? 'default'}.${channel}`,
      group: '推广记录' as const, renderer: 'orders' as const, name: `推廣記錄（${portal}） · ${item.label}`,
      path: `${portal}商戶通 → 推廣記錄`, trigger: item.label,
      normal: item.state === 'normal' || item.state === 'loadingMore' ? '狀態頁簽 + 篩選 + 訂單卡列表。' : '—',
      empty: item.state.startsWith('empty') ? '當前頁簽無訂單，空態文案隨頁簽變化。' : item.state === 'error' ? '加載失敗 + 重新載入。' : '—',
      dialog: ['chooseSheet', 'dateRangeSheet', 'filterError'].includes(item.state) ? '篩選浮層 / 日期校驗。' : '—',
      designNotes: '五個狀態頁簽的正常態與空態都分別出圖。', preview: { channel, state: item.state, variant: item.variant } }))
  }),
  ...([
    { state: 'loading', label: '訂單詳情載入中' }, { state: 'promotionChart', label: '推廣趨勢圖' }, { state: 'promotionList', label: '推廣明細表' },
    { state: 'promotionPending', label: '待推廣無數據' }, { state: 'promotionEmpty', label: '推廣無數據' },
    { state: 'refundSheet', label: '退款二次確認' }, { state: 'refundLoading', label: '退款預估載入中' }, { state: 'refundError', label: '退款預估失敗' },
    { state: 'refundNotAllowed', label: '不允許退款' }, { state: 'refundSubmitting', label: '退款提交中' },
  ] as const).map(item => ({ key: `orderDetail.state.${item.state}`, group: '推广记录' as const, renderer: 'orderRefund' as const,
    name: `訂單詳情 · ${item.label}`, path: '推廣記錄 → 訂單詳情', trigger: item.label,
    normal: item.state.startsWith('promotion') ? '訂單頭部 + 推廣數據區。' : item.state.startsWith('refund') ? '訂單詳情 + 退款浮層。' : '—',
    empty: item.state === 'promotionPending' ? '待推廣說明，無趨勢數據。' : item.state === 'promotionEmpty' ? '暫無推廣數據。' : '—',
    dialog: item.state.startsWith('refund') ? '退款預估 / 錯誤 / 不允許 / 提交中形態。' : '—',
    designNotes: '訂單信息與推廣數據兩個頁簽、退款所有分支均獨立出圖。',
    preview: { channel: 1 as const, state: item.state, adType: AlgorithmType.INVINCIBLE_STAR } })),
  { key: 'orderDetail.refundNewStore', group: '推广记录', renderer: 'orderRefund', name: '新店訂單 · 退款說明浮層',
    path: '推廣記錄 → 新店訂單 → 退款', trigger: '新店訂單退款', normal: '按贈送天數顯示退款說明，不顯示金額輸入。',
    designNotes: '新店退款模式獨立出圖。', preview: { channel: 1, state: 'refundNewStore', adType: AlgorithmType.NEW_STORE_AD } },
  { key: 'orderDetail.refundProduct', group: '推广记录', renderer: 'orderRefund', name: '商品訂單 · 單商品退款浮層',
    path: '到店商品推廣 → 訂單詳情 → 商品行退款', trigger: '多商品訂單按單商品退款', normal: '商品名稱 + 該商品實付 + 退款預估。',
    designNotes: '逐商品退款與整單退款分別出圖。', preview: { channel: 2, state: 'refundProduct', adType: AlgorithmType.INVINCIBLE_STAR, variant: 'product' } },
  { key: 'orderDetail.renew', group: '推广记录', renderer: 'orderDetail', name: '人氣商家訂單 · 續購入口',
    path: '推廣記錄 → 人氣商家訂單詳情', trigger: '人氣商家有效訂單', normal: '訂單明細 + 續購 / 退款操作。',
    designNotes: '續購僅人氣商家出現，需獨立出圖。', preview: { channel: 1, state: 'renew', adType: AlgorithmType.POPULAR_MERCHANT_KA } },
  ...(['empty', 'loading', 'error'] as const).map(state => ({ key: `promoPaths.${state}`, group: '推广记录' as const, renderer: 'promoPaths' as const,
    name: `曝光路徑 · ${STATE_LABEL[state]}`, path: '訂單詳情 → 推廣數據 → 曝光路徑', trigger: STATE_LABEL[state],
    normal: '曝光 / 點擊 / CTR + 策略路徑佔比 + 未歸因。',
    empty: state === 'empty' ? '暫無曝光路徑數據。' : state === 'error' ? '推廣報表加載失敗 + 重試。' : '—',
    designNotes: '路徑頁的正常、空、加載與失敗分別出圖。', preview: { channel: 1 as const, state } })),
]

export const RECORDS_DOCS: MerchantScreenDoc[] = [...RECORDS_BASE_DOCS, ...RECORD_TYPE_DOCS, ...RECORD_EXTRA_DOCS]

/** 全部交付文档默认值（阶段2 追加其他分组数组并在下方合并） */
export const MERCHANT_SCREEN_DOCS: MerchantScreenDoc[] = [
  ...HOME_DOCS,
  ...PURCHASE_DOCS,
  ...ACCOUNT_DOCS,
  ...RECORDS_DOCS,
]

/** 分組 localStorage key（與用戶端同規則，改默認值即讓舊緩存失效） */
const STORAGE_VERSION = 7
function storageKey(group: MerchantDeliveryGroup): string {
  return `app-preview:merchant-docs:v${STORAGE_VERSION}:${group}`
}

/** 讀取某分組文檔：優先本地覆蓋，結構不符回落默認值 */
export function loadDocs(group: MerchantDeliveryGroup): MerchantScreenDoc[] {
  const defaults = MERCHANT_SCREEN_DOCS.filter((doc) => doc.group === group)
  try {
    const raw = localStorage.getItem(storageKey(group))
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as MerchantScreenDoc[]
    if (!Array.isArray(parsed) || !parsed.every((item) => item && typeof item.key === 'string')) return defaults
    return parsed
  } catch {
    return defaults
  }
}

/** 保存某分組文檔覆蓋（原地板編輯寫回） */
export function saveDocs(group: MerchantDeliveryGroup, docs: MerchantScreenDoc[]): void {
  try {
    localStorage.setItem(storageKey(group), JSON.stringify(docs))
  } catch {
    // 存儲不可用：僅丟棄本次編輯，不影響預覽
  }
}

/** 復位某分組到默認值 */
export function resetDocs(group: MerchantDeliveryGroup): void {
  try {
    localStorage.removeItem(storageKey(group))
  } catch {
    // 忽略
  }
}

/** 按預覽規格取狀態徽標色（說明面板 / 畫像 caption 復用） */
export function stateBadgeTone(state: MerchantPreviewState | undefined): 'ok' | 'warn' | 'danger' | 'muted' {
  switch (state) {
    case 'normal':
      return 'ok'
    case 'error':
      return 'danger'
    case 'empty':
    case 'noBrand':
    case 'noActivation':
    case 'metricsEmpty':
    case 'noStore':
    case 'noGroup':
    case 'notEnabled':
      return 'warn'
    default:
      return 'muted'
  }
}
