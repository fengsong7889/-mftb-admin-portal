/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it, vi } from 'vitest'
import { PROTOTYPE_DEFAULTS, applyBusinessConfig, channelDefaultConfig, groupBuyStyleOf, readSimilarParams, serializeSimilarParams, serializeSimilarParamsForBusinesses, simulatePreview, validatePrototype, type PreviewBinding, type PrototypeValues } from './prototype'
import { TAG_DECAY_POLICY, getTagDecayPolicy, loadTagDecayPolicy, saveTagDecayScope } from '../TagDecaySettings/store'
import { fetchTagPolicyV3, updateTagPolicyV3 } from '@/api/tagDecay'
import { policyFixture } from '../TagDecaySettings/testFixtures'
vi.mock('@/api/tagDecay', async original => ({ ...await original<typeof import('@/api/tagDecay')>(), fetchTagPolicyV3: vi.fn(), updateTagPolicyV3: vi.fn() }))

// store.ts 的校验/报错文案走 i18n 实例，而测试环境默认 lng=en，会把繁中真源翻成英文；
// 这里按「真源=繁中」固定回落 defaultValue，使断言与 zh-TW 静态包一致。
vi.mock('@/i18n', () => ({ default: { t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key } }))

const values: PrototypeValues = { ...PROTOTYPE_DEFAULTS, name: '標籤相似試算', count: 2 }
const natural: PreviewBinding = { enabled: true, trafficOnly: false, trafficSources: [] }
const paid: PreviewBinding = { ...natural, trafficOnly: true, trafficSources: ['sample-traffic-a', 'sample-traffic-b'] }

describe('通用相似推荐 P1 匿名试算', () => {
  it('自然模式选未购商家，已购商家也作为不扣量的自然结果', () => {
    const result = simulatePreview(values, natural)
    expect(result.items).toHaveLength(2)
    expect(result.items[0].id).toBe('sample-store-a')
    expect(result.items.every(item => item.billing === 'natural')).toBe(true)
  })
  it('投流开关只限制候选，允许集合与余量共同生效', () => {
    const result = simulatePreview(values, paid)
    expect(result.items.map(item => item.id).sort()).toEqual(['sample-store-b', 'sample-store-c'])
    expect(result.items.every(item => item.billing === 'paid')).toBe(true)
    expect(simulatePreview(values, { ...paid, trafficSources: ['sample-traffic-a'] }).items.map(item => item.id)).toEqual(['sample-store-b'])
    expect(simulatePreview(values, { ...paid, trafficSources: [] }).items).toEqual([])
  })
  it('仅投流模式不以非投流候选填补，阈值100时可以没有结果', () => {
    expect(simulatePreview({ ...values, threshold: 100 }, paid).items).toEqual([])
    expect(simulatePreview({ ...values, threshold: 100 }, natural).items.map(item => item.id)).toEqual(['sample-store-a'])
  })
  it.each(['empty', 'frequency'] as const)('%s 不强行插入', scenario => {
    expect(simulatePreview(values, natural, scenario).items).toEqual([])
  })
  it('数量一或候选只有一家不补重复商家', () => {
    expect(simulatePreview({ ...values, count: 1 }, natural).items).toHaveLength(1)
    expect(simulatePreview(values, natural, 'one').items).toHaveLength(1)
  })
  it('商家门槛应用于双方，零向量不产出商家相似候选', () => {
    expect(simulatePreview({ ...values, merchantMinimum: 101 }, natural).items).toEqual([])
  })
  it('完整并集模长参与余弦，不能只计算共有标签', () => {
    const result = simulatePreview(values, paid)
    expect(result.items.find(item => item.id === 'sample-store-b')?.similarity).toBeCloseTo(0.74535599)
    expect(simulatePreview({ ...values, metric: 'weightedJaccard' }, paid).items.find(item => item.id === 'sample-store-b')?.similarity).toBeCloseTo(0.6)
  })
  it('用户协同已移出交互式推荐：预览不再产出协同候选（协同迁 code8）', () => {
    const result = simulatePreview({ ...values, modes: ['userSimilar'], slot1: 'userSimilar', slot2: 'userSimilar', slotFallbackOrder: ['userSimilar'] }, natural)
    expect(result.items).toEqual([])
  })
  it('来源优先分配，跨位去重，不直接混合不同来源分数', () => {
    const result = simulatePreview({ ...values, modes: ['merchantSimilar', 'sameCategory'], slot1: 'merchantSimilar', slot2: 'sameCategory' }, natural)
    expect(result.items.map(item => item.source)).toEqual(['merchantSimilar', 'sameCategory'])
    expect(new Set(result.items.map(item => item.id)).size).toBe(2)
  })
  it('自然模式拒绝流量因子，投流模式仍可使用', () => {
    expect(simulatePreview({ ...values, rankPreset: 'consumeFirst' }, natural).items).toEqual([])
    expect(simulatePreview({ ...values, rankPreset: 'custom', factors: ['traffic'] }, natural).items).toEqual([])
    expect(simulatePreview({ ...values, rankPreset: 'consumeFirst' }, paid).items[0].id).toBe('sample-store-b')
  })
  it('试算不变更规则、标签或输入对象', () => {
    const before = JSON.stringify([values, natural])
    simulatePreview(values, natural)
    simulatePreview(values, natural)
    expect(JSON.stringify([values, natural])).toBe(before)
  })
  it('停用后不产出，隐藏限额不阻挡可用参数，显式空值按字段校验', () => {
    expect(simulatePreview(values, { ...natural, enabled: false }).items).toEqual([])
    expect(values.tagDecayPolicy).toBe(TAG_DECAY_POLICY)
    expect(values).not.toHaveProperty('merchantDecayDays')
    expect(validatePrototype({ ...values, dailyLimit: NaN })).toEqual([])
    expect(validatePrototype({ ...values, dailyMode: 'limited', dailyLimit: NaN }).map(i => i.name)).toContain('dailyLimit')
    expect(validatePrototype({ ...values, modes: [] }).map(i => i.name)).toContain('modes')
  })
})

describe('服务端参数契约', () => {
  it('序列化只写语义需要的条件字段，业务频道来自单选', () => {
    const params = serializeSimilarParams({ ...values, triggerMode: 'dwell', dailyMode: 'limited', rankPreset: 'custom', factors: ['match'] }, 'groupBuy')
    expect(params).toMatchObject({ schemaVersion: 2, applicableBusinessTypes: [2], supportedScenes: [1] })
    const config = (params.businessConfigs as Record<string, { similarRules: Record<string, unknown> }>)['2']
    const rules = config.similarRules
    expect(rules).toMatchObject({ dwellSeconds: 10, dailyLimit: 3, rankFactors: ['match'], resultCount: 2 })
    expect(rules).not.toHaveProperty('userSimilarityThreshold')
    const instant = (serializeSimilarParams(values, 'delivery').businessConfigs as Record<string, { similarRules: Record<string, unknown> }>)['1'].similarRules
    expect(instant).not.toHaveProperty('dwellSeconds')
    expect(instant).not.toHaveProperty('dailyLimit')
    expect(instant).not.toHaveProperty('rankFactors')
  })
  it('一条算法仅序列化一个业务频道并拒绝多业务', () => {
    const params = serializeSimilarParamsForBusinesses(values, ['groupBuy'])
    expect(params.applicableBusinessTypes).toEqual([2])
    expect(readSimilarParams(params, 'groupBuy')).toMatchObject({ business: 'groupBuy', businessTypes: ['groupBuy'] })
    expect(() => serializeSimilarParamsForBusinesses(values, ['delivery', 'groupBuy'])).toThrow()
    expect(validatePrototype({ ...values, businessTypes: [] }).map(issue => issue.name)).toContain('businessTypes')
  })
  it('外卖子业务频道独立序列化，团购不携带外卖频道', () => {
    const params = serializeSimilarParams({ ...values, bizChannel: 'supermarket' }, 'delivery')
    const configs = params.businessConfigs as Record<string, Record<string, unknown>>
    expect(configs['1'].bizChannel).toBe('supermarket')
    const groupBuy = serializeSimilarParams(values, 'groupBuy').businessConfigs as Record<string, Record<string, unknown>>
    expect(groupBuy['2']).not.toHaveProperty('bizChannel')
  })
  it('团购商品配置独立序列化且不携带外卖时段字段', () => {
    const groupBuy = { ...values.businessConfigs.groupBuy, targetType: 2 as const, threshold: 75, groupBuyRegionAreas: ['macau'], modes: ['merchantSimilar', 'sameCategory'] as PrototypeValues['modes'], slot2: 'sameCategory' as const, categoryAnchor: 'product' as const }
    const params = serializeSimilarParams({ ...values, ...groupBuy }, 'groupBuy')
    const configs = params.businessConfigs as Record<string, { targetType: number; similarRules: Record<string, unknown> }>
    expect(configs['2']).toMatchObject({ targetType: 2, similarRules: { merchantSimilarityThreshold: 75, groupBuyRegionAreas: ['macau'], categoryAnchor: 'product' } })
    expect(configs['2'].similarRules).not.toHaveProperty('timeSlotPriority')
    expect(readSimilarParams(params, 'groupBuy')).toMatchObject({ targetType: 2, threshold: 75, groupBuyRegionAreas: ['macau'] })
  })
  it('团购区域、状态与商品售罄强制参与分业务校验', () => {
    const groupBuy = applyBusinessConfig({ ...values, businessTypes: ['groupBuy'] }, 'groupBuy', { ...values.businessConfigs.groupBuy, targetType: 2, groupBuyRegionAreas: [] })
    expect(validatePrototype(groupBuy).map(issue => issue.name)).toContain('groupBuyRegionAreas')
    const soldOutOff = applyBusinessConfig({ ...values, businessTypes: ['groupBuy'] }, 'groupBuy', { ...values.businessConfigs.groupBuy, targetType: 2, soldOutFilterEnabled: false })
    expect(validatePrototype(soldOutOff).map(issue => issue.name)).toContain('soldOutFilterEnabled')
    expect(validatePrototype({ ...values, businessTypes: ['delivery', 'groupBuy'] as PrototypeValues['businessTypes'] }).map(issue => issue.name)).toContain('businessTypes')
  })
  it('团购商品同品类按商品类目与区域筛选，排除锚点和不可售商品', () => {
    const productValues = applyBusinessConfig({ ...values, businessTypes: ['groupBuy'] }, 'groupBuy', {
      ...values.businessConfigs.groupBuy, targetType: 2, categoryAnchor: 'product', modes: ['sameCategory'], slot1: 'sameCategory', slot2: 'sameCategory',
      slotFallbackOrder: ['sameCategory'], categoryLevel: 'secondary', groupBuyRegionAreas: ['macau'],
    })
    const result = simulatePreview(productValues, paid)
    expect(result.items.length).toBeGreaterThan(0)
    expect(result.items.every(item => item.kind === 'product')).toBe(true)
    expect(result.items.map(item => item.id)).toEqual(['sample-product-a'])
    const taipa = simulatePreview({ ...productValues, groupBuyRegionAreas: ['taipa'] }, paid)
    expect(taipa.items.map(item => item.id)).toEqual(['sample-product-b'])
  })
  it('读取回环保留取值，缺字段回默认且不静默吞掉非法结构', () => {
    const params = serializeSimilarParams({ ...values, modes: ['merchantSimilar', 'sameCategory'], slot2: 'sameCategory' }, 'delivery')
    const back = readSimilarParams(params, 'delivery')
    // 名称不属于参数协议：回环后保留默认名，其余取值不变。
    const { businessConfigs: _businessConfigs, ...flatValues } = values
    expect(back).toMatchObject({ ...flatValues, name: PROTOTYPE_DEFAULTS.name, modes: ['merchantSimilar', 'sameCategory'], slot2: 'sameCategory' })
    expect(readSimilarParams({}, 'delivery').merchantMinimum).toBe(PROTOTYPE_DEFAULTS.merchantMinimum)
    expect(() => readSimilarParams('broken', 'delivery')).toThrow()
  })
  it('场景1存量含 userSimilar 读取时归一化剔除并重映射 slot／候补', () => {
    const legacy = serializeSimilarParams({ ...values, modes: ['merchantSimilar', 'userSimilar'], slot1: 'userSimilar', slot2: 'userSimilar', slotFallbackOrder: ['userSimilar', 'merchantSimilar'] }, 'delivery')
    const back = readSimilarParams(legacy, 'delivery')
    expect(back.modes).toEqual(['merchantSimilar'])
    expect(back.slot1).toBe('merchantSimilar')
    expect(back.slot2).toBe('merchantSimilar')
    expect(back.slotFallbackOrder).toEqual(['merchantSimilar'])
  })
  it('召回/插入扩展键随参数下发并可回填；补齐层为真源、存量单值派生，v1 无键时回默认', () => {
    const next: PrototypeValues = { ...values, modes: ['merchantSimilar', 'sameCategory'], slot2: 'sameCategory',
      categoryLevel: 'tertiary', regionScope: 'tradeArea', timeSlotEnabled: false, mealPeriodFallbackLayers: [], insertStyle: 'slide', insertAnimMs: 720 }
    const rules = (serializeSimilarParams(next, 'delivery').businessConfigs as Record<string, { similarRules: Record<string, unknown> }>)['1'].similarRules
    // timeSlotFill 已退化为派生键：真源是补齐层，本例无相邻层 → 派生 any，与存量口径一致。
    expect(rules).toMatchObject({ categoryMatchLevel: 'tertiary', regionScope: 'tradeArea', timeSlotPriority: false,
      timeSlotFill: 'any', mealPeriodFallbackLayers: [], insertStyle: 'slide', insertAnimMs: 720 })
    const back = readSimilarParams(serializeSimilarParams(next, 'delivery'), 'delivery')
    expect(back).toMatchObject({ categoryLevel: 'tertiary', regionScope: 'tradeArea', timeSlotEnabled: false,
      timeSlotFill: 'any', mealPeriodFallbackLayers: [], insertStyle: 'slide', insertAnimMs: 720 })
    // 含相邻层时派生回 adjacent，保证旧单值读取方不丢语义
    const adjacentRules = (serializeSimilarParams({ ...next, mealPeriodFallbackLayers: ['secondary', 'adjacent'] }, 'delivery').businessConfigs as Record<string, { similarRules: Record<string, unknown> }>)['1'].similarRules
    expect(adjacentRules).toMatchObject({ mealPeriodFallbackLayers: ['secondary', 'adjacent'], timeSlotFill: 'adjacent' })
    // 存量 v1：剔除扩展键后读取 → 回默认，不抛错不静默清空
    const current = serializeSimilarParams(values, 'delivery')
    const currentConfig = (current.businessConfigs as Record<string, { tagPolicy: Record<string, unknown>; similarRules: Record<string, unknown> }>)['1']
    const legacy = { schemaVersion: 1, targetType: 1, applicableBusinessTypes: [1], supportedScenes: [1], tagPolicy: currentConfig.tagPolicy, similarRules: currentConfig.similarRules }
    const legacyRules = { ...currentConfig.similarRules }
    for (const key of ['categoryMatchLevel', 'regionScope', 'timeSlotPriority', 'timeSlotFill', 'mealPeriodFallbackLayers',
      'insertStyle', 'insertAnimMs', 'soldOutFilterEnabled', 'statusOpen', 'statusRest', 'statusOverwhelmed', 'statusClosedReservation']) delete legacyRules[key]
    const legacyBack = readSimilarParams({ ...legacy, similarRules: legacyRules }, 'delivery')
    // 剔除扩展键后只剩旧单值口径：timeSlotFill=adjacent 派生出 ['adjacent']（存量 v1 无辅营层概念），
    // 与新增表单的默认 ['secondary','adjacent'] 不同属预期，同投流存量派生口径。
    expect(legacyBack).toMatchObject({ regionScope: PROTOTYPE_DEFAULTS.regionScope, timeSlotEnabled: PROTOTYPE_DEFAULTS.timeSlotEnabled,
      timeSlotFill: PROTOTYPE_DEFAULTS.timeSlotFill, mealPeriodFallbackLayers: ['adjacent'],
      soldOutFilterEnabled: true, statusOpen: true, insertStyle: PROTOTYPE_DEFAULTS.insertStyle, insertAnimMs: PROTOTYPE_DEFAULTS.insertAnimMs })
  })
})

describe('候补链与位次口径', () => {
  // 付费候选（召回锁定仅投流商家）：商家相似池按 sim 降序为 C(0.908) > B(0.745)；同类目池匹配分记 0，按质量决胜 C > B。
  // userSimilar 已移出交互式推荐，本组只演商家相似＋同类目两路。
  const twoModes: PrototypeValues = { ...values, count: 2, modes: ['merchantSimilar', 'sameCategory'],
    slot1: 'merchantSimilar', slot2: 'sameCategory', threshold: 100, slotFallbackOrder: ['merchantSimilar', 'sameCategory'] }

  it('位次语义与投流 allocateSlots 同源：第 1 位优先来源取不到时不立即回补', () => {
    // 商家相似池被门槛(100)清空；第 2 位优先＝同类目先取到 C，剩余空位再按候补链补同类目次优 B。
    const result = simulatePreview(twoModes, paid)
    expect(result.picks.map(pick => pick.source)).toEqual(['sameCategory', 'sameCategory'])
    expect(result.picks[0].reason).toBe('slot2')
    expect(result.picks[1].reason).toBe('fill')
    expect(result.shortfall).toBe(0)
  })

  it('候补链留空＝不回补，缺口保留不凑数', () => {
    const result = simulatePreview({ ...twoModes, slotFallbackOrder: [] }, paid)
    expect(result.picks).toHaveLength(1)
    expect(result.picks[0].source).toBe('sameCategory')
    expect(result.shortfall).toBe(1)
  })

  it('候补链顺序决定补哪一路，跨位按商家 ID 去重', () => {
    // 第 1 位取商家相似 C；第 2 位优先同类目，同类目池里 C 已被占用 → 取 B。
    const result = simulatePreview({ ...twoModes, threshold: 60, slot1: 'merchantSimilar', slot2: 'sameCategory' }, paid)
    expect(result.picks.map(pick => pick.item.id)).toEqual(['sample-store-c', 'sample-store-b'])
    expect(new Set(result.picks.map(pick => pick.item.id)).size).toBe(2)
  })

  it('存量无键按固定顺序∩已启用来源派生；空数组是合法值不回退默认', () => {
    const derived = readSimilarParams({ similarRules: { modes: ['merchantSimilar', 'sameCategory'] } }, 'delivery')
    expect(derived.slotFallbackOrder).toEqual(['merchantSimilar', 'sameCategory'])
    const explicitEmpty = readSimilarParams({ similarRules: { modes: ['merchantSimilar'], slotFallbackOrder: [] } }, 'delivery')
    expect(explicitEmpty.slotFallbackOrder).toEqual([])
  })

  it('候补链只做 UX 校验：元素须为已启用来源且不得重复', () => {
    expect(validatePrototype({ ...values, modes: ['merchantSimilar'], slotFallbackOrder: ['userSimilar'] }).map(i => i.name)).toContain('slotFallbackOrder')
    expect(validatePrototype({ ...values, modes: ['merchantSimilar', 'userSimilar'], slotFallbackOrder: ['userSimilar', 'userSimilar'] }).map(i => i.name)).toContain('slotFallbackOrder')
    expect(validatePrototype({ ...values, modes: ['merchantSimilar', 'userSimilar'], slotFallbackOrder: ['userSimilar'] })).toEqual([])
  })

  it('两路相似门槛仅在对应来源启用时下发（与后端条件必填同构）', () => {
    const rules = (serializeSimilarParams({ ...values, modes: ['sameCategory'], slot1: 'sameCategory', slot2: 'sameCategory', categoryLevel: 'secondary' }, 'delivery').businessConfigs as Record<string, { similarRules: Record<string, unknown> }>)['1'].similarRules
    expect(rules).not.toHaveProperty('merchantSimilarityThreshold')
    expect(rules).not.toHaveProperty('userSimilarityThreshold')
    expect(rules).toMatchObject({ categoryMatchLevel: 'secondary', slotFallbackOrder: [] })
    const withMerchant = (serializeSimilarParams(values, 'delivery').businessConfigs as Record<string, { similarRules: Record<string, unknown> }>)['1'].similarRules
    expect(withMerchant).toMatchObject({ merchantSimilarityThreshold: values.threshold })
  })
})

describe('業務計分單源', () => {
  it('单源修改并拒绝旧版本覆盖，算法参数不携带衰变副本', async () => {
    const account = 'global-policy-test'
    vi.mocked(fetchTagPolicyV3).mockResolvedValue(policyFixture())
    await loadTagDecayPolicy(account)
    const policy = getTagDecayPolicy(account)
    const nextValues = { ...policy.channelValues[1], merchantDecayDays: 12, userTagIdleClearDays: null }
    vi.mocked(updateTagPolicyV3).mockResolvedValue({ ...policyFixture(), revision: 2,
      channelValues: { ...policyFixture().channelValues, 1: nextValues } })
    await saveTagDecayScope(account, 1, nextValues, policy.revision, policy.channelScoring[1])
    expect(getTagDecayPolicy(account).channelValues[1].merchantDecayDays).toBe(12)
    expect(getTagDecayPolicy(account).channelValues[1].userTagIdleClearDays).toBeNull()
    expect(serializeSimilarParams(values, 'delivery')).not.toHaveProperty('merchantDecayDays')
    expect(values.tagDecayPolicy).toBe(TAG_DECAY_POLICY)
    await expect(saveTagDecayScope(account, 1, nextValues, policy.revision, policy.channelScoring[1])).rejects.toThrow('規則已更新')
    await expect(saveTagDecayScope(account, 1, { ...nextValues, userDecayDays: 0 }, policy.revision + 1, policy.channelScoring[1])).rejects.toThrow()
  })
})

describe('超市百货套用团购式模型', () => {
  const supermarket = applyBusinessConfig({ ...values, businessTypes: ['delivery'] }, 'delivery', channelDefaultConfig('supermarket'))
  it('超市门店／商品双对象合法，严格资格＋澳门氹仔区域＋无时段；food 仍外卖式', () => {
    expect(groupBuyStyleOf('delivery', 'supermarket')).toBe(true)
    expect(groupBuyStyleOf('delivery', 'food')).toBe(false)
    expect(groupBuyStyleOf('groupBuy', 'food')).toBe(true)
    expect(validatePrototype(supermarket)).toEqual([])
    const product = { ...supermarket, targetType: 2 as const, categoryAnchor: 'product' as const, soldOutFilterEnabled: true }
    expect(validatePrototype(product)).toEqual([])
    // 超市误用外卖资格／缺区域 → 报错。
    expect(validatePrototype({ ...supermarket, eligibilityPolicy: 'deliveryStatusV1' }).map(i => i.name)).toContain('eligibilityPolicy')
    expect(validatePrototype({ ...supermarket, groupBuyRegionAreas: [] }).map(i => i.name)).toContain('groupBuyRegionAreas')
  })
  it('超市序列化走团购式：targetType2＋groupBuyStrictV1＋groupBuyRegionAreas，不含 regionScope／时段键', () => {
    const config = (serializeSimilarParams({ ...supermarket, targetType: 2, categoryAnchor: 'product' }, 'delivery').businessConfigs as Record<string, { targetType: number; eligibilityPolicy: string; similarRules: Record<string, unknown> }>)['1']
    expect(config.targetType).toBe(2)
    expect(config.eligibilityPolicy).toBe('groupBuyStrictV1')
    expect(config.similarRules).toMatchObject({ groupBuyRegionAreas: ['macau', 'taipa'] })
    expect(config.similarRules).not.toHaveProperty('regionScope')
    expect(config.similarRules).not.toHaveProperty('timeSlotPriority')
    expect(config.similarRules).not.toHaveProperty('mealPeriodFallbackLayers')
  })
  it('超市商品读取回环保留 targetType2；存量超市旧记录读取归一化为团购式', () => {
    const product = { ...supermarket, targetType: 2 as const, categoryAnchor: 'product' as const, soldOutFilterEnabled: true }
    const back = readSimilarParams(serializeSimilarParams(product, 'delivery'), 'delivery')
    expect(back).toMatchObject({ bizChannel: 'supermarket', targetType: 2, eligibilityPolicy: 'groupBuyStrictV1' })
    // 存量旧超市记录（target1＋regionScope＋时段、无 groupBuyRegionAreas）读取即归一化：区域回默认、去时段、严格资格。
    const legacyParams = { schemaVersion: 2, applicableBusinessTypes: [1], supportedScenes: [1],
      businessConfigs: { '1': { targetType: 1, bizChannel: 'supermarket', eligibilityPolicy: 'deliveryStatusV1',
        tagPolicy: { merchantMinimum: 50, userMinimum: 10 },
        similarRules: { metric: 'cosine', modes: ['merchantSimilar'], resultCount: 1, slot1Source: 'merchantSimilar', slot2Source: 'merchantSimilar', regionScope: 'delivery', timeSlotPriority: true, mealPeriodFallbackLayers: ['adjacent'] } } } }
    const legacyBack = readSimilarParams(legacyParams, 'delivery')
    expect(legacyBack.bizChannel).toBe('supermarket')
    expect(legacyBack.targetType).toBe(1)
    expect(legacyBack.eligibilityPolicy).toBe('groupBuyStrictV1')
    expect(legacyBack.groupBuyRegionAreas).toEqual(['macau', 'taipa'])
    expect(legacyBack.timeSlotEnabled).toBe(false)
    expect(legacyBack.mealPeriodFallbackLayers).toEqual([])
  })
})
