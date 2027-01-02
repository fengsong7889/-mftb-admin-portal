/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/** 投流广告公式、符号表与算例的单一展示源，也是这些口径的唯一权威来源。
 * 这里只提供展示数据，不参与任何计算：界面试算仍由 trialCalcMath.ts 负责。
 * 口径修订版本见 RULES_REVISION；仅在公式、符号、条件或算例的口径内容变更时递增。
 * 尚未闭合的口径登记在 pending，尚未实现的规则登记在 planned，由界面原样透出，不在此处替其下结论。
 * DOC_SOURCE 与各条的 section 只记录编写时参考过的需求文档快照，仅供溯源：界面不展示，
 * 文档后续变更也不回流到本文件；需要同步文档时走人工审阅后的单向导出。 */

/** 口径修订版本：界面出处标识的唯一来源。
 * 仅在口径内容（公式／符号／条件／算例）变更时递增并同步 updated；纯文案、标识或排版调整不递增。 */
export const RULES_REVISION = {
  version: 'R6',
  updated: '2027-01-02',
} as const

/** 编写时参考过的需求文档快照，仅供溯源：界面不展示、不参与任何判定，文档后续变更不回流。 */
export const DOC_SOURCE = {
  title: '投流广告产品需求文档（PRD）',
  version: 'V1.0.0',
  status: '草稿',
  docId: 'p-c3e8645ef7-v1.0.0',
} as const

export interface FormulaSymbol { symbol: string; meaning: string }
export interface FormulaExample { input: string; steps: string[]; result: string }
export type FormulaId =
  | 'tagSets' | 'coverage' | 'cosine' | 'jaccard'
  | 'decaySteps' | 'decayScore' | 'decayFinal' | 'windowScore' | 'capClamp'
  | 'rankMatch' | 'rankTrafficQuality' | 'rankDistanceHeat' | 'rankTagHeat'
  | 'scoreMatchFirst' | 'scoreConsumeFirst' | 'scoreCustom'
  | 'coldScore' | 'coldDistance' | 'coldTraffic'
  | 'quasiJaccard'
  | 'thresholdFilter' | 'recallPool' | 'truncationExemption'
  | 'cf' | 'quota' | 'clickLimit'

export interface FormulaSpec {
  id: FormulaId
  /** 编写时参考的需求文档章节，仅供溯源；界面不展示，文档后续变更不回流。 */
  section: string
  title: string
  /** 公式 LaTeX 源码，渲染层统一交给 KaTeX，不再转成 Unicode 文本。 */
  latex: string
  symbols: FormulaSymbol[]
  conditions: string[]
  example?: FormulaExample
  /** 与门槛无关的固定教学向量算例：商家×商家、用户×用户等两侧同口径场景使用。
   * 与 example 的区别是 example 按本条公式的默认两侧门槛（商家／用户）给出，pairExample 不绑定门槛。 */
  pairExample?: FormulaExample
  /** 尚未闭合的口径（待确认）；界面只展示，不据此改计算。 */
  pending?: string[]
  /** 规划中、当前实现尚未覆盖的规则；界面只展示，不据此改计算。 */
  planned?: string[]
}

export const FORMULA_SPECS: Record<FormulaId, FormulaSpec> = {
  tagSets: {
    id: 'tagSets', section: 'SECTION 09', title: '达标标签集合',
    latex: 'A = \\{\\,i \\mid a_i \\ge \\theta_m\\,\\},\\qquad B = \\{\\,j \\mid b_j \\ge \\theta_u\\,\\}',
    symbols: [
      { symbol: 'A', meaning: '商家达标标签集合' },
      { symbol: 'B', meaning: '用户达标标签集合' },
      { symbol: 'a_i', meaning: '第 i 个标签的商家有效分' },
      { symbol: 'b_j', meaning: '第 j 个标签的用户有效分' },
      { symbol: 'θ_m', meaning: '商家偏好识别最低分（1–1000 分，默认 50）' },
      { symbol: 'θ_u', meaning: '用户偏好识别最低分（1–100 分，默认 10）' },
    ],
    conditions: [
      '同一标签在同侧重复出现时只取最高有效分，不重复计覆盖、不叠加分值。',
      '匹配前两侧各自按门槛过滤；|B| = 0 时不走兴趣匹配，改走冷启动。',
    ],
    example: {
      input: 'θ_m = 50、θ_u = 10；商家标签：汉堡 120、炸鸡 80、饮品 30；用户标签：汉堡 40、炸鸡 15、甜品 25。',
      steps: [
        '商家达标集合 A = {汉堡 120, 炸鸡 80}（饮品 30 < 50 被过滤）。',
        '用户达标集合 B = {汉堡 40, 炸鸡 15, 甜品 25}（均 ≥ 10）。',
        '共同达标标签 A ∩ B = {汉堡, 炸鸡}，|A ∩ B| = 2；|B| = 3。',
      ],
      result: 'A = {汉堡, 炸鸡}，B = {汉堡, 炸鸡, 甜品}。',
    },
  },
  coverage: {
    id: 'coverage', section: 'SECTION 09', title: '标签覆盖率',
    latex: '\\text{coverage} = \\min\\left(100,\\ \\frac{|A \\cap B|}{|B|}\\times 100\\right)',
    symbols: [
      { symbol: '|A ∩ B|', meaning: '双方均达标的共同标签数' },
      { symbol: '|B|', meaning: '用户达标偏好标签总数（分母）' },
      { symbol: 'coverage', meaning: '覆盖率，0–100 %；分母为 0 时记 0，封顶 100' },
    ],
    conditions: [
      '分母只用用户侧达标标签数，不是两侧并集。',
      '分母为 0 时记 0，并转冷启动；覆盖率只作直接匹配准入，不作排序分。',
    ],
    example: {
      input: '沿用达标集合示例：A = {汉堡, 炸鸡}，B = {汉堡, 炸鸡, 甜品}；开启覆盖率门槛并配置为 30%。',
      steps: [
        '|A ∩ B| = 2，|B| = 3。',
        'coverage = min(100, 2 ÷ 3 × 100) = 66.67%。',
        '66.67% ≥ 30%，通过直接匹配准入。',
      ],
      result: 'coverage = 66.67%，在 30% 门槛下通过。',
    },
  },
  cosine: {
    id: 'cosine', section: 'SECTION 09', title: '余弦相似度',
    latex: '\\text{sim}_{\\cos} = \\frac{\\sum_{i=1}^{n} a_i \\cdot b_i}{\\sqrt{\\sum_{i=1}^{n} a_i^{2}}\\ \\times\\ \\sqrt{\\sum_{i=1}^{n} b_i^{2}}}',
    symbols: [
      { symbol: 'n', meaning: '参与计算的标签维度数（两侧达标集合的并集 A ∪ B）' },
      { symbol: 'a_i', meaning: '第 i 个标签的商家有效分（不达标记 0）' },
      { symbol: 'b_i', meaning: '第 i 个标签的用户有效分（不达标记 0）' },
      { symbol: 'sim_cos', meaning: '余弦相似度，0–1；分母为 0 时记 0' },
    ],
    conditions: [
      '维度取两侧达标集合的并集 A ∪ B，已被门槛过滤的标签不进入维度；单侧不存在或不达标的维度补 0。',
      '分母保留单侧标签，不能只保留共同标签计算模长。',
      '以完整向量的 L2 模长归一，等价于先将两侧各自除以其模长再做点积；比较的是分布方向。',
      '整侧同比放大不改变余弦结果。',
    ],
    example: {
      input: '沿用达标集合示例，按并集 A ∪ B = {汉堡, 炸鸡, 甜品}（n = 3）构造向量：a = (120, 80, 0)，b = (40, 15, 25)。',
      steps: [
        '分子 Σ a_i·b_i = 120×40 + 80×15 + 0×25 = 4800 + 1200 + 0 = 6000。',
        'Σ a_i² = 120² + 80² + 0² = 20800；Σ b_i² = 40² + 15² + 25² = 2450。',
        '分母 = √20800 × √2450 = √(20800 × 2450) ≈ 7138.63（中间量不提前舍入）。',
        'sim_cos = 6000 ÷ 7138.63 ≈ 0.8405。',
      ],
      result: 'sim_cos ≈ 0.8405，即 84.05%。',
    },
    pairExample: {
      input: '固定教学向量（与门槛无关，两侧同口径场景通用）：a = (60, 80, 0)，b = (60, 80, 100)，n = 3（汉堡 60/60、炸鸡 80/80、甜品 0/100）。',
      steps: [
        '点积 = 60×60 + 80×80 + 0×100 = 10,000。',
        '左侧平方和 = 60² + 80² = 10,000；右侧平方和 = 60² + 80² + 100² = 20,000。',
        '分母 = √10,000 × √20,000 = 10,000√2。',
        'sim_cos = 10,000 ÷ 10,000√2 = 1/√2 ≈ 0.7071。',
      ],
      result: 'sim_cos ≈ 0.7071，即 70.71%。',
    },
  },
  jaccard: {
    id: 'jaccard', section: 'SECTION 09', title: '加权 Jaccard',
    latex: '\\text{sim}_{\\text{wJ}} = \\frac{\\sum_{i=1}^{n}\\min(a_i,\\ b_i)}{\\sum_{i=1}^{n}\\max(a_i,\\ b_i)}',
    symbols: [
      { symbol: 'n', meaning: '参与计算的标签维度数（两侧达标集合的并集 A ∪ B）' },
      { symbol: 'a_i', meaning: '第 i 个标签的商家有效分（不达标记 0）' },
      { symbol: 'b_i', meaning: '第 i 个标签的用户有效分（不达标记 0）' },
      { symbol: 'sim_wJ', meaning: '加权 Jaccard 相似度，0–1；分母为 0 时记 0' },
    ],
    conditions: [
      '按有效分加权的重叠比例，不是只按标签个数计算的集合 Jaccard，也不是覆盖率。',
      '直接使用有效分的最小值之和除以最大值之和，不先将两侧分数各自归一为总和 1；对绝对量级敏感。',
      '与余弦的得分分布不同，门槛不能直接互换。',
    ],
    example: {
      input: '沿用余弦示例向量（n = 3）：a = (120, 80, 0)，b = (40, 15, 25)。',
      steps: [
        'Σ min(a_i, b_i) = min(120,40) + min(80,15) + min(0,25) = 40 + 15 + 0 = 55。',
        'Σ max(a_i, b_i) = max(120,40) + max(80,15) + max(0,25) = 120 + 80 + 25 = 225。',
        'sim_wJ = 55 ÷ 225 ≈ 0.2444。',
      ],
      result: 'sim_wJ ≈ 0.2444，即 24.44%；同一组数据的 sim_cos 为 84.05%。',
    },
    pairExample: {
      input: '沿用同一组固定教学向量（与门槛无关）：a = (60, 80, 0)，b = (60, 80, 100)，n = 3。',
      steps: [
        'Σ min(a_i, b_i) = 60 + 80 + 0 = 140。',
        'Σ max(a_i, b_i) = 60 + 80 + 100 = 240。',
        'sim_wJ = 140 ÷ 240 = 7/12 ≈ 0.5833。',
      ],
      result: 'sim_wJ ≈ 0.5833，即 58.33%；同一组输入的 sim_cos 为 70.71%。',
    },
  },
  thresholdFilter: {
    id: 'thresholdFilter', section: 'SECTION 09', title: '偏好门槛与达标集合',
    latex: 'A_u = \\{i \\mid b_i \\ge \\theta_u\\},\\qquad A_m = \\{j \\mid a_j \\ge \\theta_m\\}',
    symbols: [
      { symbol: 'θ_u', meaning: '用户偏好识别最低分（用户侧门槛）' },
      { symbol: 'θ_m', meaning: '商家偏好识别最低分（商家侧门槛）' },
      { symbol: 'b_i', meaning: '用户第 i 个标签的有效分' },
      { symbol: 'a_j', meaning: '商家第 j 个标签的有效分' },
      { symbol: 'A_u / A_m', meaning: '用户／商家达标标签集合；覆盖率分母为 |A_u|，不按数量截断' },
    ],
    conditions: [
      '两侧门槛独立配置：商家聚合全体买家订单、用户仅本人订单，量级不同不可共用一个门槛。',
      '门槛只做准入过滤、不参与排序；未达标的标签不进入集合，也不恢复被过滤的原始分。',
      '售罄或下架商品标签截断：商家标签对应的商品全部售罄或下架时，该标签不计入 A_m，覆盖率分子与相似度维度一并剔除。',
      '同一标签重复出现只取最高有效分，不重复计覆盖、不叠加分值。',
    ],
    example: {
      input: '用户标签 {汉堡 100, 沙拉 12, 薯条 8}，θ_u = 10；商家标签 {汉堡 120, 沙拉 30, 甜品 20}，θ_m = 50。',
      steps: [
        '用户达标 A_u = {汉堡 100, 沙拉 12}（薯条 8 < 10 不达标），|A_u| = 2。',
        '商家达标 A_m = {汉堡 120}（沙拉 30、甜品 20 < 50 不达标），|A_m| = 1。',
        '交集 A_u ∩ A_m = {汉堡}，覆盖数 1；覆盖率 = 1 ÷ 2 = 50%。',
        '若该商家汉堡商品已售罄或下架：A_m 变为空集，覆盖率降为 0%，该商家转冷启动／准空分支。',
      ],
      result: '覆盖率 50%；唯一达标标签售罄或下架时覆盖率归 0。',
    },
  },
  recallPool: {
    id: 'recallPool', section: 'SECTION 02', title: '召回候选池约束链',
    latex: '\\mathrm{Pool} = \\bigl\\{\\, m \\;\\big|\\; \\text{已购}(m) \\;\\land\\; \\text{余量}(m) > 0 \\;\\land\\; \\text{可展示}(m) \\;\\land\\; \\text{区域}(m) \\;\\land\\; \\text{时段}(m) \\,\\bigr\\}',
    symbols: [
      { symbol: 'Pool', meaning: '本轮可展示候选池，是后续标签匹配、排序与频控的唯一输入' },
      { symbol: '已购(m)', meaning: '商家 m 已购本广告' },
      { symbol: '余量(m)', meaning: '商家 m 的流量包剩余次数，须大于 0' },
      { symbol: '可展示(m)', meaning: '商家资格允许展示：营业中／休息一会／爆单／打烊接收预定为可配置；打烊不接收预定、待签约、已下架、已终止、未入驻为强制不展示' },
      { symbol: '区域(m)', meaning: '配送范围内：用户到商家的直线距离落在商家配送范围；用户所在商圈：商家商圈归属 ∩ 用户所在商圈' },
      { symbol: '时段(m)', meaning: '当前主营时段优先；各补齐层（辅营／相邻／全时段）整体排在当前时段层之后，层内排序、跨层去重' },
    ],
    conditions: [
      '过滤顺序固定：已购本广告 → 流量包余量 → 商家资格 → 区域 → 时段分层；先命中先丢弃。',
      '商家级丢弃优先于标签计算：被丢弃的商家其标签完全不参与覆盖率与相似度，分数再高也不进池。',
      '售罄或下架商品标签截断：进池商家的标签若对应商品全部售罄或下架，该标签不计入商家达标集合。',
      '候选不足时按补齐层顺序逐层补：辅营时段（含当前时段的辅营商家）／相邻时段；全时段为固定层，恒在可配层之后生效；各层取完仍不足交由瀑布流自然流量兜底算法补位（终态）；不放宽配送限制凑数。',
      '真实执行端尚未接入：本规格描述目标规则，配置可保存不等于生产已按此执行。',
    ],
    example: {
      input: '用户当前时段＝午餐，区域召回范围＝配送范围内，θ_m = 50。候选：甲（已购、余量 900、营业中、配送覆盖、主营午餐、标签{汉堡 120, 沙拉 30}）、乙（已购、余量 800、打烊不接收预定、标签{汉堡 200}）、丙（已购、余量 700、营业中、配送覆盖、主营晚餐、标签{汉堡 90}，汉堡商品已下架）。',
      steps: [
        '甲：已购 ✓ 余量 ✓ 资格 ✓ 区域 ✓ → 进池；时段层＝当前；标签达标 {汉堡}（沙拉 30 < 50 不达标）。',
        '乙：资格不通过（打烊不接收预定）→ 丢弃，其汉堡 200 分不参与任何计算。',
        '丙：前三道通过 → 进池；时段层＝其余（主营晚餐，非当前午餐）；汉堡标签因商品售罄或下架被截断，达标集合为空。',
        '丙达标集合为空意味着它无法走匹配路径，只能落入商家冷启动或准空分支。',
      ],
      result: '进池：甲（当前时段层）、丙（其余时段层，标签全被剔除）；丢弃：乙（资格不允许展示）。',
    },
  },
  truncationExemption: {
    id: 'truncationExemption', section: 'SECTION 09', title: '标签截断豁免：相似度输入范围',
    latex: '\\vec{v}_{\\text{off}} = (a_i, b_i)_{\\,i \\in A_u \\cup A_m},\\qquad \\vec{v}_{\\text{on}} = (a_i, b_i)_{\\,i \\in P_u \\cup P_m}',
    symbols: [
      { symbol: 'θ_u / θ_m', meaning: '用户／商家偏好识别最低分（两侧独立）' },
      { symbol: 'A_u / A_m', meaning: '达标标签集合（有效分 ≥ 门槛）' },
      { symbol: 'P_u / P_m', meaning: '全部有效正分标签集合（有效分 > 0，含未达标）' },
      { symbol: 'v_off / v_on', meaning: '豁免关闭／开启时的相似度输入向量：并集维度，缺失侧补 0' },
    ],
    conditions: [
      '豁免只改变相似度的输入维度：开启时未达门槛但仍有正分的标签也进入向量，按当前有效分参与。',
      '覆盖率分子分母、共同达标标签准入、冷启动判定与匹配标签热度均不受豁免影响。',
      '不恢复历史累计分：已被衰减清零或闲置清理的标签不会因开启豁免而回来。',
      '两侧都不达标的标签不进入并集；某侧不达标而另一侧达标时，只保留达标侧有效分。',
    ],
    example: {
      input: '用户标签 {汉堡 100, 沙拉 12, 薯条 8}，θ_u = 10；商家标签 {汉堡 120, 沙拉 30, 甜品 20}，θ_m = 50。',
      steps: [
        '关闭（默认）：A_u = {汉堡, 沙拉}，A_m = {汉堡}；向量维度 {汉堡, 沙拉} → 汉堡(120, 100)、沙拉(0, 12)。',
        '开启：P_u = {汉堡, 沙拉, 薯条}，P_m = {汉堡, 沙拉, 甜品}；向量维度 {汉堡, 沙拉, 薯条, 甜品} → 汉堡(120, 100)、沙拉(30, 12)、薯条(0, 8)、甜品(20, 0)。',
        '开启后多纳入：薯条（仅用户侧有分）、甜品（仅商家侧有分）；并把沙拉由 (0, 12) 修正为 (30, 12)。',
        '覆盖率两种模式均为 1 ÷ 2 = 50%（交集仍只有汉堡），证明豁免不改准入。',
      ],
      result: '关闭舍弃 3 项（薯条、甜品、沙拉商家侧分值），开启后全部纳入相似度；覆盖率不变。',
    },
  },
  decaySteps: {
    id: 'decaySteps', section: 'SECTION 08', title: '衰减次数',
    latex: '\\text{steps} = \\left\\lfloor \\frac{t}{D} \\right\\rfloor',
    symbols: [
      { symbol: 'steps', meaning: '已发生的衰减次数' },
      { symbol: 't', meaning: '距标签初始生效（或最近一次新增计数）已过去的天数' },
      { symbol: 'D', meaning: '衰减周期（1–365 天），每满一个周期扣一次分' },
    ],
    conditions: ['不足一个周期的天数不再扣分。'],
    example: {
      input: '商家「汉堡」标签初始有效分 s₀ = 120；D = 7 天、Δ = 1 分、C = 30 天；idle = 3；求 t = 25 天时的有效分。',
      steps: ['steps = ⌊25 ÷ 7⌋ = ⌊3.571⌋ = 3 次。'],
      result: 'steps = 3。',
    },
  },
  decayScore: {
    id: 'decayScore', section: 'SECTION 08', title: '衰减后有效分',
    latex: '\\text{score}(t) = \\max\\left(0,\\ s_0 - \\text{steps}\\times \\Delta\\right)',
    symbols: [
      { symbol: 's₀', meaning: '标签初始有效分（衰减起点）；新增计数时更新为当前累计有效分并把 t 归零' },
      { symbol: 'Δ', meaning: '每次衰减扣减的分值（1–100 分）' },
      { symbol: 'score(t)', meaning: '衰减后的标签有效分，不低于 0' },
    ],
    conditions: ['衰减到 0 的标签视为不达标。'],
    example: {
      input: '沿用衰减次数示例：s₀ = 120，steps = 3，Δ = 1。',
      steps: ['score(t) = max(0, 120 − 3 × 1) = max(0, 117) = 117 分。'],
      result: 'score(t) = 117 分，≥ 商家偏好识别最低分 50，参与匹配。',
    },
  },
  decayFinal: {
    id: 'decayFinal', section: 'SECTION 08', title: '无新增清理后的最终有效分',
    latex: '\\text{score}_{\\text{final}} = \\begin{cases} 0, & C \\text{ 已配置且 } \\text{idle} \\ge C \\\\ \\text{score}(t), & \\text{otherwise} \\end{cases}',
    symbols: [
      { symbol: 'idle', meaning: '该标签距离上一次新增计数的天数；恒有 idle ≤ t' },
      { symbol: 'C', meaning: '无新增清理天数（1–365 天）；留空表示不清理，此时恒有 score_final = score(t)' },
      { symbol: 'score_final', meaning: '最终有效分；触发清理时为 0' },
    ],
    conditions: [
      '无新增清理与衰减是两套独立计时，衰减任务更新时间不会重置「无新增」计时。',
      '清理只影响推荐有效分，原始订单历史不删除。',
      'C 留空表示不清理，此时恒有 score_final = score(t)。',
      '新增计数时 s₀ 更新为当前累计有效分、t 归零、idle 同时归零，因此恒有 idle ≤ t。',
      '计分窗口开启时本条被旁路：有效分由 windowScore 决定，线性衰减与无新增清理不再参与（窗口即遗忘机制）。',
    ],
    example: {
      input: '沿用衰减示例一（t = 25 天、idle = 3 天）未触发；同一标签若 t = 40 天、idle = 31 天（≥ C = 30 天）。',
      steps: [
        'idle = 3 < C = 30，未触发清理，score_final = score(t) = 117 分。',
        '清零例：steps = ⌊40 ÷ 7⌋ = 5，score(t) = max(0, 120 − 5 × 1) = 115 分。',
        'idle = 31 ≥ C = 30，触发清理，score_final = 0 分。',
      ],
      result: '未触发时 score_final = 117；触发后 score_final = 0，不再参与匹配与相似度计算。',
    },
  },
  windowScore: {
    id: 'windowScore', section: 'SECTION 08', title: '计分窗口有效分',
    latex: '\\text{score}_{\\text{win}} = \\min\\left(\\text{cap},\\ \\sum_{e \\in E,\\ \\text{age}(e) < W} \\text{points}(e)\\right)',
    symbols: [
      { symbol: 'E', meaning: '该标签的已完成且未退款订单计分事件集合（原始累计 ledger，不可变）' },
      { symbol: 'age(e)', meaning: '事件 e 距今天数（事件时间，滚动回看）' },
      { symbol: 'W', meaning: '计分窗口（1–365 天）；留空＝不启用，回退现行线性衰减口径' },
      { symbol: 'cap', meaning: '单标签有效分上限（护栏，非全店共享池）' },
      { symbol: 'score_win', meaning: '窗口开启时的有效分；出窗历史不计入但保留于原始累计' },
    ],
    conditions: [
      '窗口开启时线性衰减与无新增清理被旁路：窗口即遗忘机制，历史爆品出窗即归零。',
      '滚动窗口按事件时间回看 [0, W)，非整点重置；新品凭近期真实销售起量。',
      '原始累计分（raw）不变，供审计与退款回退；窗口只改有效分口径。',
      '窗口关闭（W 留空）时逐字节回到现行 decayScore/decayFinal 口径。',
    ],
    example: {
      input: 'W = 30 天、cap = 50000。炸鸡历史 burst 50000 分发生在 40 天前（已出窗）；鸡翅近期 300 分发生在 5 天前（窗口内）。',
      steps: [
        '炸鸡：age = 40 ≥ W = 30，出窗，窗口内加分 = 0 → score_win = min(50000, 0) = 0。',
        '鸡翅：age = 5 < 30，窗口内加分 = 300 → score_win = min(50000, 300) = 300。',
        '现行线性衰减对照：炸鸡 50000 − ⌊40÷7⌋×1 = 49995（仍主导）；鸡翅 300。',
      ],
      result: '窗口口径下供给强度由炸鸡主导翻转为鸡翅主导；历史爆品不再锁死推荐。',
    },
    pending: ['真实执行端需事件级窗口聚合（按订单完成时间回看 W 天）；本仓仅定义契约与试算。'],
  },
  capClamp: {
    id: 'capClamp', section: 'SECTION 08', title: '单标签有效分上限截断',
    latex: '\\text{effective}(tag) = \\min\\left(\\text{cap}_{tag},\\ \\text{score}(tag)\\right)',
    symbols: [
      { symbol: 'cap_tag', meaning: '该标签所属侧的单标签有效分上限（商家 50000／用户 1000／商品 50000 默认）' },
      { symbol: 'score(tag)', meaning: '窗口开启时为窗口内加分之和；关闭时为衰减后有效分' },
      { symbol: 'effective(tag)', meaning: '截断后的最终有效分，参与门槛准入与相似度/热度计算' },
    ],
    conditions: [
      '上限按单标签各自截断，不是全店共享额度池；历史爆品不会占满其他标签的加分空间。',
      '护栏职责：防刷分天花板、防数值失控；投流预算由流量包（剩余次数）硬约束，与上限无关。',
      '取消上限会失去刷分护栏并加剧历史污染，不采用。',
    ],
  },
  rankMatch: {
    id: 'rankMatch', section: 'SECTION 10', title: '匹配分归一',
    latex: '\\hat{x}_{\\text{match}} = \\min\\left(1,\\ \\max\\left(0,\\ \\text{sim}\\right)\\right)',
    symbols: [
      { symbol: 'sim', meaning: '匹配分，即 sim_cos 或 sim_wJ' },
      { symbol: 'x̂_match', meaning: '归一到 0–1 的匹配分' },
    ],
    conditions: ['各因子先各自归一到 0–1，再按排序策略合成得分。'],
  },
  rankTrafficQuality: {
    id: 'rankTrafficQuality', section: 'SECTION 10', title: '剩余比例与质量分归一',
    latex: '\\hat{x}_{\\text{traffic}} = \\frac{R}{T}\\quad (T > 0),\\qquad \\hat{x}_{\\text{quality}} = \\frac{q}{5}',
    symbols: [
      { symbol: 'R', meaning: '流量包剩余曝光次数（0–T）' },
      { symbol: 'T', meaning: '流量包总曝光次数（≥ 1）' },
      { symbol: 'q', meaning: '商家质量分（0–5）；无评分时记 0 且不参与硬过滤' },
    ],
    conditions: [
      '剩余次数 R 单独保留绝对值，仅用于「消耗优先」，不参与归一化平均。',
      '零分母：T = 0 时 x̂_traffic 记 0（按参数表 T ≥ 1，出现 0 视为异常数据），不做除法。',
    ],
  },
  rankDistanceHeat: {
    id: 'rankDistanceHeat', section: 'SECTION 10', title: '距离与匹配标签热度归一',
    latex: '\\hat{x}_{\\text{distance}} = 1 - \\min\\left(1,\\ \\frac{d}{d_{\\max}}\\right),\\qquad \\hat{x}_{\\text{heat}} = \\frac{H}{H_{\\max}}',
    symbols: [
      { symbol: 'd', meaning: '用户与商家的直线距离（公里）' },
      { symbol: 'd_max', meaning: '本轮参与排序的合格候选商家中，用户到商家直线距离的实际最大值；不是人工配置的配送范围上限' },
      { symbol: 'H', meaning: '命中标签热度：商家在双方均达标交集标签上的有效分之和' },
      { symbol: 'H_max', meaning: '本轮全部候选中 H 的最大值' },
    ],
    conditions: [
      'H 只统计已命中的交集标签，因此只在匹配达标者内部起次级排序作用。',
      '配送范围只作为上游召回边界；d_max 是召回过滤后候选池的实际最大直线距离，仅用于距离归一化。',
      '零分母：d_max = 0 时 x̂_distance 记 0；H_max = 0 时 x̂_heat 记 0，均不做除法、不作硬过滤。',
    ],
  },
  rankTagHeat: {
    id: 'rankTagHeat', section: 'SECTION 10', title: '匹配标签热度计算流程',
    latex: 'A = \\{\\,i \\mid a_i \\ge \\theta_m\\,\\},\\qquad B = \\{\\,j \\mid b_j \\ge \\theta_u\\,\\},\\qquad H = \\sum_{i \\in A \\cap B} a_i,\\qquad \\hat{x}_{\\text{heat}} = \\frac{H}{H_{\\max}}',
    symbols: [
      { symbol: 'N', meaning: '商家全部标签数，仅用于说明来源，不直接进入热度计算' },
      { symbol: 'A', meaning: '商家达标标签集合，由商家标签门槛决定' },
      { symbol: 'B', meaning: '用户达标标签集合，由用户标签门槛决定' },
      { symbol: 'A ∩ B', meaning: '双方均达标的交集标签，只有这些标签贡献热度' },
      { symbol: 'a_i', meaning: '交集标签在商家侧的有效分' },
      { symbol: 'H', meaning: '交集标签商家有效分之和；交集标签个数仅用于说明来源' },
      { symbol: 'H_max', meaning: '本轮候选商家中 H 的最大值，用于归一' },
    ],
    conditions: [
      '流程：商家全部标签 → 商家达标集合 A → 与用户达标集合 B 取交集 → 对交集标签的商家有效分求和。',
      '未达商家门槛、未达用户门槛或未匹配的标签都不贡献热度。',
      '同侧重复标签只取最高有效分，不重复累计。',
      '标签截断豁免只扩展相似度向量，不扩大热度统计范围。',
      'H_max = 0 时 x̂_heat 记 0，不做除法。',
    ],
    example: {
      input: '商家 A 共 100 个标签，其中 50 个达到商家门槛；用户达标标签中有 15 个与 A 匹配。15 个匹配标签的商家有效分合计为 1200；候选 B 的热度为 900。',
      steps: [
        '商家 A：100 个全部标签 → 50 个达标标签 → 与用户达标标签交集 15 个。',
        'H_A = 这 15 个交集标签的商家有效分之和 = 1200；100 和 50 只表示筛选过程，不直接参与求和。',
        'H_max = max(1200, 900) = 1200。',
        'x̂_heat_A = 1200 ÷ 1200 = 1.0000；x̂_heat_B = 900 ÷ 1200 = 0.7500。',
      ],
      result: 'A 的热度归一值 1.0000 高于 B 的 0.7500；若仅比较原始热度，则 H_A = 1200 > H_B = 900。',
    },
  },
  scoreMatchFirst: {
    id: 'scoreMatchFirst', section: 'SECTION 10', title: '匹配优先得分',
    latex: 'S_{\\text{matchFirst}} = \\hat{x}_{\\text{match}}',
    symbols: [{ symbol: 'S_matchFirst', meaning: '匹配优先策略下的排序得分' }],
    conditions: ['预设策略不展示也不校验因子勾选。'],
  },
  scoreConsumeFirst: {
    id: 'scoreConsumeFirst', section: 'SECTION 10', title: '消耗优先得分',
    latex: 'S_{\\text{consumeFirst}} = R',
    symbols: [
      { symbol: 'S_consumeFirst', meaning: '消耗优先策略下的排序得分' },
      { symbol: 'R', meaning: '流量包剩余曝光次数，按绝对值比较' },
    ],
    conditions: ['按剩余曝光绝对次数比较，不使用剩余比例。'],
    example: {
      input: '候选 A 剩余 R = 800 次、候选 B 剩余 R = 800 次，主排序同分；同分决胜 = 质量分高者优先；A 的 q = 4.2，B 的 q = 4.6。',
      steps: [
        'S_A = 800，S_B = 800，主排序同分。',
        '进入决胜：B 的 4.6 > A 的 4.2，B 先。',
        '若决胜仍同分，进入随机探索，避免固定输入顺序造成曝光偏差。',
      ],
      result: 'B 排在 A 之前。',
    },
    planned: [
      '「剩余少优先」方向下，同分决胜按剩余次数少者优先反转。',
      '决胜仍同分时按商家 ID 确定性兜底。',
    ],
  },
  scoreCustom: {
    id: 'scoreCustom', section: 'SECTION 10', title: '自定义因子得分',
    latex: 'S_{\\text{custom}} = \\frac{1}{k}\\sum_{j=1}^{k}\\hat{x}_{f_j}',
    symbols: [
      { symbol: 'k', meaning: '勾选的因子个数' },
      { symbol: 'f_j', meaning: '第 j 个勾选因子（匹配分／剩余比例／质量分／距离／匹配标签热度）' },
      { symbol: 'S_custom', meaning: '自定义策略下的排序得分，为所选因子归一值的等权平均' },
    ],
    conditions: ['未勾选任何因子或含非法因子时不生成得分。'],
    example: {
      input: '勾选 匹配分／质量分／距离；甲：sim = 0.8405、q = 4.5、d = 1.2 公里、d_max = 5 公里。乙：sim = 0.80、q = 4.8、d = 0.9 公里。',
      steps: [
        '甲：x̂_match = 0.8405；x̂_quality = 4.5 ÷ 5 = 0.9000；x̂_distance = 1 − min(1, 1.2 ÷ 5) = 0.7600。',
        'k = 3，S_甲 = (0.8405 + 0.9000 + 0.7600) ÷ 3 = 2.5005 ÷ 3 ≈ 0.8335。',
        '乙：x̂_match = 0.8000；x̂_quality = 0.9600；x̂_distance = 0.8200；S_乙 = 2.5800 ÷ 3 ≈ 0.8600。',
      ],
      result: '0.8600 > 0.8335，乙排在甲之前。',
    },
  },
  coldScore: {
    id: 'coldScore', section: 'SECTION 11', title: '冷启动综合分',
    latex: 'S_{\\text{cold}} = \\frac{1}{m}\\sum_{j=1}^{m}\\hat{c}_j',
    symbols: [
      { symbol: 'm', meaning: '参与综合分平均的已勾选维度个数（仅距离、剩余流量包；质量分不计入）' },
      { symbol: 'ĉ_j', meaning: '第 j 个勾选维度的归一值' },
      { symbol: 'S_cold', meaning: '冷启动综合分，为所选维度归一值的等权平均' },
    ],
    conditions: [
      '用户 |B| = 0 时走冷启动路径。',
      '质量分只做软优选（达线者先），不作硬准入，也不参与综合分平均。',
      '维度是集合语义、无优先级；只勾选一个维度时综合分退化为该维度的归一值。',
      'm 只计参与平均的维度；仅勾选质量维度时 m = 0，不产生综合分，分层后层内保持候选顺序。',
    ],
    example: {
      input: '勾选 距离 + 剩余流量包（m = 2），剩余多优先，d_max = 5 公里，本轮合格候选 R_max = 900（甲、乙中的最大剩余次数）。甲：d = 1.0 公里、R = 600；乙：d = 3.0 公里、R = 900。',
      steps: [
        '甲：ĉ_distance = 1 − min(1, 1.0 ÷ 5) = 0.8000；ĉ_traffic = 600 ÷ 900 ≈ 0.6667；S = (0.8000 + 0.6667) ÷ 2 ≈ 0.7333。',
        '乙：ĉ_distance = 1 − min(1, 3.0 ÷ 5) = 0.4000；ĉ_traffic = 900 ÷ 900 = 1.0000；S = (0.4000 + 1.0000) ÷ 2 = 0.7000。',
        '0.7333 > 0.7000，甲先；若同时勾选质量维度且甲 q = 4.6 ≥ 3.5、乙 q = 3.0 < 3.5，分组优先于综合分，甲仍然先。',
      ],
      result: '甲排在乙之前。',
    },
  },
  coldDistance: {
    id: 'coldDistance', section: 'SECTION 11', title: '冷启动距离归一',
    latex: '\\hat{c}_{\\text{distance}} = 1 - \\min\\left(1,\\ \\frac{d}{d_{\\max}}\\right)',
    symbols: [
      { symbol: 'd', meaning: '用户与商家直线距离（公里）' },
      { symbol: 'd_max', meaning: '本轮合格候选商家中，用户到商家直线距离的实际最大值；不是人工配置的配送范围上限' },
    ],
    conditions: [
      '越近分越高；不硬排除远商家。',
      '配送范围已在上游作为召回边界完成过滤；d_max 只用于候选池内的距离归一化。',
      '零分母：d_max = 0 时 ĉ_distance 记 0，不做除法、不作硬过滤。',
    ],
  },
  coldTraffic: {
    id: 'coldTraffic', section: 'SECTION 11', title: '冷启动剩余流量包归一',
    latex: '\\hat{c}_{\\text{traffic}} = \\begin{cases} \\dfrac{R}{R_{\\max}}, & \\text{剩余多优先} \\\\[4pt] 1 - \\dfrac{R}{R_{\\max}}, & \\text{剩余少优先} \\end{cases}',
    symbols: [
      { symbol: 'R', meaning: '商家流量包剩余曝光次数' },
      { symbol: 'R_max', meaning: '本轮合格候选中剩余次数的最大值（排除不合格商家）' },
    ],
    conditions: [
      'R_max 不是流量包总量 T；方向由「流量包排序方向」决定。',
      '零分母：R_max = 0 时 ĉ_traffic 记 0，不做除法、不作硬过滤。',
    ],
  },
  quasiJaccard: {
    id: 'quasiJaccard', section: 'SECTION 10', title: '准空标签重合度（不计分）',
    latex: 'J_{\\text{quasi}} = \\frac{|T_m \\cap T_u|}{|T_m \\cup T_u|}',
    symbols: [
      { symbol: 'T_m', meaning: '准空商家的全部有效正分标签名集合（达标集为空，故取全部正分标签名）' },
      { symbol: 'T_u', meaning: '用户达标偏好标签名集合' },
      { symbol: 'J_quasi', meaning: '标签名重合度（0~1），忽略有效分幅度；仅用于探索预留内排序' },
    ],
    conditions: [
      '触发：商家有标签但全部低于商家门槛 θ_m（达标集为空）；与 0 标签冷启动区分。',
      '不计有效分：只比标签名是否重合，承认弱相关但非零；不进主匹配榜，仅在探索预留内排序。',
    ],
    example: {
      input: '用户达标标签 {汉堡, 薯条}；准空商家标签 {汉堡, 薯条, 可乐}（均 < θ_m）。',
      steps: [
        '交集 = {汉堡, 薯条} = 2；并集 = {汉堡, 薯条, 可乐} = 3。',
        'J = 2 ÷ 3 ≈ 0.667。',
      ],
      result: '准空商家获得 0.667 的弱相关分，在探索预留内参与排序。',
    },
  },
  cf: {
    id: 'cf', section: 'SECTION 12', title: '用户协同得分',
    latex: '\\text{CF}(u, m) = \\frac{\\sum_{v \\in N(u)} \\text{sim}(u, v)\\cdot \\mathbb{I}\\left(v \\text{ 成交 } m\\right)}{\\sum_{v \\in N(u)} \\text{sim}(u, v)}',
    symbols: [
      { symbol: 'N(u)', meaning: '与当前用户相似度达标的前 20 名邻居（按消费者 ID 去重、排除本人）' },
      { symbol: 'sim(u, v)', meaning: '用户 u 与邻居 v 的标签相似度（同门槛、同算法）' },
      { symbol: '𝕀(v 成交 m)', meaning: '邻居 v 是否有效成交过商家 m（0 或 1，已过滤取消／全额退款）' },
      { symbol: 'CF(u, m)', meaning: '商家 m 的协同得分，0–1；分母为 0 时记 0' },
    ],
    conditions: [
      '相似度为 0 或未达门槛的邻居不参与；同一邻居对同一商家只计一次支持。',
      '来源之间不把 CF 与商家相似度混成同一个排行榜。',
    ],
    example: {
      input: '邻居门槛 60%，相似度算法为余弦；v1 = 0.80、v2 = 0.65、v3 = 0.40。v1 成交过 M1、M2；v2 成交过 M1；v3 成交过 M3。',
      steps: [
        'v3 的 0.40 < 0.60 被排除，N(u) = {v1, v2}。',
        '分母 Σ sim = 0.80 + 0.65 = 1.45。',
        'M1 分子 = 0.80 + 0.65 = 1.45，CF(u, M1) = 1.45 ÷ 1.45 = 1.0000。',
        'M2 分子 = 0.80，CF(u, M2) = 0.80 ÷ 1.45 ≈ 0.5517；M3 无有效邻居支持，CF = 0，不进入协同候选池。',
      ],
      result: 'CF(u, M1) = 1.0000；CF(u, M2) ≈ 0.5517；M3 不入池。',
    },
  },
  quota: {
    id: 'quota', section: 'SECTION 12', title: '协同预留配额',
    latex: 'Q = \\left\\lfloor \\frac{L \\times r}{100} \\right\\rfloor',
    symbols: [
      { symbol: 'L', meaning: '本广告本轮可用坑位数（本章局部定义，与 SECTION 13 的回插数量 L 不是同一量）' },
      { symbol: 'r', meaning: '协同预留比例（%）' },
      { symbol: 'Q', meaning: '按比例预留时协同先占的坑位数，向下取整' },
    ],
    conditions: [
      '探索与坑位填充已移出投流广告（迁「通用能力›推荐能力」独立探索能力，瀑布流引用）；本配额公式由探索能力复用，投流不再配置探索占比。',
      '「按比例预留」模式下协同先占 Q 个坑位，直接匹配填其余；任一路不足时名额回补另一路，回补以另一路仍有合格候选为前提。',
      '「不足时补充」模式下 Q = 0，仅当直接匹配候选数 < L 时才计算协同。',
      '三类探索来源共享上限 E = ⌊L × C ÷ 100⌋，C 默认 30%、硬上限 50%；协同／准空／商家冷启动合计不超过 E，匹配主路至少保留 L − E。',
      '固定坑位请求先取 min(X,L)，再与比例请求一起按「用户协同 > 准空弱相关 > 商家冷启动」分配；候选不足先让后续探索来源，仍有余量回补匹配。',
      '比例向下取整，不是不足 1 个也留 1 个：10% 时坑位 ≥10 才预留 1 个，3 坑×10%=0.3→0 不预留；「固定坑位」模式先请求 min(X,L)，再受共享上限与优先级裁剪，不保证给满。',
      '两路合计仍不足 L 时保留真实缺口，交外层补齐与瀑布流兜底，不复制商家凑满。',
    ],
    example: {
      input: 'L = 5，r = 30%，协同池有 2 个合格候选，直接匹配池有 4 个合格候选。',
      steps: [
        'Q = ⌊5 × 30 ÷ 100⌋ = ⌊1.5⌋ = 1。',
        '协同先取 1 个，直接匹配取 L − 1 = 4 个。',
        '合计 1 + 4 = 5 = L，坑位填满，无回补。',
        '若某一路不足则回补另一路（以另一路仍有合格候选为前提）；两路合计仍不足 L 时保留缺口。',
      ],
      result: '协同 1 家 + 直接匹配 4 家，填满 5 个坑位。',
    },
  },
  /** 配置入口已上移瀑布流侧，投流新增/编辑页不挂载；本条公式不在投流全景展示，仅供对照。 */
  clickLimit: {
    id: 'clickLimit', section: 'SECTION 13', title: '点击后回插数量',
    latex: 'L = \\min\\left(2,\\ N_{\\text{req}},\\ N_{\\text{slot}}\\right)',
    symbols: [
      { symbol: 'N_req', meaning: '配置的每次推荐商家数量（1 或 2）' },
      { symbol: 'N_slot', meaning: '可用坑位数' },
      { symbol: 'L', meaning: '本场景实际回插数量（本章局部定义，与 SECTION 12 的坑位数 L 不是同一量）；L = 0 表示不回插' },
    ],
    conditions: [
      '锚点商家本身不重复推荐；跨坑位按商家 ID 去重。',
      '回插数量不足时不复制商家补满。',
    ],
    example: {
      input: 'N_req = 2、N_slot = 2；已勾选 商家相似 + 用户协同；门槛 60%。商家相似池 X（0.72）、Y（0.55）；协同池 Z（CF = 0.40）。',
      steps: [
        'L = min(2, 2, 2) = 2。',
        'Y 的 0.55 < 0.60 被门槛过滤，第 1 位 = X。',
        'Z 的 CF = 0.40 > 0，第 2 位 = Z。',
      ],
      result: '回插 X 与 Z，填满 2 个坑位。',
    },
    planned: ['同类目来源按所选层级（一级/二级）判定；当前实现按锚点类目精确匹配。'],
  },
}

/** 统一显示精度：覆盖率与百分比保留 2 位小数，相似度保留 4 位小数。 */
export const DOC_PRECISION = { ratio: 4, percent: 2 } as const
