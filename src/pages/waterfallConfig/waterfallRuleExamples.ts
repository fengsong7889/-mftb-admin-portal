/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 第一阶段界面固定样例，不是混排执行器，不读取实际候选、订单或曝光。
 * 每个分支的结果与解释预先写定；切换案例只切换展示，不计算真实频控与计费。
 * 临时文案遵循界面先行约定；责任人为本模块实施者，第二阶段接入前统一补 i18n 与验证。
 */
export type RulePreviewScope = 'food' | 'content' | 'custom'
export type ExampleOutcome = 'selected' | 'refill' | 'natural' | 'empty'

export interface RuleExampleRow {
  position: number
  algorithm: string
  candidates: string
  merchant: string | null
  source: string
  outcome: ExampleOutcome
  reason: string
}

export interface RuleExampleCase {
  key: string
  label: string
  premise: string
  allocation: string
  conclusion: string
  accounting: string
  rows: RuleExampleRow[]
  attached?: string
}

export interface RuleExampleGroup {
  key: string
  title: string
  cases: [RuleExampleCase, ...RuleExampleCase[]]
}

const PAID: RuleExampleGroup = {
  key: 'paid', title: '同商家多個付費產品', cases: [
    {
      key: 'paid-normal', label: '同頁衝突',
      premise: 'A 同時具有星星、盤活及投流的有效權益；所有商家均通過資格、頻控與歷史去重。候選次序視為各算法本輪已給定的結果。',
      allocation: '星星第 2 位 → 盤活第 3 位 → 投流第 6 位',
      conclusion: 'A 只保留在第 2 位。不同產品的金額、購買天數及原始分數不參與跨池比較。',
      accounting: 'A 的主來源僅為星星 S1；A 的盤活、投流來源不新增曝光消耗。返回結果本身不計曝光。',
      rows: [
        { position: 2, algorithm: '星星 S1', candidates: 'A → B', merchant: 'A', source: '星星 S1', outcome: 'selected', reason: '本頁最靠前的付費坑位先選中 A。' },
        { position: 3, algorithm: '盤活 R1', candidates: 'A → C', merchant: 'C', source: '盤活 R1', outcome: 'refill', reason: 'A 已被第 2 位選中，原盤活池遞補 C。' },
        { position: 6, algorithm: '投流 T1', candidates: 'A → D', merchant: 'D', source: '投流 T1', outcome: 'refill', reason: 'A 已被使用，原投流池遞補 D，不借用其他付費池。' },
      ],
    },
    {
      key: 'paid-history', label: 'A 已在上一頁出現',
      premise: '同一瀏覽 session 的上一頁已下發 A；本頁候選與「同頁衝突」相同。換廣告產品不清除歷史。',
      allocation: '先排除歷史 A → 第 2 位 → 第 3 位 → 第 6 位',
      conclusion: 'A 本頁完全排除，即使上一頁是自然曝光、本頁是付費命中，也不能再次展示。',
      accounting: '不修改上一頁的主來源；新 session 也不會清零獨立的算法頻控。',
      rows: [
        { position: 2, algorithm: '星星 S1', candidates: 'A → B', merchant: 'B', source: '星星 S1', outcome: 'refill', reason: 'A 命中 session 歷史集合，遞補 B。' },
        { position: 3, algorithm: '盤活 R1', candidates: 'A → C', merchant: 'C', source: '盤活 R1', outcome: 'refill', reason: '換成盤活來源仍不能重新展示 A。' },
        { position: 6, algorithm: '投流 T1', candidates: 'A → D', merchant: 'D', source: '投流 T1', outcome: 'refill', reason: '有投流權益不構成跨頁去重豁免。' },
      ],
    },
  ],
}

const SUPPORT: RuleExampleGroup = {
  key: 'support', title: '付費與扶持競爭', cases: [
    {
      key: 'support-paid', label: '付費實際選中 A',
      premise: '聯盟扶持在第 1 位，星星付費在第 2 位。A 同時符合兩池資格，扶持位置不轉成付費位置。',
      allocation: '先分配付費第 2 位 → 再分配扶持第 1 位',
      conclusion: 'A 留在星星位，B 留在聯盟位。來源分配先後不改變最終展示位置。',
      accounting: 'A 可計入「聯盟商家整體觸達」分析，但不能同時記為聯盟坑位的獨立扶持履約。',
      rows: [
        { position: 1, algorithm: '聯盟 L1', candidates: 'A → B', merchant: 'B', source: '聯盟 L1', outcome: 'refill', reason: 'A 已由付費第 2 位選中，同一聯盟池遞補 B。' },
        { position: 2, algorithm: '星星 S1', candidates: 'A → C', merchant: 'A', source: '星星 S1', outcome: 'selected', reason: '付費層先分配，但 A 不會被搬到第 1 位。' },
      ],
    },
    {
      key: 'support-recalled', label: 'A 僅被付費召回',
      premise: '星星本輪候選次序為 C → A，因此實際選中 C。A 雖然買過星星，卻沒有贏得本頁付費坑位。',
      allocation: '第 2 位選 C → 第 1 位仍可選 A',
      conclusion: 'A 可以得到聯盟扶持。只排除付費已選商家，不排除整個付費召回池。',
      accounting: 'A 的主來源是聯盟 L1，不因 A 買過星星而順便核銷星星曝光。',
      rows: [
        { position: 1, algorithm: '聯盟 L1', candidates: 'A → B', merchant: 'A', source: '聯盟 L1', outcome: 'selected', reason: 'A 未被付費位選中，扶持資格仍保留。' },
        { position: 2, algorithm: '星星 S1', candidates: 'C → A', merchant: 'C', source: '星星 S1', outcome: 'selected', reason: '遵循本池原算法次序選 C，不為 A 預留未來位置。' },
      ],
    },
    {
      key: 'support-shortage', label: '扶持池只剩 A',
      premise: '星星選中 A；聯盟池只有 A，自然池有合格的 E。自然補位在原生來源分配完後才處理。',
      allocation: '星星選 A → 聯盟跳過 A → 自然補 E',
      conclusion: '扶持位不留白框，也不重複放 A；改用自然 E，且如實標記自然來源。',
      accounting: 'E 的自然展示不算聯盟獨立扶持履約，也不扣除任何原廣告曝光包。',
      rows: [
        { position: 1, algorithm: '聯盟 L1', candidates: 'A；自然池：A → E', merchant: 'E', source: '自然 O1', outcome: 'natural', reason: '同一扶持池耗盡，排除已選 A 後由自然 E 補位。' },
        { position: 2, algorithm: '星星 S1', candidates: 'A → C', merchant: 'A', source: '星星 S1', outcome: 'selected', reason: '保留已贏得的付費來源，不再複製到聯盟位。' },
      ],
    },
  ],
}

const MIXED: RuleExampleGroup = {
  key: 'mixed', title: '多來源與頻控', cases: [
    {
      key: 'mixed-normal', label: '全部合格',
      premise: 'A 同時具備多個合法來源及招牌／皮膚權益，時段廣告處於有效餐段；本例為美食外賣門店場景。',
      allocation: '付費 2 → 3 → 6 → 8；扶持 1 → 4；策略 9',
      conclusion: '一商家一張卡片，唯一主來源；標籤／皮膚附著在卡片上，不新增坑位。',
      accounting: '獨立展示權益按自身協議記錄；不能因附著皮膚，就給多個占位產品各核銷一次曝光。',
      attached: '商家 A：金字招牌＋人氣皮膚（假設均具有效權益且樣式相容）；主來源仍是星星 S1。',
      rows: [
        { position: 1, algorithm: '聯盟 L1', candidates: 'A → B', merchant: 'B', source: '聯盟 L1', outcome: 'refill', reason: '付費層已選 A，扶持原池遞補 B。' },
        { position: 2, algorithm: '星星 S1', candidates: 'A → H', merchant: 'A', source: '星星 S1', outcome: 'selected', reason: '最靠前付費位選中 A，不比較不同產品售價。' },
        { position: 3, algorithm: '盤活 R1', candidates: 'A → C', merchant: 'C', source: '盤活 R1', outcome: 'refill', reason: '跳過已選 A，保留本產品的占位來源。' },
        { position: 4, algorithm: '新店 N1', candidates: 'A → E', merchant: 'E', source: '新店 N1', outcome: 'refill', reason: '新店屬扶持層，遞補 E，不視為付費產品。' },
        { position: 6, algorithm: '投流 T1', candidates: 'A → D', merchant: 'D', source: '投流 T1', outcome: 'refill', reason: 'A 未在投流位展示，不消耗 A 的投流包。' },
        { position: 8, algorithm: '時段 P1', candidates: 'A → F', merchant: 'F', source: '時段 P1', outcome: 'refill', reason: '有效餐段內遞補 F；過期餐段沒有准入資格。' },
        { position: 9, algorithm: '猜你喜歡 G1', candidates: 'A → G', merchant: 'G', source: '猜你喜歡 G1', outcome: 'refill', reason: '非付費策略同樣排除已選商家。' },
      ],
    },
    {
      key: 'mixed-cap', label: 'A 達投流頻控上限',
      premise: 'A 在當前適用的投流 T1 已達窗口上限；本例其他候選均未達限。整流排他先於付費／扶持分配。',
      allocation: '本輪全來源排除 A → 付費 → 扶持 → 策略 → 自然',
      conclusion: 'A 連星星、聯盟及自然來源都不能出現，不能改標自然來繞過頻控。',
      accounting: 'T1 仍按其算法實例獨立計數；其他來源不替 T1 加次數。這是全來源排他，不是合併所有算法的計數。',
      rows: [
        { position: 1, algorithm: '聯盟 L1', candidates: 'A → B', merchant: 'B', source: '聯盟 L1', outcome: 'refill', reason: '整流排他先排除 A，再選 B。' },
        { position: 2, algorithm: '星星 S1', candidates: 'A → H', merchant: 'H', source: '星星 S1', outcome: 'refill', reason: 'A 買過星星也不能豁免整流頻控排他。' },
        { position: 6, algorithm: '投流 T1', candidates: 'A → D', merchant: 'D', source: '投流 T1', outcome: 'refill', reason: '達到 M 次後不再分配第 M＋1 次，遞補 D。' },
        { position: 10, algorithm: '自然 O1', candidates: 'A → J', merchant: 'J', source: '自然 O1', outcome: 'natural', reason: '自然池也讀取本輪禁止集合，排除 A。' },
      ],
    },
    {
      key: 'mixed-budget', label: 'A 僅投流包耗盡',
      premise: 'A 的投流包耗盡，但沒有觸發頻控整流排他；星星權益仍有效，所有歷史去重均通過。',
      allocation: '移除 A 的投流來源 → 星星仍可選 A → 其餘來源遞補',
      conclusion: '單一產品失去資格不等於商家全域封禁。A 可以保留有效星星來源。',
      accounting: '耗盡的投流包不再消耗；其他有效權益仍按自己的協議履約。',
      rows: [
        { position: 2, algorithm: '星星 S1', candidates: 'A → H', merchant: 'A', source: '星星 S1', outcome: 'selected', reason: '星星資格仍有效，且 A 未被全源排除。' },
        { position: 6, algorithm: '投流 T1', candidates: 'A（權益耗盡）→ D', merchant: 'D', source: '投流 T1', outcome: 'refill', reason: '只移除 A 的失效投流來源，遞補 D。' },
      ],
    },
    {
      key: 'mixed-empty', label: '所有來源均無候選',
      premise: '所有合法候選池都只有 A，且 A 已達適用投流實例的頻控上限；已確認遍歷完候選，並非上游超時。',
      allocation: '先全源排除 A → 各原池均空 → 自然也無合格商家',
      conclusion: '本輪沒有可展示商家，明確結束；不取消頻控、不自動擴距，也不無限重試湊滿。',
      accounting: '沒有展示就沒有本輪曝光消耗。若是上游超時，應返回可重試狀態，而不是宣稱候選永久耗盡。',
      rows: [
        { position: 1, algorithm: '聯盟 L1', candidates: 'A；自然池：A', merchant: null, source: '無', outcome: 'empty', reason: '扶持與自然來源均不能繞過本輪禁止集合。' },
        { position: 2, algorithm: '星星 S1', candidates: 'A；自然池：A', merchant: null, source: '無', outcome: 'empty', reason: '買過星星不構成頻控豁免，原池與自然均無替補。' },
        { position: 6, algorithm: '投流 T1', candidates: 'A；自然池：A', merchant: null, source: '無', outcome: 'empty', reason: '沒有同池下一名或其他自然商家，結束本輪。' },
      ],
    },
  ],
}

const CONTENT: RuleExampleGroup = {
  key: 'content', title: '同維度星星與自然補位', cases: [
    {
      key: 'content-normal', label: '兩個星星坑位',
      premise: '本例兩個星星坑位與自然池均符合當前頻道及展示維度；類目模式另外假設候選都屬於已選分類。字母代表所屬商家。',
      allocation: '星星第 2 位 → 星星第 3 位 → 自然第 1 位',
      conclusion: '同商家只出現一次；商品維度也按所屬商家去重，不能改推同店另一商品繞過。',
      accounting: '僅展示兼容當前維度的內容。本例不引入投流、盤活或扶持產品，也不擴大展示分類。',
      rows: [
        { position: 1, algorithm: '自然 O1', candidates: 'A → B → C', merchant: 'C', source: '自然 O1', outcome: 'natural', reason: '自然最後填充，跳過已在星星位選中的 A、B。' },
        { position: 2, algorithm: '星星 S1', candidates: 'A → B', merchant: 'A', source: '星星 S1', outcome: 'selected', reason: '第 2 位先選中 A 對應的門店／商品。' },
        { position: 3, algorithm: '星星 S1', candidates: 'A → B', merchant: 'B', source: '星星 S1', outcome: 'refill', reason: '即使換成 A 的另一件商品，仍須跳過該商家並遞補 B。' },
      ],
    },
    {
      key: 'content-empty', label: '小商圈供給不足',
      premise: '本例目標 3 個位置，全部合法池合計只有商家 A；候選已遍歷完，並非召回超時。',
      allocation: '星星第 2 位選 A → 其餘位置排除 A → 自然也耗盡',
      conclusion: '只返回 A，結束本次列表；不複製商家湊滿，不跨分類或自動擴距。',
      accounting: '空結果不產生曝光，APP 不保留空白卡片；邏輯坑位與實際序號分開記錄。',
      rows: [
        { position: 1, algorithm: '自然 O1', candidates: 'A', merchant: null, source: '無', outcome: 'empty', reason: 'A 已被第 2 位使用，無其他合格自然候選。' },
        { position: 2, algorithm: '星星 S1', candidates: 'A', merchant: 'A', source: '星星 S1', outcome: 'selected', reason: '保留唯一合格商家，不為湊頁新增重複。' },
        { position: 3, algorithm: '星星 S1', candidates: 'A；自然池：A', merchant: null, source: '無', outcome: 'empty', reason: '原池與自然均無其他商家，返回短列表。' },
      ],
    },
  ],
}

const CUSTOM: RuleExampleGroup = {
  key: 'custom', title: '自訂固定清單', cases: [
    {
      key: 'custom-history', label: '歷史重複與清單邊界',
      premise: '固定清單只有 A、B；A 已在本 session 上一頁下發，B 合格。清單外的 C 即使自然分很高也不能召回。',
      allocation: '清單內資格檢查 → 排除歷史 A → 保留 B → 結束',
      conclusion: '只展示固定清單內的 B。啟用自然算法排序也不代表允許引入清單外內容。',
      accounting: '自訂模式不配置算法廣告坑位，不產生跨付費產品競爭或付費補位。',
      rows: [
        { position: 1, algorithm: '固定清單', candidates: 'A', merchant: null, source: '無', outcome: 'empty', reason: 'A 命中 session 歷史，不以清單外 C 補位。' },
        { position: 2, algorithm: '固定清單', candidates: 'B', merchant: 'B', source: '固定清單', outcome: 'selected', reason: 'B 在清單內且尚未出現，保留此結果。' },
      ],
    },
  ],
}

/** 仅控制各界面能看到哪些说明样例，不作为服务端产品兼容性白名单。 */
export const RULE_EXAMPLES: Record<RulePreviewScope, [RuleExampleGroup, ...RuleExampleGroup[]]> = {
  food: [PAID, SUPPORT, MIXED],
  content: [CONTENT],
  custom: [CUSTOM],
}
