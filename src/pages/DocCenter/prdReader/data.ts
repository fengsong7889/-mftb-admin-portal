/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 阅读版数据层（本地种子 + localStorage 覆盖层）。
 *
 * 定位（第二阶段后）：本文件是**离线降级层**——后端 `/api/doc/v3/prd/*` 可达时由
 * `api.ts` + `store.ts` 供真实数据，不可达（未启动后端 / 静态部署）时按同一套口径回落到这里，
 * 保证界面全链路仍可操作。旧广告 PRD 库（docPrdLibrary + doc_ad_prd 表）已于 2026-11 整体下线。
 */
import dayjs from 'dayjs'
import type { PrdInlineFormat, PrdListKind, PrdListLine } from './inlineFormat'

/* ── 契约 ── */

export type PrdVersionStatus = 'draft' | 'published' | 'archived'

/** 变更类型：创建新版本时由作者标记，系统据此建议下一版本号 */
export type PrdChangeKind = 'arch' | 'ui' | 'feature' | 'rule' | 'patch' | 'bugfix'

export type PrdBlockType = 'h3' | 'p' | 'li' | 'quote' | 'table' | 'image' | 'math'

/** 正文块：文本块（h3/p/li/quote）支持划线批注；table 只读展示；image 为快照附图（只读）；
 *  math 为数学公式块（text 存 LaTeX 源码，KaTeX 渲染，v1 不开放划线） */
export interface PrdBlock {
  id: string
  type: PrdBlockType
  text: string
  /** 兼容旧 h3 类型；未设置时仍为三级标题，已发布快照不做批量回写。 */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6
  /** 图片替代文字与图注独立；缺省回退 caption，不包含资产地址。 */
  alt?: string
  rows?: string[][]
  /** math 块：块级居中独行公式（display mode）；缺省 true；false 预留行内语义，v1 不启用 */
  mathDisplay?: boolean
  /** image 块：展示宽度百分比（相对右页正文宽），缺省 100；编辑页可调 */
  width?: number
  /** image 块：图注（来源系统·菜单 / 说明），阅读器渲染于图下方 */
  caption?: string
  /** 文本块行内格式（加粗/下划线/语义色/字号）：字符区间旁路存储，text 保持纯文本，
   *  划线批注偏移与版本 diff 不受影响；阅读页按区间还原样式 */
  formats?: PrdInlineFormat[]
  /** 文本块列表行（有序编号/无序圆点）：行区间旁路存储，阅读页还原编号前缀 */
  lists?: PrdListLine[]
  /** li 块级标记：有序编号（ol）/ 无序圆点（ul），新增列表块时选定并持久化；
   *  缺省 ul 兼容存量。与行内 lists 互斥：li 块只认块级标记，避免双重前缀 */
  listKind?: PrdListKind
}

export type PrdFigureKind =
  | 'cover' | 'chart' | 'flow' | 'phone' | 'formula'
  | 'form' | 'billing' | 'coldstart' | 'dashboard' | 'checklist'

/** 章节关联原型图类型（编辑抽屉 Select 用） */
export const FIGURE_KIND_META: Record<PrdFigureKind, string> = {
  cover: '產品封面', chart: '數據圖表', flow: '業務流程', phone: '手機原型', formula: '公式算法',
  form: '表單原型', billing: '計費流程', coldstart: '冷啟動', dashboard: '數據看板', checklist: '驗收清單',
}

/** 一节 = 阅读器一个双页跨页：左页图（figureImage 快照/上传，legacy figure 内置插图），右页文（blocks） */
export interface PrdSection {
  id: string
  title: string
  /** @deprecated 内置插图类型：仅存量种子章节保留渲染，新章节不再使用（配图统一走快照/上传） */
  figure?: PrdFigureKind
  /** 章节配图（左页大图）：页面快照 / 本地上传粘贴的 PNG dataURL；优先级高于 legacy figure */
  figureImage?: string
  /** 章节配图的替代文字；未设置时回退 caption。 */
  figureAlt?: string
  caption: string
  blocks: PrdBlock[]
}

export interface PrdDocVersion {
  id: string
  productKey: string
  /** 三段式语义化版本号，如 V2.1.0 */
  version: string
  title: string
  summary: string
  changeKind: PrdChangeKind
  author: string
  status: PrdVersionStatus
  createdAt: string
  publishedAt?: string
  sections: PrdSection[]
  /** 后端并发版本号：草稿保存原样回传，不一致 409（本地层无此字段） */
  rowVersion?: number
}

export interface PrdProduct {
  key: string
  name: string
  enName: string
  desc: string
  /** 封面主色（语义色档位，无自定义色时使用） */
  accent: 'brand' | 'info' | 'purple' | 'success'
  /** 自定义封面色（hex），优先于 accent */
  customColor?: string
  /** 需求分类键（书架页签字典 PrdCategory.key）；'other' 为不设页签的兜底分类 */
  category: string
  builtin?: boolean
}

/** 需求分类（书架页签）字典项：键稳定、名称可维护 */
export interface PrdCategory {
  key: string
  name: string
}

/** 兜底分类：不归入任何页签，仅在「全部文檔」可见 */
export const UNCATEGORIZED_KEY = 'other'

/** 上架颜色预设（ColorPicker presets：暖/冷/中性/莫兰迪四组），书身、书脊、徽章统一跟随 */
export const PRODUCT_COLOR_PRESETS: { label: string; colors: string[] }[] = [
  { label: '暖色系', colors: ['#E8720C', '#FA8C16', '#D46B08', '#AD4E00', '#F5222D', '#FF7A45', '#C41D7F', '#DD3D95'] },
  { label: '冷色系', colors: ['#722ED1', '#5E46D8', '#3D5DDD', '#1890FF', '#096DD9', '#13C2C2', '#20B5B5', '#2F54EB'] },
  { label: '中性系', colors: ['#262626', '#434343', '#595959', '#8C8C8C', '#BFBFBF', '#7A6A5F', '#5B6B7C', '#3E4C59'] },
  { label: '莫蘭迪', colors: ['#B45309', '#A16207', '#9A6A4F', '#7D8C74', '#6B8E9F', '#8B7E9C', '#A89F91', '#7C8A99'] },
]

/** hex 色值校验（#RRGGBB） */
export function isValidHex(v: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(v.trim())
}

/** 划线批注：segments 记录每个文本块内的字符偏移，渲染时切分为 <mark> */
export interface PrdAnnotation {
  id: string
  versionId: string
  segments: { blockId: string; start: number; end: number }[]
  quote: string
  comment: string
  author: string
  createdAt: string
  /** 评价（点赞）过的用户名列表 */
  likes: string[]
  /** 后端回传「我是否已点过」；本地层无此字段时用 likes 比对姓名 */
  liked?: boolean
  replies: { id: string; author: string; text: string; createdAt: string; isAuthor: boolean }[]
  /** 解决状态：0 未解决 / 1 已解决；并发版本防旧请求覆盖。 */
  resolved?: boolean
  stateVersion?: number
}

export const VERSION_STATUS_META: Record<PrdVersionStatus, { label: string; color: string }> = {
  draft: { label: '草稿', color: 'warning' },
  published: { label: '已發布', color: 'success' },
  archived: { label: '已歸檔', color: 'default' },
}

export const CHANGE_KIND_META: Record<PrdChangeKind, { label: string; desc: string; bump: 'major' | 'minor' | 'patch' }> = {
  arch: { label: '架構重構', desc: '產品整體架構重構、核心業務邏輯大改、新增獨立子模組', bump: 'major' },
  ui: { label: '設計調整', desc: '頁面結構、視覺形態或交互路徑的較大設計調整', bump: 'minor' },
  feature: { label: '新增功能', desc: '新增功能模組、新增頁面或新增獨立能力', bump: 'minor' },
  rule: { label: '規則調整', desc: '業務規則、計費口徑、算法權重等口徑變更', bump: 'minor' },
  patch: { label: '小幅修補', desc: '小功能修補、文案修改、交互微調', bump: 'patch' },
  bugfix: { label: 'Bug 修復', desc: '缺陷修復，不改變既有業務口徑', bump: 'patch' },
}

/** 变更类型展示顺序：高频在前、架构重构垫底（仅 UI 排序，递增规则见 CHANGE_KIND_META.bump） */
export const CHANGE_KIND_ORDER: PrdChangeKind[] = ['feature', 'ui', 'rule', 'bugfix', 'patch', 'arch']

/* ── 版本号规则（对齐平台支撑系统语义化版本方案） ── */

export function parseVersion(v: string): [number, number, number] | null {
  const m = /^V?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a) ?? [0, 0, 0]
  const pb = parseVersion(b) ?? [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

/** 按变更类型建议下一版本号：major 归零次/修订，minor 归零修订，patch 仅进修订 */
export function suggestNextVersion(current: string, kind: PrdChangeKind): string {
  const p = parseVersion(current) ?? [0, 0, 0]
  const bump = CHANGE_KIND_META[kind].bump
  if (bump === 'major') return `V${p[0] + 1}.0.0`
  if (bump === 'minor') return `V${p[0]}.${p[1] + 1}.0`
  return `V${p[0]}.${p[1]}.${p[2] + 1}`
}

/* ── 种子正文：無敵星星（团购到店 · 商品维度广告） ── */

const B = (id: string, type: PrdBlockType, text: string, rows?: string[][]): PrdBlock => ({ id, type, text, rows })

function baseSections(): PrdSection[] {
  return [
    {
      id: 'overview', title: '產品概述', figure: 'cover', caption: '無敵星星 · 產品封面（團購到店頻道）',
      blocks: [
        B('s1-h1', 'h3', '產品定位'),
        B('s1-p1', 'p', '無敵星星是團購到店頻道的商品維度廣告產品：以「星星評分」直觀呈現商品綜合質量，商家通過 CPM 競價獲得團購卡曝光加權，平台按千次曝光計費。產品服務於「讓好商品被看見」這一核心目標，而非單純售賣流量。'),
        B('s1-h2', 'h3', '設計目標'),
        B('s1-li1', 'li', '用戶側：3 秒內判斷商品是否值得下單——星星評分、兩行描述、價格與配送費一屏讀完。'),
        B('s1-li2', 'li', '商家側：開通推廣不超過 3 步，預算與出價當日可調，扣費口徑透明可對賬。'),
        B('s1-li3', 'li', '平台側：廣告與自然流量同卡同源，體驗一致；計費與曝光日誌可逐條回溯。'),
        B('s1-q1', 'quote', '邊界：本產品只覆蓋團購到店頻道；外賣到家與超市頻道的推廣由對應產品線承接，不在本文檔範圍內。'),
      ],
    },
    {
      id: 'background', title: '需求背景與目標', figure: 'chart', caption: '圖 2-1 · 店鋪維度基線：曝光分佈與點擊率走勢',
      blocks: [
        B('s2-h1', 'h3', '背景'),
        B('s2-p1', 'p', '舊版團購卡以店鋪維度展示，同一店鋪多商品互相稀釋曝光；商家反饋「推了店鋪卻帶不動單品」。2026-09 商家訪談（N=42）中，31 家明確提出按商品推廣的訴求。'),
        B('s2-h2', 'h3', '量化目標'),
        B('s2-li1', 'li', '團購卡點擊率相對店鋪維度基線提升 ≥ 18%。'),
        B('s2-li2', 'li', '推廣商品 7 日動銷率 ≥ 65%。'),
        B('s2-li3', 'li', '計費投訴率 ≤ 0.3%（口徑：每千筆扣費的投訴數）。'),
        B('s2-p2', 'p', '目標口徑由數據看板統一承接，見第 9 章；上線後以 14 日滾動窗口評估，未達標項進入下一迭代覆盤。'),
      ],
    },
    {
      id: 'architecture', title: '業務架構與主流程', figure: 'flow', caption: '圖 3-1 · 主流程：配置 → 評分 → 混排 → 計費 → 看板',
      blocks: [
        B('s3-h1', 'h3', '角色與系統'),
        B('s3-li1', 'li', '商家端（推廣配置）：開通推廣、設置日預算與出價、選擇推廣商品。'),
        B('s3-li2', 'li', '算法服務（星星評分）：離線 T+1 計算商品星級，在線合成排序分。'),
        B('s3-li3', 'li', '投放引擎：按排序分參與團購卡混排，廣告與自然結果同卡展示。'),
        B('s3-li4', 'li', '計費服務：曝光上報 → 千次曝光結算 → 預算校驗 → 扣費落賬。'),
        B('s3-h2', 'h3', '主流程與降級'),
        B('s3-p1', 'p', '商家配置 → 評分入庫 → 投放混排 → 曝光上報 → CPM 結算 → 看板回流。任一環節失敗只降級不阻斷：評分缺失按 3.5 星兜底，計費失敗進入重試隊列並告警。'),
      ],
    },
    {
      id: 'card', title: '用戶端 · 團購卡展示', figure: 'phone', caption: '圖 4-1 · 團購卡原型：星級、兩行描述、價格與配送費',
      blocks: [
        B('s4-h1', 'h3', '卡片結構'),
        B('s4-p1', 'p', '團購卡自上而下：商品圖（1:1）、標題（最多兩行）、星星評分 + 評價數、兩行描述、價格與配送費、下單按鈕。廣告卡與自然卡結構完全一致，僅在卡片右下角保留「推廣」弱標識。'),
        B('s4-li0', 'li', '卡片右上角展示收藏鈕，點擊加入我的收藏。'),
        B('s4-h2', 'h3', '星星評分展示'),
        B('s4-li1', 'li', '星級區間 0–5 星，最小刻度半星；4.8 星顯示為五顆星圖形（4.8），括號內保留一位小數。'),
        B('s4-li2', 'li', '評分低於 3.0 星的商品不參與推廣加權，僅自然展示。'),
        B('s4-h3', 'h3', '價格與配送費'),
        B('s4-p2', 'p', '價格展示團購到手價；配送費取該商品所有履約檔位中的最低檔，展示為「配送 ¥3 起」。多檔位一口價商品不展示配送費行。'),
        B('s4-q1', 'quote', '同一商品在搜索結果頁可能同時出現廣告卡與自然卡，分別計入各自曝光口徑。'),
      ],
    },
    {
      id: 'algorithm', title: '星星評分算法', figure: 'formula', caption: '圖 5-1 · 五因子加權合成（T+1 離線計算）',
      blocks: [
        B('s5-h1', 'h3', '因子與權重'),
        B('s5-p1', 'p', '商品星級由五個因子加權合成，T+1 離線計算，滿分 5 星：銷量熱度 30%、評價分 25%、價格力 20%、履約時長 15%、退款率 10%（反向）。'),
        B('s5-li1', 'li', '銷量熱度：近 30 日銷量按品類分位歸一，防止頭部品類碾壓長尾。'),
        B('s5-li2', 'li', '評價分：貝葉斯平均，評價數 < 20 條時向品類均值收縮。'),
        B('s5-li3', 'li', '價格力：相對同品類同規格中位價的折扣深度。'),
        B('s5-li4', 'li', '履約時長：近 14 日平均核銷 / 配送時長的分位倒數。'),
        B('s5-li5', 'li', '退款率：退款單占比，反向計分；超過品類 P95 直接降一星。'),
        B('s5-h2', 'h3', '合成與兜底'),
        B('s5-p2', 'p', '加權和映射到 0–5 星後按半星取整：4.75 及以上進位到 5 星，4.25–4.74 顯示 4.5 星，依此類推。新商品無歷史數據時按 3.5 星兜底，冷啟動期結束後按真實因子重算。'),
      ],
    },
    {
      id: 'merchant', title: '商家端 · 推廣配置', figure: 'form', caption: '圖 6-1 · 推廣配置原型：預算、出價與時段',
      blocks: [
        B('s6-h1', 'h3', '開通路徑'),
        B('s6-p1', 'p', '商家後台 → 門店推廣 → 無敵星星 → 選擇商品 → 設置預算與出價 → 提交。全程 3 步內完成，默認推薦出價按品類近 7 日成交均價給出。'),
        B('s6-h2', 'h3', '配置項'),
        B('s6-li1', 'li', '日預算：最低 ¥50，最高 ¥50,000；當日可上調，下調次日生效。'),
        B('s6-li2', 'li', '千次曝光出價（CPM）：底價 ¥8，上限 ¥200；修改即時生效。'),
        B('s6-li3', 'li', '推廣時段：全天 / 自定義時段（最小粒度 1 小時）。'),
        B('s6-li4', 'li', '推廣商品：單店最多 20 個，星級 ≥ 3.0 方可加入。'),
        B('s6-q1', 'quote', '預算耗盡後廣告即時下線，自然流量展示不受影響；次日 00:00 自動恢復（以門店所在時區為準）。'),
      ],
    },
    {
      id: 'billing', title: '計費與扣費規則', figure: 'billing', caption: '圖 7-1 · CPM v1.5 扣費公式與結算流程',
      blocks: [
        B('s7-h1', 'h3', '計費口徑（CPM v1.5）'),
        B('s7-p1', 'p', '按千次曝光計費：單次曝光扣費 = CPM 出價 ÷ 1000，精確到分（0.01 元），單筆不足 0.01 元按 0.01 元計。曝光以卡片可視面積 ≥ 50% 且停留 ≥ 500ms 為準，服務端去重。'),
        B('s7-h2', 'h3', '退款梯度'),
        B('s7-p2', 'p', '誤扣退款按退費比例執行：確認誤扣的曝光筆數 × 單筆扣費 × 100% 原路退回；單日誤扣率超過 5% 時額外補償當日扣費總額的 10%。'),
        B('s7-h3', 'h3', '對賬'),
        B('s7-li1', 'li', '商家端「推廣賬單」按日出具：曝光數、扣費總額、預算消耗曲線。'),
        B('s7-li2', 'li', '扣費明細保留 180 天，支持按商品、時段導出 CSV。'),
        B('s7-q1', 'quote', '金額一律以「分」為最小單位存儲與計算，禁止浮點運算；展示層再做元轉換。'),
      ],
    },
    {
      id: 'coldstart', title: '冷啟動與相似推薦', figure: 'coldstart', caption: '圖 8-1 · 72 小時探索期節拍與扣費折扣',
      blocks: [
        B('s8-h1', 'h3', '冷啟動探索期'),
        B('s8-p1', 'p', '新開通推廣的商品進入 72 小時探索期：前 24 小時按品類均價保量曝光（不少於 2,000 次），24–72 小時按真實點擊反饋逐步收斂出價權重。探索期扣費按出價的 80% 計。'),
        B('s8-h2', 'h3', '相似推薦'),
        B('s8-p2', 'p', '推廣商品同時進入「相似推薦」候選池：以商品向量（品類 + 價格帶 + 標籤）召回 Top 50，按星級與出價合成排序，在商品詳情頁「看了又看」位展示。相似推薦不單獨計費，併入 CPM 曝光口徑。'),
        B('s8-li1', 'li', '探索期內商家可隨時暫停；暫停後重新開啟不重新計算探索期。'),
      ],
    },
    {
      id: 'dashboard', title: '數據看板與口徑', figure: 'dashboard', caption: '圖 9-1 · 商家推廣看板：指標卡與消耗曲線',
      blocks: [
        B('s9-h1', 'h3', '看板指標'),
        B('s9-li1', 'li', '曝光 / 點擊 / 點擊率：按商品、時段、頻道三維下鑽。'),
        B('s9-li2', 'li', '扣費 / 預算消耗率：日粒度，超 80% 黃色預警、超 95% 紅色預警。'),
        B('s9-li3', 'li', '轉化 / 動銷率：下單 → 核銷漏斗，7 日滾動窗口。'),
        B('s9-h2', 'h3', '口徑約定'),
        B('s9-p1', 'p', '所有指標 T+1 校準；實時曲線僅供趨勢參考，與賬單差異超過 2% 時以賬單為準並觸發對賬告警。看板與賬單共用同一份曝光日誌，禁止各自取數。'),
      ],
    },
    {
      id: 'acceptance', title: '驗收標準與邊界', figure: 'checklist', caption: '圖 10-1 · 上線驗收清單（抽樣口徑）',
      blocks: [
        B('s10-h1', 'h3', '驗收清單'),
        B('s10-li1', 'li', '團購卡星級與算法服務下發星級一致率 100%（抽樣 1,000 商品）。'),
        B('s10-li2', 'li', '曝光上報去重後與計費筆數差異 ≤ 0.1%。'),
        B('s10-li3', 'li', '預算耗盡到下線延遲 ≤ 60 秒。'),
        B('s10-h2', 'h3', '異常與邊界'),
        B('s10-li4', 'li', '評分服務不可用：按 3.5 星兜底並告警，不阻斷投放。'),
        B('s10-li5', 'li', '計費服務不可用：曝光日誌本地緩存，恢復後補扣；補扣超過 24 小時的曝光免扣。'),
        B('s10-q1', 'quote', '本文檔版本號遵循平台語義化版本方案：架構重構進主版本，功能與規則變更進次版本，修補與修復進修訂號。'),
      ],
    },
  ]
}

/** 版本变体：在上一版基础上改文案 / 删块 / 删节，得到更早或草稿快照 */
interface Variant {
  overrides?: Record<string, string>
  removeBlocks?: string[]
  removeSections?: string[]
  appendBlocks?: { sectionId: string; block: PrdBlock }[]
}

function applyVariant(sections: PrdSection[], v: Variant): PrdSection[] {
  const cloned: PrdSection[] = structuredClone(sections)
  const out = cloned.filter(s => !(v.removeSections ?? []).includes(s.id))
  for (const s of out) {
    s.blocks = s.blocks.filter(b => !(v.removeBlocks ?? []).includes(b.id))
    for (const b of s.blocks) {
      const next = v.overrides?.[b.id]
      if (next != null) b.text = next
    }
  }
  for (const add of v.appendBlocks ?? []) {
    out.find(s => s.id === add.sectionId)?.blocks.push(add.block)
  }
  return out
}

const SECTIONS_V210 = baseSections()

/** V2.2.0 草稿：搜索态二选一 + 收藏钮下线（界面大改） */
const SECTIONS_V220 = applyVariant(SECTIONS_V210, {
  overrides: {
    's4-q1': 'V2.2.0 起，搜索態團購卡與首頁團購卡二選一展示：同一商品在搜索結果頁只出現一張卡（廣告優先），避免廣告與自然結果重複曝光；首頁信息流不受影響。',
  },
  removeBlocks: ['s4-li0'],
  appendBlocks: [
    { sectionId: 'card', block: B('s4-li4', 'li', '卡片不再展示收藏鈕，收藏入口收攏至商品詳情頁；筛选面板同步改為單選並補「全部」選項。') },
    { sectionId: 'acceptance', block: B('s10-li6', 'li', '搜索態同一商品廣告 / 自然卡二選一，不出現雙卡（覆蓋 20 組高頻搜索詞回歸）。') },
  ],
})

/** V2.0.1：退款梯度仍为固定金额（V2.1.0 才改为退费比例） */
const SECTIONS_V201 = applyVariant(SECTIONS_V210, {
  overrides: {
    's7-p2': '誤扣退款按固定金額梯度執行：單日誤扣 ≤ 10 筆退 ¥20，11–50 筆退 ¥50，50 筆以上退 ¥100，以推廣餘額形式返還。',
  },
})

/** V2.0.0：配送费仍取最高档（V2.0.1 修复为最低档） */
const SECTIONS_V200 = applyVariant(SECTIONS_V201, {
  overrides: {
    's4-p2': '價格展示團購到手價；配送費展示該商品默認履約檔位費用，多檔位商品展示最高檔。一口價商品不展示配送費行。',
  },
})

/** V1.3.0：店铺维度旧算法，无冷启动与看板章节 */
const SECTIONS_V130 = applyVariant(SECTIONS_V200, {
  removeSections: ['coldstart', 'dashboard'],
  overrides: {
    's1-p1': '無敵星星是團購到店頻道的店鋪維度廣告產品：以店鋪星級呈現門店綜合質量，商家通過 CPM 競價獲得團購卡曝光加權，平台按千次曝光計費。',
    's4-p1': '團購卡自上而下：店鋪頭圖（16:9）、店名（最多一行）、星星評分 + 評價數、招牌商品輪播、人均價格與下單按鈕。廣告卡與自然卡結構完全一致，僅在卡片右下角保留「推廣」弱標識。',
    's5-p1': '店鋪星級由五個因子加權合成，T+1 離線計算，滿分 5 星：店鋪銷量 35%、店鋪評價分 25%、活動參與 15%、履約時長 15%、退款率 10%（反向）。',
    's5-li1': '店鋪銷量：近 30 日店鋪總銷量按品類分位歸一。',
    's5-li3': '活動參與：參與平台活動頻次與讓利深度。',
    's5-p2': '加權和映射到 0–5 星後按半星取整。新開通店鋪無歷史數據時按 3.5 星兜底，經營滿 14 日後按真實因子重算。',
  },
})

/** V1.2.0：开通路径仍为 5 步（V1.3.0 精简为 3 步） */
const SECTIONS_V120 = applyVariant(SECTIONS_V130, {
  overrides: {
    's6-p1': '商家後台 → 門店推廣 → 無敵星星 → 選擇店鋪 → 設置預算 → 設置出價 → 提交，全程 5 步。默認推薦出價按品類近 30 日成交均價給出。',
    's1-li2': '商家側：開通推廣需 5 步，預算與出價當日可調，扣費口徑透明可對賬。',
  },
})

/** V1.0.0：CPM v1.0 旧口径、旧预算与出价区间 */
const SECTIONS_V100 = applyVariant(SECTIONS_V120, {
  overrides: {
    's7-p1': '按千次曝光計費（CPM v1.0）：單次曝光扣費 = CPM 出價 ÷ 1000，四捨五入到分。曝光以卡片進入可視區域為準，客戶端去重。',
    's6-li1': '日預算：最低 ¥30，最高 ¥20,000；當日可上調，下調次日生效。',
    's6-li2': '千次曝光出價（CPM）：底價 ¥5，上限 ¥100；修改次日生效。',
    's7-li2': '扣費明細保留 90 天，支持按店鋪導出 CSV。',
  },
})

function seedVersions(): PrdDocVersion[] {
  const mk = (
    version: string, title: string, summary: string, changeKind: PrdChangeKind,
    author: string, status: PrdVersionStatus, createdAt: string, sections: PrdSection[],
  ): PrdDocVersion => ({
    id: `star-${version.toLowerCase()}`, productKey: 'star', version, title, summary,
    changeKind, author, status, createdAt,
    publishedAt: status === 'draft' ? undefined : createdAt,
    sections,
  })
  return [
    mk('V2.2.0', '無敵星星廣告產品需求文檔', '搜索態團購卡二選一與收藏鈕下線；篩選面板改單選並補「全部」選項', 'ui', '林晚晴', 'draft', '2026-11-26 15:40', SECTIONS_V220),
    mk('V2.1.0', '無敵星星廣告產品需求文檔', '退款梯度口徑由固定金額梯度調整為退費比例，誤扣率超 5% 追加補償', 'rule', '林晚晴', 'published', '2026-11-18 10:32', SECTIONS_V210),
    mk('V2.0.1', '無敵星星廣告產品需求文檔', '修復配送費展示取最高檔導致的價格誤讀，多檔位商品統一取最低檔「x 起」', 'bugfix', '沈亦舟', 'archived', '2026-11-05 09:18', SECTIONS_V201),
    mk('V2.0.0', '無敵星星廣告產品需求文檔', '商品維度改造：星星評分落到單品，新增冷啟動探索期、相似推薦與數據看板', 'feature', '顧承宇', 'archived', '2026-10-22 14:30', SECTIONS_V200),
    mk('V1.3.0', '無敵星星店鋪推廣需求文檔', '開通路徑精簡為 3 步，同步更新產品概述與配置說明口徑', 'patch', '林晚晴', 'archived', '2026-09-28 11:45', SECTIONS_V130),
    mk('V1.2.0', '無敵星星店鋪推廣需求文檔', '計費口徑升級 CPM v1.5；日預算下限上調至 ¥50，扣費明細保留延長至 180 天', 'rule', '沈亦舟', 'archived', '2026-09-10 16:02', SECTIONS_V120),
    mk('V1.0.0', '無敵星星店鋪推廣需求文檔', '店鋪維度推廣首版：開通、出價、曝光計費與推廣賬單', 'feature', '林晚晴', 'archived', '2026-08-15 10:24', SECTIONS_V100),
  ]
}

const SEED_PRODUCTS: PrdProduct[] = [
  { key: 'star', name: '無敵星星', enName: 'INVINCIBLE STAR', desc: '團購到店 · 商品維度廣告', accent: 'brand', category: 'ad', builtin: true },
]

const SEED_VERSIONS = seedVersions()

/* ── 批注种子（偏移按 quote 在块文本中的位置实时计算，永远对齐） ── */

function seedAnnotations(): PrdAnnotation[] {
  const mk = (
    id: string, blockId: string, quote: string, comment: string, author: string, createdAt: string,
    likes: string[], replies: PrdAnnotation['replies'],
  ): PrdAnnotation => {
    const block = SECTIONS_V210.flatMap(s => s.blocks).find(b => b.id === blockId)
    const start = block ? block.text.indexOf(quote) : -1
    return {
      id, versionId: 'star-v2.1.0',
      segments: start >= 0 ? [{ blockId, start, end: start + quote.length }] : [],
      quote, comment, author, createdAt, likes, replies,
    }
  }
  return [
    mk('ann-1', 's5-p2', '4.75 及以上進位到 5 星', '進位邊界建議在字段表裡也標註，測試同學按 4.74 / 4.75 兩側取值驗證。', '顧承宇', '2026-11-19 10:02', ['沈亦舟', '蘇蔓'], [
      { id: 'rp-1', author: '林晚晴', text: '已補充：4.75 為進位臨界值，驗收抽樣覆蓋 4.24 / 4.74 / 4.75 三點。', createdAt: '2026-11-19 14:20', isAuthor: true },
    ]),
    mk('ann-2', 's7-p1', '可視面積 ≥ 50% 且停留 ≥ 500ms', '弱網環境下停留時長上報會不會丟失？建議明確補報窗口與免扣邊界。', '蘇蔓', '2026-11-20 09:41', ['顧承宇'], []),
    mk('ann-3', 's4-p2', '配送費取該商品所有履約檔位中的最低檔', '「起」字口徑已和設計確認，建議補一個三檔位商品的示例圖，避免商家誤讀。', '沈亦舟', '2026-11-21 16:03', [], [
      { id: 'rp-2', author: '林晚晴', text: '示例圖已排期，隨 V2.2.0 草稿一併補充。', createdAt: '2026-11-21 18:44', isAuthor: true },
    ]),
  ]
}

/* ── localStorage 覆盖层 ── */

const KEY_PRODUCTS = 'prd-reader/products-v1'
const KEY_VERSIONS = 'prd-reader/versions-v1'
const KEY_ANNOTATIONS = 'prd-reader/annotations-v1'
const KEY_PROGRESS = 'prd-reader/progress-v1'

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : fallback
  } catch {
    return fallback
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 隐私模式 / 存储已满：本次会话内状态仍有效，不阻断交互
  }
}

interface VersionOverlay {
  created: PrdDocVersion[]
  statusPatch: Record<string, { status: PrdVersionStatus; publishedAt?: string }>
  /** 已删除的内置种子版本墓碑（自定义版本直接从 created 移除） */
  removed: string[]
  /** 草稿内容覆盖（编辑保存）：仅草稿允许，发布快照不可变 */
  contentPatch: Record<string, { title: string; sections: PrdSection[] }>
}

function readOverlay(): VersionOverlay {
  const raw = readJSON<Partial<VersionOverlay>>(KEY_VERSIONS, {})
  return {
    created: raw.created ?? [], statusPatch: raw.statusPatch ?? {},
    removed: raw.removed ?? [], contentPatch: raw.contentPatch ?? {},
  }
}

/* ── 后端数据缓存（第二阶段）──
 * book.ts 拉到接口数据后注进来；下文的同名单读函数一律「缓存优先 → 回落本地层」，
 * 页面因此不必把已有的同步读改写一遍。缓存只在后端可达时有值，离线时为 null。 */
export interface PrdBookCache {
  products: PrdProduct[] | null
  categories: PrdCategory[] | null
  versions: Record<string, PrdDocVersion[]>
  details: Record<string, PrdDocVersion>
  progress: Record<string, number> | null
  /** 后端口径的最近阅读列表（带时间）：书架「继续阅读」用它，不能拿本地顺序冒充 */
  progressItems: { versionId: string; section: number; at: string }[] | null
  viewMode: 'single' | 'spread' | null
}

let cache: PrdBookCache | null = null

export function setPrdCache(next: PrdBookCache | null): void {
  cache = next
}

export function prdCache(): PrdBookCache | null {
  return cache
}

/** 当前登录人姓名快照：本地降级层的作者/批注人取这里，真实后端一律从 JWT 取。 */
export function currentUserName(): string {
  try {
    const raw = localStorage.getItem('user_info')
    const user = raw ? JSON.parse(raw) as { name?: string; username?: string } : null
    return user?.name || user?.username || '我'
  } catch {
    return '我'
  }
}

/** 阅读视图模式：后端不可用时的本地兜底持久化（与阅读页同一个键，避免两套真值） */
const VIEW_MODE_KEY = 'prd-reader/view-mode'

export function loadViewMode(): 'single' | 'spread' {
  if (cache?.viewMode) return cache.viewMode
  try { return localStorage.getItem(VIEW_MODE_KEY) === 'spread' ? 'spread' : 'single' } catch { return 'single' }
}

export function saveViewMode(mode: 'single' | 'spread'): void {
  if (cache) cache.viewMode = mode
  try { localStorage.setItem(VIEW_MODE_KEY, mode) } catch { /* 隐私模式忽略 */ }
}

/* ── 产品线 ── */

/* ── 产品线（种子 + 自定义 + 内置覆盖/下架标记，统一走 localStorage 覆盖层） ── */

interface ProductStore {
  custom: PrdProduct[]
  /** 内置种子产品的编辑覆盖（key → 字段补丁） */
  overrides: Record<string, Partial<PrdProduct>>
  /** 已下架的内置种子产品 key */
  removed: string[]
}

function readProductStore(): ProductStore {
  const raw = readJSON<ProductStore | PrdProduct[]>(KEY_PRODUCTS, { custom: [], overrides: {}, removed: [] })
  // 兼容旧版纯数组存储
  if (Array.isArray(raw)) return { custom: raw, overrides: {}, removed: [] }
  return { custom: raw.custom ?? [], overrides: raw.overrides ?? {}, removed: raw.removed ?? [] }
}

function writeProductStore(store: ProductStore): void {
  writeJSON(KEY_PRODUCTS, store)
}

export function loadProducts(): PrdProduct[] {
  if (cache?.products) return cache.products
  return localProducts()
}

function localProducts(): PrdProduct[] {
  const store = readProductStore()
  const seeds = SEED_PRODUCTS
    .filter(p => !store.removed.includes(p.key))
    .map(p => ({ ...p, ...store.overrides[p.key] }))
  const custom = store.custom.filter(p => !store.removed.includes(p.key))
  return [...seeds, ...custom]
}

export function addProduct(input: { name: string; desc: string; category?: string; colorHex?: string }): PrdProduct {
  const product: PrdProduct = {
    key: `p-${Date.now().toString(36)}`,
    name: input.name, enName: 'PRODUCT LINE', desc: input.desc || '自定義產品線',
    accent: 'brand', customColor: input.colorHex, category: input.category ?? 'other',
  }
  const store = readProductStore()
  store.custom.push(product)
  writeProductStore(store)
  return product
}

/** 编辑产品线：自定义产品改列表，内置产品写覆盖层；已下架/不存在返回 null */
export function updateProduct(key: string, patch: { name?: string; desc?: string; category?: string; colorHex?: string }): PrdProduct | null {
  const store = readProductStore()
  if (store.removed.includes(key)) return null
  const idx = store.custom.findIndex(p => p.key === key)
  const apply = (p: PrdProduct): PrdProduct => ({
    ...p,
    name: patch.name?.trim() || p.name,
    desc: patch.desc?.trim() ?? p.desc,
    category: patch.category ?? p.category,
    customColor: patch.colorHex ?? p.customColor,
  })
  if (idx >= 0) {
    store.custom[idx] = apply(store.custom[idx])
    writeProductStore(store)
    return store.custom[idx]
  }
  const seed = SEED_PRODUCTS.find(p => p.key === key)
  if (!seed) return null
  store.overrides[key] = { ...store.overrides[key], ...apply({ ...seed, ...store.overrides[key] }) }
  writeProductStore(store)
  return { ...seed, ...store.overrides[key] }
}

/** 下架产品线（内置/自定义均可）：级联移除版本、状态补丁、阅读进度与关联批注 */
export function deleteProduct(key: string): boolean {
  const store = readProductStore()
  const isCustom = store.custom.some(p => p.key === key)
  const isSeed = SEED_PRODUCTS.some(p => p.key === key)
  if (!isCustom && !isSeed) return false
  if (store.removed.includes(key)) return false
  if (isCustom) store.custom = store.custom.filter(p => p.key !== key)
  else store.removed.push(key)
  delete store.overrides[key]
  writeProductStore(store)
  // 版本覆盖层：清掉该产品的创建版本与全部状态补丁
  const overlay = readOverlay()
  overlay.created = overlay.created.filter(v => v.productKey !== key)
  for (const id of Object.keys(overlay.statusPatch)) {
    if (id.startsWith(`${key}-`)) delete overlay.statusPatch[id]
  }
  writeJSON(KEY_VERSIONS, overlay)
  // 阅读进度
  const progress = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  for (const id of Object.keys(progress)) {
    if (id.startsWith(`${key}-`)) delete progress[id]
  }
  writeJSON(KEY_PROGRESS, progress)
  // 关联批注（按版本 id 前缀过滤）
  const anns = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, [])
  writeJSON(KEY_ANNOTATIONS, anns.filter(a => !a.versionId.startsWith(`${key}-`)))
  return true
}

/** 已下架的内置种子产品列表（书架「恢復內置需求」安全网入口用） */
export function removedBuiltinProducts(): PrdProduct[] {
  const store = readProductStore()
  return SEED_PRODUCTS.filter(p => store.removed.includes(p.key))
}

/** 恢复已下架的内置产品：找回种子产品与内置版本快照/种子批注；下架期间被清除的自定义数据无法找回 */
export function restoreProduct(key: string): boolean {
  const store = readProductStore()
  if (!store.removed.includes(key)) return false
  store.removed = store.removed.filter(k => k !== key)
  writeProductStore(store)
  // 清掉该产品种子版本的删除墓碑，内置版本快照随之回归
  const overlay = readOverlay()
  overlay.removed = overlay.removed.filter(id => !id.startsWith(`${key}-`))
  writeJSON(KEY_VERSIONS, overlay)
  // 种子批注补回（不覆盖用户现存批注）
  const anns = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, [])
  const have = new Set(anns.map(a => a.id))
  for (const a of seedAnnotations()) {
    if (a.versionId.startsWith(`${key}-`) && !have.has(a.id)) anns.push(a)
  }
  writeJSON(KEY_ANNOTATIONS, anns)
  return true
}

/* ── 需求分类（书架页签）字典：种子 + localStorage 覆盖层，与产品线同一套持久化口径 ── */

const KEY_CATEGORIES = 'prd-reader/categories-v1'
const SEED_CATEGORIES: PrdCategory[] = [{ key: 'ad', name: '廣告需求' }]

export function loadCategories(): PrdCategory[] {
  if (cache?.categories) return cache.categories
  const raw = readJSON<PrdCategory[] | null>(KEY_CATEGORIES, null)
  if (!raw || !Array.isArray(raw)) return [...SEED_CATEGORIES]
  return raw.filter(c => c && typeof c.key === 'string' && typeof c.name === 'string')
}

function writeCategories(list: PrdCategory[]): void {
  writeJSON(KEY_CATEGORIES, list)
}

/** 新增分类页签：同名拒绝；返回新建项或 null */
export function addCategory(name: string): PrdCategory | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  const list = loadCategories()
  if (list.some(c => c.name === trimmed)) return null
  const cat: PrdCategory = { key: `c-${Date.now().toString(36)}`, name: trimmed }
  writeCategories([...list, cat])
  return cat
}

/** 改名分类页签：空名/同名拒绝 */
export function updateCategory(key: string, name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  const list = loadCategories()
  if (list.some(c => c.key !== key && c.name === trimmed)) return false
  const hit = list.find(c => c.key === key)
  if (!hit) return false
  hit.name = trimmed
  writeCategories(list)
  return true
}

/** 删除分类页签：仍有产品线占用时拒绝（调用方据此提示先迁移） */
export function deleteCategory(key: string): boolean {
  const list = loadCategories()
  if (!list.some(c => c.key === key)) return false
  if (loadProducts().some(p => p.category === key)) return false
  writeCategories(list.filter(c => c.key !== key))
  return true
}

/** 分类显示名：字典未收录（含兜底 other）返回 null */
export function categoryName(key: string): string | null {
  return loadCategories().find(c => c.key === key)?.name ?? null
}

/* ── 版本 ── */

export function loadVersions(productKey: string): PrdDocVersion[] {
  const cached = cache?.versions[productKey]
  if (cached) return cached
  return localVersions(productKey)
}

function localVersions(productKey: string): PrdDocVersion[] {
  const store = readProductStore()
  if (store.removed.includes(productKey)) return []
  const overlay = readOverlay()
  const all = [...SEED_VERSIONS, ...overlay.created]
    .filter(v => v.productKey === productKey && !overlay.removed.includes(v.id))
    .map(v => {
      const cp = overlay.contentPatch[v.id]
      const patched = overlay.statusPatch[v.id] ? { ...v, ...overlay.statusPatch[v.id] } : v
      return cp ? { ...patched, title: cp.title, sections: cp.sections } : patched
    })
  return all.sort((a, b) => compareVersions(b.version, a.version) || b.createdAt.localeCompare(a.createdAt))
}

export function getVersion(id: string): PrdDocVersion | null {
  const cached = cache?.details[id]
  if (cached) return cached
  return localVersion(id)
}

function localVersion(id: string): PrdDocVersion | null {
  const store = readProductStore()
  const overlay = readOverlay()
  const found = [...SEED_VERSIONS, ...overlay.created].find(v => v.id === id)
  if (!found || store.removed.includes(found.productKey) || overlay.removed.includes(id)) return null
  const cp = overlay.contentPatch[id]
  const patched = overlay.statusPatch[id] ? { ...found, ...overlay.statusPatch[id] } : found
  return cp ? { ...patched, title: cp.title, sections: cp.sections } : patched
}

/** 首版骨架：无基线可继承时生成初始章节，避免空文档（占位文案待作者后续版本补充）。
 *  后端不另存一份骨架：首版正文由前端随建版请求上送，服务端只跑同一套 schema 校验。 */
export function starterSections(title: string): PrdSection[] {
  return [
    {
      id: 'overview', title: '產品概述', caption: `${title} · 章節配圖（待補充快照）`,
      blocks: [
        B('n1-h1', 'h3', '產品定位'),
        B('n1-p1', 'p', '待補充：一句話說明產品服務誰、解決什麼問題，以及與相鄰產品線的邊界。'),
        B('n1-h2', 'h3', '設計目標'),
        B('n1-li1', 'li', '待補充：用戶側 / 商家側 / 平台側各一條可驗收的目標。'),
      ],
    },
    {
      id: 'background', title: '需求背景與目標', caption: '圖 2-1 · 背景數據與量化目標（待補充）',
      blocks: [
        B('n2-h1', 'h3', '背景'),
        B('n2-p1', 'p', '待補充：業務背景、訪談或數據依據，說明為什麼現在做。'),
        B('n2-h2', 'h3', '量化目標'),
        B('n2-li1', 'li', '待補充：可度量的目標口徑與評估窗口。'),
      ],
    },
    {
      id: 'acceptance', title: '驗收標準與邊界', caption: '圖 3-1 · 上線驗收清單（待補充）',
      blocks: [
        B('n3-h1', 'h3', '驗收清單'),
        B('n3-li1', 'li', '待補充：逐條可抽樣驗證的驗收標準。'),
        B('n3-q1', 'quote', '本文檔版本號遵循平台語義化版本方案：架構重構進主版本，功能與規則變更進次版本，修補與修復進修訂號。'),
      ],
    },
  ]
}

export function createVersion(input: {
  productKey: string; version: string; title: string; summary: string
  changeKind: PrdChangeKind; author: string; baseId?: string
}): PrdDocVersion {
  const base = input.baseId ? getVersion(input.baseId) : null
  if (input.baseId && !base) throw new Error('基線版本不存在')
  const id = `${input.productKey}-${input.version.toLowerCase()}`
  if (getVersion(id)) throw new Error(`版本號 ${input.version} 已存在`)
  const doc: PrdDocVersion = {
    id, productKey: input.productKey, version: input.version, title: input.title,
    summary: input.summary, changeKind: input.changeKind, author: input.author,
    status: 'draft', createdAt: dayjs().format('YYYY-MM-DD HH:mm'),
    sections: base ? structuredClone(base.sections) : starterSections(input.title),
  }
  const overlay = readOverlay()
  overlay.created.push(doc)
  writeJSON(KEY_VERSIONS, overlay)
  return doc
}

/** 删除单个版本：自定义版本直接移除、种子版本打墓碑；级联清理阅读进度与批注 */
export function deleteVersion(id: string): boolean {
  const target = getVersion(id)
  if (!target) return false
  const overlay = readOverlay()
  const ci = overlay.created.findIndex(v => v.id === id)
  if (ci >= 0) overlay.created.splice(ci, 1)
  else if (!overlay.removed.includes(id)) overlay.removed.push(id)
  delete overlay.statusPatch[id]
  writeJSON(KEY_VERSIONS, overlay)
  const progress = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  delete progress[id]
  writeJSON(KEY_PROGRESS, progress)
  const anns = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, [])
  writeJSON(KEY_ANNOTATIONS, anns.filter(a => a.versionId !== id))
  return true
}

/** 草稿编辑保存：仅草稿允许覆盖标题与章节（发布/归档快照不可变）；块 id 保留以对齐批注偏移 */
export function updateVersionDraft(id: string, patch: { title: string; sections: PrdSection[] }): boolean {
  const target = getVersion(id)
  if (!target || target.status !== 'draft') return false
  const overlay = readOverlay()
  overlay.contentPatch[id] = { title: patch.title, sections: patch.sections }
  writeJSON(KEY_VERSIONS, overlay)
  return true
}

/** 状态流转：发布 / 归档 / 恢复；同一产品线仅保留一个「已發布」生效版本 */
export function setVersionStatus(id: string, status: PrdVersionStatus): void {
  const target = getVersion(id)
  if (!target) return
  const overlay = readOverlay()
  if (status === 'published') {
    for (const v of loadVersions(target.productKey)) {
      if (v.status === 'published' && v.id !== id) {
        overlay.statusPatch[v.id] = { status: 'archived', publishedAt: v.publishedAt }
      }
    }
  }
  overlay.statusPatch[id] = {
    status,
    publishedAt: status === 'published' ? dayjs().format('YYYY-MM-DD HH:mm') : target.publishedAt,
  }
  writeJSON(KEY_VERSIONS, overlay)
}

/* ── 批注 ── */

export function loadAnnotations(versionId: string): PrdAnnotation[] {
  const all = readJSON<PrdAnnotation[] | null>(KEY_ANNOTATIONS, null)
  if (all == null) {
    const seeds = seedAnnotations()
    writeJSON(KEY_ANNOTATIONS, seeds)
    return seeds.filter(a => a.versionId === versionId)
  }
  return all.filter(a => a.versionId === versionId)
}

function mutateAnnotations(fn: (all: PrdAnnotation[]) => PrdAnnotation[]): void {
  const all = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, seedAnnotations())
  writeJSON(KEY_ANNOTATIONS, fn(all))
}

export function addAnnotation(input: Omit<PrdAnnotation, 'id' | 'createdAt' | 'likes' | 'replies'>): PrdAnnotation {
  const ann: PrdAnnotation = {
    ...input, id: `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: dayjs().format('YYYY-MM-DD HH:mm'), likes: [], replies: [],
  }
  mutateAnnotations(all => [...all, ann])
  return ann
}

export function removeAnnotation(id: string): void {
  mutateAnnotations(all => all.filter(a => a.id !== id))
}

export function toggleAnnotationLike(id: string, user: string): void {
  mutateAnnotations(all => all.map(a => {
    if (a.id !== id) return a
    const liked = a.likes.includes(user)
    return { ...a, likes: liked ? a.likes.filter(u => u !== user) : [...a.likes, user] }
  }))
}

export function addAnnotationReply(id: string, reply: { author: string; text: string; isAuthor: boolean }): void {
  mutateAnnotations(all => all.map(a => a.id === id ? {
    ...a,
    replies: [...a.replies, {
      id: `rp-${Date.now().toString(36)}`, author: reply.author, text: reply.text,
      createdAt: dayjs().format('YYYY-MM-DD HH:mm'), isAuthor: reply.isAuthor,
    }],
  } : a))
}

/* ── 阅读进度 ── */

export function loadProgress(versionId: string): number {
  if (cache?.progress?.[versionId] != null) return cache.progress[versionId]
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  return map[versionId]?.section ?? 0
}

export function saveProgress(versionId: string, section: number): void {
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  map[versionId] = { section, at: dayjs().format('YYYY-MM-DD HH:mm') }
  writeJSON(KEY_PROGRESS, map)
}

/** 书架「最近阅读」：按最近阅读时间倒序，最多取 limit 条 */
export function loadProgressList(limit = 6): { versionId: string; section: number; at: string }[] {
  if (cache?.progressItems) return cache.progressItems.slice(0, limit)
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  return Object.entries(map)
    .map(([versionId, v]) => ({ versionId, section: v.section, at: v.at }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
}

/** 书架「继续阅读」：取最近一次阅读的版本 */
export function latestProgress(): { versionId: string; section: number; at: string } | null {
  if (cache?.progressItems) return cache.progressItems[0] ?? null
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  const entries = Object.entries(map).sort((a, b) => b[1].at.localeCompare(a[1].at))
  const first = entries[0]
  return first ? { versionId: first[0], section: first[1].section, at: first[1].at } : null
}

/* ── 版本 diff（修改记录） ── */

export interface PrdBlockChange {
  kind: 'added' | 'removed' | 'modified'
  blockId: string
  sectionTitle: string
  type: PrdBlockType
  before?: string
  after?: string
}

/** 块类型中文标签（diff 摘要用；type 变化时在修改记录里给出可读名） */
const BLOCK_TYPE_LABEL: Record<PrdBlockType, string> = {
  h3: '標題', p: '段落', li: '列表', quote: '引用', table: '表格', image: '圖片', math: '公式',
}

/**
 * 块的结构/样式签名：text 未变但类型/行内格式/列表/表格行/图注/标题级别变化时，用它做 diff 展示，
 * 避免统一编辑器里「改了格式或表格却在修改记录看不见」。仅用于展示，不参与存储。
 * Spec 验收要求：同尺寸表格改字、标题/格式值变更均须进入 diff。
 */
function blockSignature(b: PrdBlock): string {
  const head = BLOCK_TYPE_LABEL[b.type] ?? b.type
  if (b.type === 'table') {
    const rows = b.rows ?? []
    const cols = rows.reduce((m, r) => Math.max(m, r.length), 0)
    // 单元格内容摘要：同尺寸但改字必须检出；取每行首尾单元格拼接作为轻量指纹。
    const fingerprint = rows.map(r => `${r[0] ?? ''}|${r[r.length - 1] ?? ''}`).join(';')
    return `${head} ${rows.length}×${cols} · ${fingerprint}`
  }
  if (b.type === 'image') return `${head}${b.caption ? ` · ${b.caption}` : ''}${b.alt ? ` · alt:${b.alt}` : ''} · 寬${b.width ?? 100}%`
  const parts: string[] = [head]
  if (b.type === 'h3' && b.headingLevel) parts.push(`H${b.headingLevel}`)
  if (b.listKind) parts.push(b.listKind === 'ol' ? '有序' : '無序')
  // 格式值变更（颜色/字号/粗体等）须检出，不仅计数段数。
  if (b.formats?.length) parts.push(`行內格式[${b.formats.map(f => `${f.start}-${f.end}:${f.bold ? 'B' : ''}${f.italic ? 'I' : ''}${f.underline ? 'U' : ''}${f.color ?? ''}${f.size ?? ''}`).join(',')}]`)
  if (b.lists?.length) parts.push(`行級列表[${b.lists.map(l => `${l.start}-${l.end}:${l.kind}`).join(',')}]`)
  return parts.join(' · ')
}

export function diffVersions(oldV: PrdDocVersion, newV: PrdDocVersion): PrdBlockChange[] {
  const oldBlocks = new Map<string, { block: PrdBlock; section: PrdSection }>()
  for (const s of oldV.sections) for (const b of s.blocks) oldBlocks.set(b.id, { block: b, section: s })
  const newIds = new Set<string>()
  const changes: PrdBlockChange[] = []
  for (const s of newV.sections) {
    for (const b of s.blocks) {
      newIds.add(b.id)
      const old = oldBlocks.get(b.id)
      if (!old) {
        changes.push({ kind: 'added', blockId: b.id, sectionTitle: s.title, type: b.type, after: b.text })
      } else if (old.block.text !== b.text) {
        changes.push({ kind: 'modified', blockId: b.id, sectionTitle: s.title, type: b.type, before: old.block.text, after: b.text })
      } else {
        // text 相同：仍可能改了类型 / 行内格式 / 列表 / 表格行 / 图注 —— 用签名摘要暴露出来
        const os = blockSignature(old.block)
        const ns = blockSignature(b)
        if (os !== ns) {
          changes.push({ kind: 'modified', blockId: b.id, sectionTitle: s.title, type: b.type, before: os, after: ns })
        }
      }
    }
  }
  for (const [id, { block, section }] of oldBlocks) {
    if (!newIds.has(id)) {
      changes.push({ kind: 'removed', blockId: id, sectionTitle: section.title, type: block.type, before: block.text })
    }
  }
  return changes
}

/** 文本差异切分：公共前缀 / 后缀保留，中段标红（删）标绿（增） */
export function splitDiff(before: string, after: string): { prefix: string; midB: string; midA: string; suffix: string } {
  let p = 0
  const minLen = Math.min(before.length, after.length)
  while (p < minLen && before[p] === after[p]) p++
  let s = 0
  while (s < minLen - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++
  return {
    prefix: before.slice(0, p),
    midB: before.slice(p, before.length - s),
    midA: after.slice(p, after.length - s),
    suffix: s > 0 ? before.slice(before.length - s) : '',
  }
}

/* ── 后端建档种子（第二阶段落库） ── */

/**
 * 需求文档库的内置示例数据：分類頁簽 / 產品線 / 版本快照。
 *
 * 为什么由前端导出而不是在后端另写一份：文档版式与示例正文的真源一直在本文件，
 * 一旦 Java 里也写一份，两边就会从第一次内容修改开始漂移。本函数只供
 * `scripts/gen-prd-book-seed.mjs` 在构建期读取并导出成后端 classpath JSON（入库产物），
 * 运行时代码不调用它。
 *
 * 内置批注的点赞/回复刻意不随种子入库：它们绑的是虚构人名，无法对齐 sys_user 主键，
 * 宁可初始为 0，也不拿假身分污染外键与审计链。批注正文（含作者显示名快照）仍入库。
 */
export function prdBookFixtures(): {
  categories: PrdCategory[]
  products: PrdProduct[]
  versions: PrdDocVersion[]
  annotations: { versionId: string; segments: { blockId: string; start: number; end: number }[]; quote: string; comment: string; author: string; createdAt: string }[]
} {
  return {
    categories: SEED_CATEGORIES.map(c => ({ ...c })),
    products: SEED_PRODUCTS.map(p => ({ ...p })),
    versions: seedVersions().map(v => ({ ...v, sections: structuredClone(v.sections) })),
    annotations: seedAnnotations().map(a => ({
      versionId: a.versionId, segments: a.segments.map(s => ({ ...s })),
      quote: a.quote, comment: a.comment, author: a.author, createdAt: a.createdAt,
    })),
  }
}