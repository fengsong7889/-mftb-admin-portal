/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 广告产品架构图 · 数据真源。
 * 组织方式：顶部精简主线 + 前置图例 + 锚点导航，正文六个全宽纵向分区。
 * 分区之间用「连线语义」（实线在线 / 虚线异步 / 点线配置）表达关系，
 * 支撑系统用稳定 ID + 关联锚点表达多对多依赖，避免全连接线网。
 * 说明：本图混合既有能力、用户新增与未来规划三类内容，仅表达目标逻辑关系，
 * 不代表接口已接通；建设状态仅在有依据时标注。
 */

/** 富文本片段：plain 普通文本、bold 加粗、code 代码引用。 */
export interface RichSegment {
  kind: 'text' | 'bold' | 'code'
  value: string
}

/** 建设状态角标：仅在有依据时标注，禁止空角标（渲染时必带文字）。 */
export type StatusKind = 'verified' | 'mixed' | 'designed' | 'plan'

/** 角标文字（统一在此登记，保证任何角标都非空）。 */
export const STATUS_TEXT: Record<StatusKind, string> = {
  verified: '已确认',
  mixed: '部分接入',
  designed: '规划 / 待核实',
  plan: '规划',
}

/** 业务线覆盖标签类别。 */
export type BizTag = 'home' | 'store'

/** 产品属性分类：商业产品 / 扶持权益·商家身份 / 推荐策略。 */
export type ProductAttr = 'sale' | 'exclusive' | 'strategy'

/** 通用卡片。 */
export interface ArchCard {
  title: string
  status?: StatusKind
  chips?: string[]
  planChips?: string[]
  lines?: string[]
  text?: string
  mini?: string
  /** 产品卡：属性分类 + 业务线覆盖。 */
  attr?: ProductAttr
  bizTags?: BizTag[]
}

/** 分区标题头。 */
export interface SectionHead {
  index: string
  name: string
  english: string
  heading: string
  headingNote: string
  id: string
}

/* ============================ 顶部：标题 / 主线 / 图例 / 导航 ============================ */

export const ARCH_HEADER = {
  eyebrow: 'MFTB / ADVERTISING PRODUCT ARCHITECTURE',
  title: '广告产品架构图',
  subtitle: '触点与场景 → 经营与配置 → 在线投放 → 履约与反馈 → 业务支撑系统 → 治理与演进',
  // 连线语义已由下方「阅读说明」图例逐条给出，这里只留版面方向提示，避免过长被挤成独立一行。
  hint: '横向为业务链路，纵向为产品分层',
}

/** 顶部精简主线（六步，去掉了与分区重复的五步展示路径）。 */
export const ARCH_MAINLINE = [
  { title: '01 · 定产品与场景', sub: '广告类型 / 终端 / 坑位' },
  { title: '02 · 配置与购买', sub: '算法 / 瀑布流 / 定价 / 下单' },
  { title: '03 · 在线投放决策', sub: '准入 / 召回 / 排序 / 编排' },
  { title: '04 · 用户呈现', sub: 'APP / 频道 / 广告坑位' },
  { title: '05 · 事件回流', sub: '曝光 / 点击 / 转化' },
  { title: '06 · 履约与度量', sub: '计量 / 扣量 / 报表 / 反馈' },
]

/** 图例：连线语义 + 建设状态两维分开，前置到顶部。 */
export const ARCH_LEGEND = {
  title: '阅读说明',
  lineLegend: [
    { cls: 'lg-solid', text: '实线 · 在线请求 / 结果' },
    { cls: 'lg-dashed', text: '虚线 · 异步事件' },
    { cls: 'lg-dotted', text: '点线 · 配置依赖' },
  ],
  statusLegend: ['verified', 'mixed', 'designed', 'plan'] as StatusKind[],
  note: '来源维度（既有 / 本次补充）与建设状态维度分开：仅在已有依据时标状态，不臆断「已上线」或「由谁新增」。代码核查不等于生产环境状态；跨系统链路按证据注明，不将推演当作已上线。',
}

/** 锚点导航（与各分区 id 对应）。 */
export const ARCH_NAV = [
  { id: 'sec-scene', label: '触点·场景·产品' },
  { id: 'sec-commerce', label: '经营与配置' },
  { id: 'sec-engine', label: '在线投放' },
  { id: 'sec-fulfill', label: '履约与反馈' },
  { id: 'sec-support', label: '业务支撑系统' },
  { id: 'sec-govern', label: '治理与演进' },
]

/* ============================ 分区一：触点、场景与产品矩阵 ============================ */

export interface SceneSection {
  kind: 'scene'
  head: SectionHead
  touchKicker: string
  touchpoints: ArchCard[]
  sceneKicker: string
  sceneNote: string
  /** 终端 × 场景 × 位置，避免把 APP / 信息流 / 搜索当同维度并列。 */
  terminals: { terminal: string; scenes: { name: string; positions: string[]; status?: StatusKind }[] }[]
  productKicker: string
  attrLegend: { attr: ProductAttr; label: string }[]
  bizLegend: { cls: string; label: string }[]
  products: ArchCard[]
  groupKicker: string
  groups: ArchCard[]
  routeLine: RichSegment[]
  toolsNote: RichSegment[]
}

export const SECTION_SCENE: SceneSection = {
  kind: 'scene',
  head: {
    index: '01', name: '触点·场景·产品', english: 'TOUCHPOINTS & PRODUCTS', id: 'sec-scene',
    heading: '连接商家、运营与消费者，按「终端 × 场景 × 位置」组织展示', headingNote: '场景是展示位置；商品 / 推荐类型是供给，两者不是同一维度',
  },
  touchKicker: '用户触点 · 按角色组织入口',
  touchpoints: [
    { title: '消费者触点', chips: ['闪蜂 APP', 'MFOOD APP', '微信小程序 · 待核'], mini: '展示位置：大首页、外卖、超市百货、团购到店；实际端位映射需核实。' },
    { title: '商家触点', chips: ['商家 PC 端', '商户通 APP', '店铺随心推'], mini: '独立端范围由业务确认；真实接口与产品覆盖仍需核对。' },
    { title: '平台触点', chips: ['广告推荐系统', '运营配置', '平台销售'], mini: '内部人员配置商品与策略、销售广告并查看订单。' },
  ],
  sceneKicker: '广告场景 · 终端 × 场景 × 位置',
  sceneNote: '同一终端可承载多类场景；信息流与搜索、品牌广告位的展示链路不同，不能全部套用瀑布流坑位规则。标注「规划」者为后续场景。',
  terminals: [
    {
      terminal: '消费者端',
      scenes: [
        { name: '首页信息流', positions: ['大首页坑位'] },
        { name: '频道信息流', positions: ['外卖', '超市百货', '团购到店'] },
        { name: '搜索结果', positions: ['置顶广告', '底纹词', '热搜词'], status: 'plan' },
        { name: '品牌广告位', positions: ['开屏广告', '弹窗广告', 'Banner 广告'], status: 'plan' },
      ],
    },
    {
      terminal: '商家端',
      scenes: [
        { name: '商户通 APP', positions: ['选门店', '选方案', '购买预览'] },
        { name: '商家 PC / 店铺随心推', positions: ['广告类型选择', '购买参数'] },
      ],
    },
    {
      terminal: '平台端',
      scenes: [
        { name: '广告推荐系统', positions: ['运营配置', '平台销售', '订单查看'] },
      ],
    },
  ],
  productKicker: '广告产品矩阵 · 覆盖算法库全部广告类型（含规划中的搜索 / 品牌广告）',
  attrLegend: [
    { attr: 'sale', label: '商业产品（可售付费）' },
    { attr: 'exclusive', label: '扶持权益 / 商家身份' },
    { attr: 'strategy', label: '推荐策略（非售付费）' },
  ],
  bizLegend: [
    { cls: 'dot-home', label: '美食到家' },
    { cls: 'dot-store', label: '团购到店' },
  ],
  /* 产品矩阵覆盖算法库全部广告类型；业务线标记以算法库外卖 / 团购两个 Tab 的收录为准。
   * 属性分类沿用原「商品分组」口径，不新增销售属性判断；全域相似策略作为策略类保留。
   * 搜索类（置顶 / 底纹词 / 热搜词）与品牌类（开屏 / 弹窗 / Banner）为规划中的展示型广告，
   * 逐个成卡（对应上方「搜索结果 / 品牌广告位」场景）；尚无算法库收录与业务线覆盖依据，
   * 故只标 plan、不赋 attr / bizTags。 */
  products: [
    { title: '无敌星星', text: '日期 / 商圈 / 餐段格子；曝光策略固定随机计算', attr: 'sale', bizTags: ['home', 'store'] },
    { title: '盘活复苏', text: '外卖入口；配送范围四固定参数', attr: 'sale', bizTags: ['home'] },
    { title: '金字招牌', text: '标签 / 价格配置；招牌定价', attr: 'sale', bizTags: ['home'] },
    { title: '投流广告', text: '预付曝光流量包；按曝光量购买', attr: 'sale', bizTags: ['home', 'store'] },
    { title: '时段推荐', text: '按早 / 午 / 下午茶 / 晚 / 宵夜分餐段定价', attr: 'sale', bizTags: ['home'] },
    { title: '人气商家', text: '皮肤套件；仅定时器曝光', attr: 'sale', bizTags: ['home'] },
    { title: '新店广告', text: '新店冷启动；波浪计算 + 轮询曝光', attr: 'exclusive', bizTags: ['home'] },
    { title: '品牌商家（KA）', text: '店铺等级保障流量 + 轮询曝光', attr: 'exclusive', bizTags: ['home'] },
    { title: '联盟商家', text: '订单类型计算 + 店铺等级保障单量 + 轮询曝光', attr: 'exclusive', bizTags: ['home'] },
    { title: '全域相似策略', text: '相似推荐策略；跨场景候选补充', attr: 'strategy', bizTags: ['home', 'store'] },
    { title: '自然流量', text: '策略推荐 / 非销售商品', attr: 'strategy', bizTags: ['home', 'store'] },
    { title: '猜你喜欢', text: '基于用户收藏与下单历史推荐', attr: 'strategy', bizTags: ['home'] },
    { title: '置顶广告', status: 'plan', text: '搜索结果顶部展示位' },
    { title: '底纹词', status: 'plan', text: '搜索框默认推荐词' },
    { title: '热搜词', status: 'plan', text: '热门搜索词展示位' },
    { title: '开屏广告', status: 'plan', text: 'APP 启动全屏展示位' },
    { title: '弹窗广告', status: 'plan', text: 'APP 内弹层展示位' },
    { title: 'Banner 广告', status: 'plan', text: '页面横幅广告位' },
  ],
  groupKicker: '广告商品分组 · 运营与销售边界',
  groups: [
    { title: '销售广告', text: '无敌星星、盘活复苏、金字招牌、投流广告、时段推荐、人气商家。' },
    { title: '专属广告', text: '新店广告、品牌商家（KA）、联盟商家。销售卡当前未开放。' },
    { title: '策略广告', text: '全域相似策略、自然流量。这里的“广告”是策略模块分类，不等同于已售付费广告。' },
    { title: '历史偏好广告', text: '猜你喜欢：基于用户收藏与下单历史，向用户推荐其历史偏好商家的广告。' },
  ],
  routeLine: [
    { kind: 'text', value: '业务线标记：' },
    { kind: 'bold', value: '到家' },
    { kind: 'text', value: '（青绿）与' },
    { kind: 'bold', value: '到店' },
    { kind: 'text', value: '（橙棕）区分覆盖范围；无敌星星、投流广告、自然流量同时覆盖两条业务线。其余类型按当前销售入口与业务说明标注。' },
  ],
  toolsNote: [
    { kind: 'bold', value: '商家推广工具：' },
    { kind: 'text', value: '数据看板 · 算法库 · 瀑布流策略 · 销售定价 · 赠送管理（推广赠送、消费明细）· 广告销售 · 词库管理 · 实验沙盘（商家权重分、瀑布流推演、算法推演、商家推广诊断）。沙盘采用演示数据。' },
  ],
}

/* ============================ 分区二：经营与配置（控制面） ============================ */

export interface CommerceSection {
  kind: 'commerce'
  head: SectionHead
  entryKicker: string
  entries: ArchCard[]
  assetKicker: string
  assets: ArchCard[]
  configKicker: string
  configNote: string
  configs: ArchCard[]
  rowNote: RichSegment[]
}

export const SECTION_COMMERCE: CommerceSection = {
  kind: 'commerce',
  head: {
    index: '02', name: '经营与配置', english: 'COMMERCE & CONFIG', id: 'sec-commerce',
    heading: '商家自助与平台代客：从权益、价格、订单到策略配置', headingNote: '控制面 · 请求前完成，不等同于每次在线请求都执行的步骤',
  },
  entryKicker: '购买入口 · 商家自助与平台代客',
  entries: [
    { title: '商户通 APP', text: '选门店 → 选广告方案 → 购买。商家端预览中的无敌星星已接真实下单接口。' },
    { title: '商家 PC / 店铺随心推', text: '商家选择广告类型与购买参数；独立 PC 与内部入口的部署和接入关系待核实。' },
    { title: '广告销售后台', text: '运营或销售人员为商家选购，按外卖 / 团购分类查看广告商品与订单。' },
  ],
  assetKicker: '商家经营与购买 · 从权益、价格到订单履约',
  assets: [
    { title: '账户与推广金', lines: ['集团 / 门店主体', '推广金账户与余额', '赠送权益'] },
    { title: '商品与定价', lines: ['广告类型 / 业务频道', '价格配置 / 计价单位', '赠送与折扣规则'] },
    { title: '库存与资格', lines: ['星星 / 复苏格子配额', '投流按曝光量购买', '产品规则各自校验'] },
    { title: '下单与支付', lines: ['订单及明细', '推广金扣款 / 冻结', '状态与资金流水'] },
    { title: '订单售后', lines: ['订单查询 / 取消', '退款和权益回补', '履约状态跟踪'] },
  ],
  configKicker: '策略配置 · 投放规则的来源（点线依赖注入在线投放）',
  configNote: '算法、坑位、兜底、词库与赠送权益在此配置，作为在线投放的规则依赖；配置态不等于线上已完成召回与填充。',
  configs: [
    { title: '算法与参数', lines: ['准入 / 召回 / 匹配', '排序因子与同分', '相似推荐版本'] },
    { title: '瀑布流策略', lines: ['频道 / 坑位顺序', '跨算法位置', '自然流兜底'] },
    { title: '词库与推广', lines: ['搜索 / 推广词库', '推广赠送', '消费明细'] },
  ],
  rowNote: [
    { kind: 'text', value: '实现边界：投流已有后端下单代码，但当前投流购买页面提交仍为本地模拟；不得将页面成功提示等同于真实扣款。' },
  ],
}

/* ============================ 分区三：在线投放（引擎） ============================ */

export interface EngineInput {
  title: string
  text: string
  status?: StatusKind
}

export interface EngineStage {
  num: string
  title: string
  blocks: { b: string; p: string }[]
  em: string
}

export interface EngineSection {
  kind: 'engine'
  head: SectionHead
  topStrong: string
  topSmall: string
  inputs: EngineInput[]
  /** 候选分池：付费 / 专属权益 / 自然，避免把通用引擎限定为「已购投流商家池」。 */
  poolKicker: string
  pools: { title: string; text: string }[]
  stages: EngineStage[]
  outputBold: string
  outputText: string
  rowNote: string
}

export const SECTION_ENGINE: EngineSection = {
  kind: 'engine',
  head: {
    index: '03', name: '在线投放', english: 'DELIVERY ENGINE', id: 'sec-engine',
    heading: '请求到结果：多路召回、排序与跨池编排', headingNote: '展示核心复杂度 · 以下执行链为逻辑架构，并非宣称线上闭环已接通',
  },
  topStrong: '输入上下文与策略依赖',
  topSmall: '商业资格与算法规则分离 · 瀑布流坑位决定跨算法位置',
  inputs: [
    { title: '请求与场景', text: 'APP / 频道 / 位置 / 地点 / 时段；商圈与配送范围由极马支撑（接口待核）' },
    { title: '交易与权益', text: '订单状态 / 投放范围 / 剩余曝光' },
    { title: '配置与策略', text: '算法参数 / 坑位顺序 / 兜底规则' },
    { title: '商家与用户数据', text: '门店状态 / 标签画像', status: 'designed' },
  ],
  poolKicker: '多路候选池 · 分池召回后统一编排',
  pools: [
    { title: '付费候选', text: '已购投流 / 售卖类广告商家；按区域、时段、状态与剩余曝光收窄。' },
    { title: '专属权益候选', text: '新店、KA、联盟等身份或扶持权益带来的候选，走各自规则。' },
    { title: '自然候选', text: '策略推荐 / 自然流量；未售坑位兜底，不等同付费曝光。' },
  ],
  stages: [
    {
      num: '01', title: '请求与准入',
      blocks: [
        { b: '解析请求上下文', p: '识别品牌、频道、策略 ID、地域与餐段。' },
        { b: '权益 / 状态校验', p: '订单、门店状态与可投范围约束；不同广告类型规则不同。' },
      ],
      em: '在线执行需核实',
    },
    {
      num: '02', title: '多路召回',
      blocks: [
        { b: '分池召回', p: '付费 / 专属权益 / 自然三池分别按配置收窄候选范围。' },
        { b: '冷启动补充', p: '标签匹配、相似推荐与冷启动补充；候选不足交兜底。' },
      ],
      em: '配置 + 前端试算',
    },
    {
      num: '03', title: '匹配与过滤',
      blocks: [
        { b: '兴趣与供给匹配', p: '用户 / 商家标签门槛，余弦或加权 Jaccard 等可配置口径。' },
        { b: '过滤无效候选', p: '可用性、商品售罄、距离及覆盖率等规则。' },
      ],
      em: '配置 + 匿名试算',
    },
    {
      num: '04', title: '排序与同分处理',
      blocks: [
        { b: '匹配优先 / 消耗优先', p: '支持自定义因子组合：匹配、剩余流量、质量、距离、标签热度。' },
        { b: '同分策略', p: '按配置因子或随机探索打破同分（探索额度可配）。' },
      ],
      em: '不是已验证的在线排序',
    },
    {
      num: '05', title: '跨池编排',
      blocks: [
        { b: '瀑布流坑位策略', p: '跨广告类型位置由坑位序号决定；算法在各自候选池中排序。' },
        { b: '频控 / 去重 / 自然补位', p: '商家 / 关键词频控、跨类型去重与未售坑位兜底，执行能力仍需核实。' },
      ],
      em: '策略及坑位可配置',
    },
    {
      num: '06', title: '返回结果',
      blocks: [
        { b: '输出展示结果', p: '广告 / 商家、坑位、策略或版本标识；具体返回契约待确认。' },
        { b: '返回 ≠ 曝光', p: '曝光 / 点击 / 扣量属异步事件链，转入「履约与反馈」分区，不在此同步完成。' },
      ],
      em: '事件回流见分区四',
    },
  ],
  outputBold: '关键区分：',
  outputText: '算法库定义“候选如何匹配与排序”；瀑布流策略定义“各算法在哪个坑位出现”；订单与财务定义“商家是否有可投权益”。三者协同，但不能互相替代。',
  rowNote: '相似推荐参数支持版本发布与场景绑定；已有配置和试算不意味着真实消费者在线推荐或跨类型去重已经落地。粗排 / 精排、pCTR / pCVR 属规模化演进（见分区六），当前以可配置规则排序为主。',
}

/* ============================ 分区四：履约与数据反馈 ============================ */

export interface FulfillSection {
  kind: 'fulfill'
  head: SectionHead
  orderKicker: string
  orders: ArchCard[]
  asyncKicker: string
  asyncNote: string
  asyncChain: { title: string; text: string }[]
  ledgerKicker: string
  ledgers: ArchCard[]
  metricKicker: string
  metrics: ArchCard[]
  feedbackKicker: string
  feedbacks: ArchCard[]
  rowNote: RichSegment[]
}

export const SECTION_FULFILL: FulfillSection = {
  kind: 'fulfill',
  head: {
    index: '04', name: '履约与反馈', english: 'FULFILLMENT & FEEDBACK', id: 'sec-fulfill',
    heading: '权益生命周期、异步事件闭环与资金边界', headingNote: '同步返回与异步反馈分开 · 退款计算依赖可信消耗数据',
  },
  orderKicker: '订单与履约 · 权益生命周期',
  orders: [
    { title: '订单创建', text: '记录广告类型、主体、金额及购买权益。' },
    { title: '支付与记账', text: '推广金扣款 / 冻结、赠送抵扣；后端销售服务存在事务代码。' },
    { title: '待投 / 投放', text: '订单与策略关联及实时资格检查：具体链路待核实。' },
    { title: '曝光消耗', text: '订单含已消耗曝光字段；实际曝光回写服务未核实。' },
    { title: '取消 / 退款', text: '按规则回补；格子类广告释放相应配额。' },
  ],
  asyncKicker: '异步事件链 · 返回结果之后（虚线）',
  asyncNote: '在线返回只是候选结果；真实曝光以端侧有效事件为准，经校验去重后分两路：可信履约计量、效果分析度量。',
  asyncChain: [
    { title: '端侧展示 / 行为', text: '闪蜂 / MFOOD / 小程序 / mPay 实际展示与点击、转化行为。' },
    { title: '事件校验与去重', text: '曝光去重、无效流量过滤、原子性判定（口径待核）。' },
    { title: '可信履约计量', text: '扣量、耗尽保护、剩余权益更新，供售后与对账使用。' },
    { title: '效果分析度量', text: '神策等采集分析，产出曝光 / 点击 / CTR / 转化报表（非财务账真源）。' },
  ],
  ledgerKicker: '资金与权益分账 · 购买扣款 ≠ 履约扣权益 ≠ 退款回补',
  ledgers: [
    { title: '购买扣款 / 冻结', text: '按产品规则扣减或冻结推广金，形成可投权益。' },
    { title: '履约扣权益', text: '按可信计量消耗曝光量 / 时段 / 格子配额，不重复扣费。' },
    { title: '退款回补', text: '依已履约记录计算退款、回补权益或释放库存。' },
  ],
  metricKicker: '数据与度量 · 经营数据与效果闭环',
  metrics: [
    { title: '数据资产', text: '算法 / 坑位 / 定价配置；订单与权益；门店与集团主数据。用户画像体系待建设。' },
    { title: '效果指标', status: 'designed', text: '曝光、点击、CTR、消耗、转化；需定义事件、去重口径和对账方式。' },
    { title: '报表与实验', status: 'mixed', text: '数据看板、推广报表、实验沙盘；推广效果报表及沙盘包含模拟数据。' },
  ],
  feedbackKicker: '反馈更新 · 实时状态与较慢学习分开',
  feedbacks: [
    { title: '实时反馈', text: '频控计数、剩余曝光 / 配额、投放开关等状态回写，影响下一次在线决策。' },
    { title: '较慢学习反馈', text: '画像、特征、模型与策略评估更新，异步回流，不在每次请求内同步训练。' },
  ],
  rowNote: [
    { kind: 'text', value: '曝光流量包与格子 / 时段类产品计量方式不同，分别描述；不得把「返回结果」当作「有效曝光」，也不得以分析平台统计替代财务计量真源。' },
  ],
}

/* ============================ 分区五：业务支撑系统全览 ============================ */

export interface DepCard {
  id: string
  title: string
  text: string
  flow: string
  /** 关联的分区锚点 id，用于跳转与打印时保留关联文字。 */
  links: { id: string; label: string }[]
  tbd?: boolean
}

export interface SupportSection {
  kind: 'support'
  head: SectionHead
  dataKicker: string
  dataDeps: DepCard[]
  systemKicker: string
  systemNote: string
  systems: DepCard[]
  note: RichSegment[]
}

export const SECTION_SUPPORT: SupportSection = {
  kind: 'support',
  head: {
    index: '05', name: '业务支撑系统', english: 'SUPPORTING SYSTEMS', id: 'sec-support',
    heading: '数据流转与上下游：九类业务系统全部具名保留', headingNote: '目标逻辑关系 · 不代表接口已接通；多对多依赖用 ID + 关联锚点表达',
  },
  dataKicker: '数据资产 · 被沉淀、传递和度量的资产',
  dataDeps: [
    { id: 'D01', title: '配置数据', text: '算法、定价、瀑布流策略、坑位、词库与赠送权益，支撑广告商品配置和投放规则。', flow: '配置管理 → 策略 / 参数 → 投放引擎', links: [{ id: 'sec-commerce', label: '经营与配置' }, { id: 'sec-engine', label: '在线投放' }] },
    { id: 'D02', title: '曝光与消费数据', text: '曝光、点击、消耗、订单权益和财务消费明细；用于效果度量、扣量、退款与对账。', flow: '用户端事件 → 消耗 / 报表 → 结算与经营分析', links: [{ id: 'sec-fulfill', label: '履约与反馈' }] },
    { id: 'D03', title: '主数据与交易数据', text: '集团、门店、商圈、订单及广告购买明细，支撑主体识别、资格判断和候选召回。', flow: '业务数据 → 广告交易 / 投放决策', links: [{ id: 'sec-commerce', label: '经营与配置' }, { id: 'sec-support', label: 'S01 基础业务系统' }] },
  ],
  systemKicker: '业务系统 · 提供业务能力、主数据、审批、结算、端侧触点或分析服务',
  systemNote: '以下九类系统均为架构图既有关键支撑，全部保留、默认可见；每卡给出职责、输入 / 输出与关联分区。',
  systems: [
    { id: 'S01', title: '基础业务系统（门店 / 商品维护）', text: '维护集团、门店、商品等主数据及门店经营信息，是候选供给与购买主体的来源。', flow: '门店 / 商品 / 经营状态 → 商品供给 · 购买主体 · 准入 / 过滤', links: [{ id: 'sec-commerce', label: '经营与配置' }, { id: 'sec-engine', label: '在线投放' }] },
    { id: 'S02', title: '用户管理与画像 / 标签', text: '用户管理系统承载真实订单、收藏等事件；用户画像与标签服务用于兴趣匹配，事件来源与画像加工职责分开，真实链路待核实。', flow: '订单 / 收藏事件 → 用户标签 → 召回与排序', links: [{ id: 'sec-engine', label: '在线投放' }, { id: 'sec-fulfill', label: '履约与反馈' }], tbd: true },
    { id: 'S03', title: '极马系统（地图 / 商圈 / 配送）', text: '提供商圈、地图、配送范围等地理能力；具体接口和实时调用关系待核实。', flow: '极马 → 地理上下文 → 场景准入 / 距离与配送约束', links: [{ id: 'sec-engine', label: '在线投放' }], tbd: true },
    { id: 'S04', title: '审批中心', text: '支撑推广赠送审批、推广金相关审批；审批范围、流程及回写机制待核实。', flow: '赠送 / 推广金申请 → 审批中心 → 审批结果 / 权益发放', links: [{ id: 'sec-commerce', label: '经营与配置' }, { id: 'sec-fulfill', label: '履约与反馈' }], tbd: true },
    { id: 'S05', title: '财务结算', text: '负责推广金账户、扣款、退款回补及广告消费对账；对账数据源和同步频率需核实。', flow: '交易 / 履约记录 → 财务账务；记账结果 / 账户状态 → 回传交易与履约', links: [{ id: 'sec-commerce', label: '经营与配置' }, { id: 'sec-fulfill', label: '履约与反馈' }] },
    { id: 'S06', title: '消费者用户端', text: '闪蜂、MFOOD、微信小程序、mPay 等用户触点，承担广告曝光、点击及用户行为事件采集。', flow: '策略结果 → 用户端呈现；曝光 / 点击 / 转化事件 → 履约与分析', links: [{ id: 'sec-scene', label: '触点·场景·产品' }, { id: 'sec-fulfill', label: '履约与反馈' }] },
    { id: 'S07', title: '权限管控', text: '由基础业务系统提供管理能力，负责菜单、角色、部门及数据访问边界。', flow: '权限管控 → 配置 / 交易 / 数据访问', links: [{ id: 'sec-commerce', label: '经营与配置' }, { id: 'sec-govern', label: '治理与演进' }] },
    { id: 'S08', title: '商户通', text: '商家端 APP，对接广告购买、门店选择、方案选择及订单确认。', flow: '商户通 → 广告购买 API → 订单 / 扣款', links: [{ id: 'sec-commerce', label: '经营与配置' }] },
    { id: 'S09', title: '神策系统', text: '负责用户行为与广告事件的数据收集、分析及报表呈现；具体事件口径和回传链路需核实。分析结果支撑效果度量，策略优化关联为目标设计，不作为财务计量唯一真源。', flow: '用户端事件 → 神策采集 → 分析 / 报表 →（规划）策略优化', links: [{ id: 'sec-fulfill', label: '履约与反馈' }, { id: 'sec-govern', label: '治理与演进' }], tbd: true },
  ],
  note: [
    { kind: 'text', value: '区分原则：' },
    { kind: 'bold', value: '数据' },
    { kind: 'text', value: '描述被沉淀、传递和度量的资产；' },
    { kind: 'bold', value: '业务系统' },
    { kind: 'text', value: '描述提供业务能力、主数据、审批、结算、端侧触点或分析服务的系统。上下游通过 API、事件或数据同步协作，具体接入状态按“待核实”标注。' },
  ],
}

/* ============================ 分区六：横向治理与演进 ============================ */

export interface GovernSection {
  kind: 'govern'
  head: SectionHead
  foundationKicker: string
  foundations: ArchCard[]
  guardKicker: string
  guards: ArchCard[]
  evolveKicker: string
  evolveNote: string
  evolves: ArchCard[]
  futureTitle: string
  futureText: string
  rowNote?: RichSegment[]
}

export const SECTION_GOVERN: GovernSection = {
  kind: 'govern',
  head: {
    index: '06', name: '治理与演进', english: 'GOVERNANCE & ROADMAP', id: 'sec-govern',
    heading: '贯穿全链的基础支撑、投放保障与演进方向', headingNote: '「规划」为本图新增的目标能力，仅表达架构位置，不代表已实现',
  },
  foundationKicker: '基础支撑 · 底座能力',
  foundations: [
    { title: '主数据', lines: ['门店 / 集团 / 商圈', '来源与数据权限需明确'] },
    { title: '系统与接口', lines: ['React / Spring Boot', '广告配置与销售 API'] },
    { title: '安全治理', lines: ['登录与菜单动作授权', '配置版本与审计按模块核验'] },
    { title: '持久化', lines: ['仓库技术栈：MySQL 8', '效果数据存储与部署待核实'] },
  ],
  guardKicker: '投放保障与合规 · 贯穿在线与履约',
  guards: [
    { title: '冷启动与候选不足', text: '弱画像时按可配置维度探索；无候选时兜底。' },
    { title: '频次与用户体验', text: '商家 / 关键词频控、跨类型去重需联动。' },
    { title: '权益消耗一致性', text: '曝光去重、扣量与退款并发边界需验证。' },
    { title: '可观测与降级诊断', text: '记录策略版本、过滤原因、排序分与降级结果；召回超时 / 画像不可用 / 权益耗尽时安全兜底。' },
    { title: '隐私与投放合规', status: 'plan', text: '授权与偏好管理、敏感人群限制、数据最小化、地域 / 行业限制；关闭个性化后走上下文推荐。' },
    { title: '素材与内容审核', status: 'plan', text: '素材 / 落地页 / 商家资质审核，版本与生效时间、紧急下架，支撑开屏 / Banner / 搜索广告。' },
  ],
  evolveKicker: '演进方向 · 规模化与效果优化（规划）',
  evolveNote: '以下为面向未来演进的目标能力，仅在图上标注位置与关系，本轮不实现任何服务。',
  evolves: [
    { title: '在线 A/B 实验平台', status: 'plan', text: '稳定分流、实验隔离、对照组、指标护栏、灰度与回滚；实验沙盘推演不替代在线实验。' },
    { title: '投放节奏与多目标优化', status: 'plan', text: '平衡用户体验、商家效果、平台收益与履约进度，避免单纯「剩余流量越多越优先」造成集中消耗。' },
    { title: '特征与模型服务', status: 'plan', text: '为 pCTR / pCVR、粗排 / 精排提供特征生产、在线读取、模型发布、校准与漂移监控；不强制替换当前规则排序。' },
    { title: '转化归因与增量评估', status: 'plan', text: '区分广告购买订单与消费者交易；定义点击 / 曝光归因窗口，处理延迟转化、退款与自然转化，避免重复归功。' },
    { title: '搜索 / 展示专用分支', status: 'plan', text: '搜索侧增加相关性、关键词匹配与否定词；开屏 / Banner 侧增加排期、素材适配与展示频次约束。' },
  ],
  futureTitle: '远期可选 · 外部程序化交易',
  futureText: '仅当明确存在外部流量采买或售卖需求时，再评估扩展 DSP / SSP、RTB 竞价、清算与反作弊；不是预付曝光包必须具备的环节，本轮不作为必选模块。',
}

/* ============================ 底部：历史依据（折叠）与页脚 ============================ */

export interface HistoryItem {
  bold: string
  segments: RichSegment[]
}

export const ARCH_HISTORY = {
  title: '历史依据与架构边界（本次未重新核验）',
  note: '以下为此前代码核查留下的依据与待确认事项，保留以备追溯；本次仅重组架构表达，未重新核对业务实现是否一致。',
  details: [
    {
      bold: '算法与投放：',
      segments: [
        { kind: 'code', value: 'src/pages/Recommend/TrafficAlgorithmConfig/config.ts' },
        { kind: 'text', value: ' 描述准入、召回、匹配、排序、相似推荐及频控；' },
        { kind: 'code', value: 'trialCalcMath.ts' },
        { kind: 'text', value: ' 为前端演示试算。未找到真实消费者在线推荐闭环，需确认是否有仓库外服务。' },
      ],
    },
    {
      bold: '瀑布流：',
      segments: [
        { kind: 'code', value: 'AdWaterfallServiceImpl.java' },
        { kind: 'text', value: ' 提供策略、坑位及自然流兜底配置管理；配置详情不等于线上已完成召回与填充。' },
      ],
    },
    {
      bold: '交易差异：',
      segments: [
        { kind: 'code', value: 'AdSalesTrafficServiceImpl.java' },
        { kind: 'text', value: ' 有投流下单、计价与扣款代码；' },
        { kind: 'code', value: 'TrafficPackagePicker.tsx' },
        { kind: 'text', value: ' 当前提交写入本地模拟订单。无敌星星商家端预览使用真实下单接口。' },
      ],
    },
    {
      bold: '效果与画像：',
      segments: [
        { kind: 'code', value: 'AdOrderItemTraffic.java' },
        { kind: 'text', value: ' 有已消耗曝光字段；本次未找到完整曝光回写实现。标签策略有配置接口，但真实商家 / 用户画像链路未核实。' },
      ],
    },
    {
      bold: '需业务方确认：',
      segments: [
        { kind: 'text', value: '① 自然流量、相似推荐、猜你喜欢、品牌商家和联盟商家，哪些是可售付费商品，哪些是推荐类型或商家身份；② APP 广告与搜索广告具体有哪些广告位，分别由哪个系统配置和售卖，是否存在瀑布流以外的展示链路；③ 微信小程序及两款 APP 分别支持哪些广告类型和频道；④ 极马地图 / 商圈 / 配送范围、赠送与推广金审批、广告消费对账的具体接口及调用时机；⑤ 线上推荐服务、画像来源与曝光扣量链路。' },
      ],
    },
  ] as HistoryItem[],
}

export const ARCH_FOOT = '说明：参考用户提供的七层产品架构截图重绘并重组为六分区；该截图未提供可编辑源文件，本版为独立优化稿，不覆盖已有架构图。神策、极马、基础业务系统等支撑系统均按原图完整保留。'
